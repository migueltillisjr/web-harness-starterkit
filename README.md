# web_harness_starterkit

A ChatGPT-style web chat that runs a Markdown-defined Claude agent with live web research, on Cloudflare Workers. Visitors describe the leads they want; the agent searches the web, verifies businesses on their own websites, and returns a ranked lead table, outreach drafts, and a `leads.csv` download. Visitors watch each step as it happens.

![The chat after a run: summary, ranked lead table, and message box](docs/images/chat-results.png)

| Start screen | While the agent works | leads.csv | Phone |
|---|---|---|---|
| ![Start screen](docs/images/chat-start.png) | ![Live steps](docs/images/chat-working.png) | ![CSV file card](docs/images/chat-csv.png) | ![Phone layout](docs/images/chat-mobile.png) |

Screenshots are from `npm run demo` (sample data).

## Features

- **One message box, no sign-in.** A single conversation per visit; follow-up messages refine the results. Nothing is saved: the chat is deleted when the visitor leaves.
- **Voice input.** A microphone button in the message box turns speech into text using the browser's built-in speech recognition. Visitors can edit the text before sending it. The button only appears in browsers that support speech recognition, such as Chrome, Edge and Safari. Some browsers send the audio to their maker to transcribe it; the ? panel tells visitors this.
- **Live agent steps.** Each web search and page read appears as it runs, with result counts, a short reasoning note, and elapsed time; steps fold into one line when the reply is done.
- **The agent is Markdown.** The files in [`public/agent/`](public/agent/) are the agent's instructions. Edit them to change its behavior; the code holds no prompt text.
- **Readable results.** Markdown replies with wide tables (sticky header, sideways scroll), and the CSV as a file card with Download and Copy.
- **Private by design.** Anonymous sessions, per-visitor isolation, no IP addresses or message text in logs.
- **Spending controls.** Per-visitor rate limit, per-chat limits, tool-use caps, and a site-wide daily run cap.

## How it works

```
Browser ──POST /api/chat/conversations/:id/messages──▶ Cloudflare Worker ──stream──▶ Claude (Messages API)
   ▲                                                    │  system prompt = public/agent/*.md        │
   └──────────── Server-Sent Events (steps, text) ──────┘  state = D1 (sessions, messages)          └─ web_search / web_fetch
```

1. The Worker builds Claude's system prompt from the agent's Markdown: every file listed in the **Resource mapping** table of [`public/agent/CLAUDE.md`](public/agent/CLAUDE.md), in that order, then [`public/agent/CHAT.md`](public/agent/CHAT.md).
2. The visitor's message goes in as a user message, never into the system prompt.
3. The Worker streams the reply from Claude (`claude-opus-5-5`) with Anthropic's `web_search` and `web_fetch` tools, which run on Anthropic's side, and turns it into simple page events.

Details (request shape, events, storage, limits): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requirements

- **Node.js 22.13 or later** (tests and the demo use the built-in `node:sqlite`)
- **An Anthropic API key**, for real runs: create one at [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)
- **A Cloudflare account**, to deploy (Workers, D1, and the Rate Limiting binding). Not needed for the demo or local development.

Everything else installs from [`package.json`](package.json): the Anthropic SDK (`@anthropic-ai/sdk`) and Wrangler.

## Quick start: see the UI (no API key)

```sh
npm install
npm run demo
```

Open <http://localhost:8788>. The demo runs the real chat code with an in-memory database and a scripted reply, so it costs nothing and needs no keys. It's for previewing the UI; the results are sample data.

## Run locally with Claude

1. Add your key:
   ```sh
   cp .dev.vars.example .dev.vars
   # edit .dev.vars: ANTHROPIC_API_KEY=sk-ant-...
   ```
   `.dev.vars` is gitignored. Never commit a real key.
2. Create the local database tables:
   ```sh
   npm run db:migrate:local
   ```
3. Start the Worker:
   ```sh
   npm run dev
   ```
4. Open <http://localhost:8787> and send a request, for example "Restaurants in Oakland, CA 94612 that could use online ordering help".

Every message is a real, billed Claude request; see [Costs](#costs). `CHAT_DAILY_CAP=5` in `.dev.vars` keeps testing cheap.

## Deploy to Cloudflare

```sh
npx wrangler login
npx wrangler d1 create web-harness-starterkit # copy the database_id it prints into wrangler.jsonc
npm run db:migrate                            # create the tables in the remote database
npx wrangler secret put ANTHROPIC_API_KEY     # paste the key at the prompt
npm run deploy                                # runs the tests, then deploys
```

Before deploying, check [`wrangler.jsonc`](wrangler.jsonc):
- `d1_databases[0].database_id` is your database's id.
- `ratelimits[0].namespace_id` (`2001`) is unique within your Cloudflare account.
- Add `routes` if you want a custom domain; otherwise it's served at `web-harness-starterkit.<your-subdomain>.workers.dev`.

To rotate the key, run `npx wrangler secret put ANTHROPIC_API_KEY` again. To turn chat off without a deploy, set `CHAT_DAILY_CAP` to `0` (see below).

## Configuration

| Setting | Where | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Secret (`wrangler secret put`), or `.dev.vars` locally | none | Calls Claude. Without it every chat request returns 503 "Chat is not set up yet". |
| `CHAT_DAILY_CAP` | Worker var or secret, or `.dev.vars` | `200` | Runs allowed per UTC day across the whole site. `0` turns chat off. |
| `CHAT_DB` | D1 binding in `wrangler.jsonc` | none | Sessions, conversations, messages, and the daily counter. |
| `CHAT_RATE_LIMIT` | Rate Limiting binding in `wrangler.jsonc` | 5 runs per minute per address | Abuse protection. Skipped if the binding is absent. |
| Model, effort, tool caps, chat limits | `chatModel`, `requestParams`, `chatLimits` in [`src/chat.js`](src/chat.js) | `claude-opus-5-5`, effort `medium`, 8 searches and 8 page reads per request | Quality, speed, and cost. |

## Customize the agent

The agent lives in [`public/agent/`](public/agent/):

| File | Role |
|---|---|
| `CLAUDE.md` | Setup file. Its **Resource mapping** table decides which files Claude reads, and in what order. |
| `AD.md` | Advertisement the agent shows at the start and end of each run (per `CLAUDE.md`). |
| `PROMPT.md` | Research directions, rules, and the 21-column `leads.csv` schema. |
| `RESEARCH_OUTPUT_FORMAT.md` | Report framework. |
| `BRAND_VOICE.md` | Tone. Optional; affects wording only. |
| `CHAT.md` | Read last. Adapts the files to a chat: what to put in the reply instead of files, which steps to skip. |

To change behavior, edit these files. To add a file, put it in `public/agent/` and add a row to the Resource mapping table in `CLAUDE.md`. Only plain `.md` file names in that folder are accepted, and if any listed file is missing the chat refuses to run rather than guessing. The prompt is cached per Worker instance, so restart `npm run dev` (or deploy) after editing.

These files are public at `/agent/*.md`, like the instructions behind any public agent. Don't put secrets in them.

The page copy (heading, examples, help text) is in [`public/index.html`](public/index.html); colors and fonts are the `--ws-*` tokens in [`public/assets/theme.css`](public/assets/theme.css).

## Project layout

```
web_harness_starterkit/
├── public/                  Static site (Cloudflare assets)
│   ├── index.html           Chat page
│   ├── chat.js              Page logic: streaming, steps, Markdown rendering, CSV card
│   ├── chat.css             Page layout
│   ├── assets/              theme.css (design tokens), icon.png
│   └── agent/               The agent: Markdown instructions (see above)
├── src/
│   ├── index.js             Worker entry: /api/chat/* to the chat, everything else to public/
│   └── chat.js              Chat API: sessions, limits, prompt assembly, Claude streaming
├── migrations/0001_chat.sql D1 tables
├── tests/chat.test.mjs      API tests (SQLite, scripted Claude client, no network)
├── scripts/demo.mjs         Demo server for previewing the UI
├── docs/                    ARCHITECTURE.md, screenshots
├── wrangler.jsonc           Worker, assets, D1, and rate limit configuration
├── .dev.vars.example        Local secrets template
└── package.json
```

## Testing

```sh
npm test
```

The tests run the real chat API against SQLite with every migration applied, and a scripted Claude client that replays SDK stream events. They need no network or key. They cover sessions and isolation, every limit, prompt assembly from the Markdown files and its order, streamed events, paused-turn resumes, Stop, storage, retention, and routing. `npm run deploy` runs them first.

## Costs

Anthropic bills tokens and searches; the chat loop itself runs in your Worker at no extra charge.

| Item | Price |
|---|---|
| Claude Opus 5.5 input / output | $4 / $20 per million tokens |
| Cached input (reads) | $0.20 per million tokens |
| `web_search` | $10 per 1,000 searches |
| `web_fetch` | No fee; page content is billed as input tokens |

The instructions are about 7,500 tokens and are prompt-cached. Most of a run's cost is search results and page content, which Claude re-reads at each step. Expect very roughly **$0.50 to $4 per research message**; measure with real runs before relying on that. `CHAT_DAILY_CAP` is the hard ceiling on spend; lowering the tool caps in `chatLimits` or switching `chatModel` to `claude-sonnet-5-5` ($2 / $10) reduces cost per run. Check current prices on [Anthropic's pricing page](https://platform.claude.com/docs/en/about-claude/pricing).

## Security and privacy

- Visitors are identified only by a random id in an `HttpOnly`, `Secure`, browser-session cookie; the database stores its SHA-256 hash. Every query is scoped to it, and another visitor's chat returns 404.
- One conversation per visit, kept only for follow-up context. It's deleted when the visitor starts over or closes the page, or after an hour idle. There's no endpoint to list or reopen chats.
- Logs hold error class and status only: never message text, model output, search queries, session ids, or IP addresses. The IP address is used only as the rate limiter's key.
- The page renders model output as text nodes, never HTML, and allows only `http:` and `https:` links.
- The page tells visitors their messages go to Anthropic and not to include personal or confidential information.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| "Chat isn't available right now" / 503 "Chat is not set up yet" | No `ANTHROPIC_API_KEY` (or no D1 binding). Add it to `.dev.vars` and restart `npm run dev`, or `wrangler secret put` in production. |
| 503 "The research instructions couldn't be loaded" | A file listed in `CLAUDE.md`'s Resource mapping, or `CHAT.md`, is missing from `public/agent/`. |
| "no such table: chat_conversations" in `wrangler dev` | Run `npm run db:migrate:local` (or `npm run db:migrate` in production). |
| "The chat has reached today's limit" | `CHAT_DAILY_CAP` reached for this UTC day. Raise it or wait. |
| "The research agent is busy right now" | Anthropic rate-limited the key. Wait a minute. |
| A long run stops when the tab closes | Expected: runs are tied to the open page and don't continue in the background. |

## License

Proprietary. See [LICENSE](LICENSE).
