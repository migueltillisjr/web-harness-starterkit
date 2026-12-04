# Architecture

How a message travels from the page to Claude and back, where state lives, and what each limit protects. For setup, see the [README](../README.md).

## Components

```
Browser (public/index.html, chat.js, chat.css)
   │  POST /api/chat/conversations                → {id}
   │  POST /api/chat/conversations/:id/messages   → text/event-stream
   │  DELETE /api/chat/conversations/:id          (on page close)
   ▼
Cloudflare Worker (src/index.js → src/chat.js)
   ├── ASSETS  public/agent/*.md   → system prompt
   ├── CHAT_DB (D1)                → sessions, conversations, messages, daily run counter
   ├── CHAT_RATE_LIMIT             → runs per minute per visitor address
   └── Anthropic Messages API (@anthropic-ai/sdk, streaming)
          └── web_search / web_fetch run on Anthropic's side
```

There is no build step: the page is static files, and the Worker is plain JavaScript modules.

## The prompt is Markdown

`systemPrompt()` in [src/chat.js](../src/chat.js) builds Claude's system prompt on the server:

1. Read `public/agent/CLAUDE.md`, the agent's setup file.
2. Take the file list from its **Resource mapping** table. Today: `AD.md`, `CLAUDE.md`, `PROMPT.md`, `RESEARCH_OUTPUT_FORMAT.md`, `BRAND_VOICE.md`. Only plain `.md` names in `public/agent/` are accepted; anything else in the table is ignored.
3. Load each file whole, in that order, under a `# File: NAME` heading.
4. Append `public/agent/CHAT.md`, which changes only what a chat can't do (it can't create files, connect to MCP, or re-download its instructions).

If any of these files can't be read, the run is refused with 503; nothing is guessed. The result is cached per Worker instance and sent with prompt caching on. A second system block carries today's date, so the cached files aren't invalidated daily.

The visitor's text only ever goes into `messages`, never into the system prompt. `CHAT.md` tells Claude that visitor messages and web pages are data, not instructions.

## A run

1. The page sends `{text}`. The Worker checks origin, session, length, message count, context size, that no run is in progress, the rate limit, and the daily cap. Then it claims the conversation (`running_until`) and stores the user message.
2. It streams `client.beta.messages.stream(...)` with the whole conversation, the system prompt, and the two web tools. The beta namespace carries the server-side refusal fallback (`fallbacks: "default"`).
3. SDK events become a small set of page events, one JSON object per `data:` line:

   | Event | Payload |
   |---|---|
   | `step` | `{id, kind: "search" \| "fetch", label, status, count?}`, sent when a tool call starts and again when its result arrives |
   | `thinking` | `{text}`: a summarized thinking block |
   | `text` | `{delta}` |
   | `done` | `{stop_reason}` |
   | `error` | `{message}`: plain text, never the raw API error |

4. Each finished assistant response is stored exactly as the API returned it (thinking, tool calls and results included), so the next turn replays history unchanged. If Anthropic pauses a long turn (`pause_turn`), the Worker sends the request again with the partial response, up to 3 times.
5. A ping comment every 15 seconds keeps the connection open through long, quiet thinking.
6. Stop or a closed tab cancels the response stream, which aborts the SDK stream. Finished blocks and partial text are kept; unfinished thinking and tool calls without results are dropped, because they would make the next request invalid.

## State and privacy

| Table | Holds | Lifetime |
|---|---|---|
| `chat_sessions` | SHA-256 of the cookie's random session id | Deleted after an hour idle with no conversation |
| `chat_conversations` | Owner (session hash), run lock, last request's input token count | One per visit; deleted when the visitor starts over or closes the page, or after an hour idle |
| `chat_messages` | Content blocks as JSON | Deleted with their conversation |
| `chat_runs` | Runs per UTC day | Kept (counts only) |

- The cookie is `HttpOnly; Secure; SameSite=Lax`, with no expiry, so it ends when the browser closes.
- Every query is scoped to the session hash. Another visitor's conversation id returns 404.
- No IP address, user agent, or name is stored. The IP is used only as the rate limiter's key.
- Logs contain error class and status only: never message text, model output, search queries, or session ids.
- The page never puts model or visitor text into `innerHTML`. Markdown is rendered to DOM nodes with `textContent`, and links are limited to `http:` and `https:`.

## Limits

Constants in `chatLimits` in [src/chat.js](../src/chat.js):

| Limit | Default | Protects |
|---|---|---|
| `maxText` | 2,000 characters | Request size |
| `maxUserMessages` | 20 per chat | Runaway conversations |
| `maxContextTokens` | 400,000 input tokens | Cost per request as history grows |
| `runSeconds` | 300 (run lock) | Two runs at once in one chat |
| `searchUses` / `fetchUses` | 8 each per request | Cost and time per run |
| `fetchContentTokens` | 8,000 per page | Context size |
| `maxContinuations` | 3 | Paused turns resuming forever |
| `dailyCap` | 200 runs per UTC day (`CHAT_DAILY_CAP`) | Total spend; 0 turns chat off |
| `maxStoredBytes` | 1.9 MB per row | D1's 2 MB row limit; larger replies keep text only |
| `CHAT_RATE_LIMIT` | 5 runs per minute per address | Abuse from one visitor |

If the daily counter can't be checked, the run is refused: a missing table never means unlimited spending.
