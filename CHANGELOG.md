# Changelog

# 1.1.0
- add speech control + update readme

# 0.1.0
- First standalone release, extracted from the lead research chat on miguelslist.com (`/leads_agent/`).
- ChatGPT-style page: one message box, live agent steps (searches, pages read, thinking) with elapsed time, Markdown replies, wide lead tables with a sticky header, and leads.csv as a downloadable file card.
- Cloudflare Worker API under `/api/chat/*` that runs the agent on Claude (`claude-opus-5-5`) with Anthropic's `web_search` and `web_fetch` tools, streamed to the page as Server-Sent Events.
- The agent is Markdown only: `public/agent/CLAUDE.md`'s Resource mapping lists the files Claude reads, in order, and `public/agent/CHAT.md` adapts them to a chat.
- Anonymous sessions (hashed browser-session cookie) with per-visitor isolation; one unsaved chat per visit, deleted when the page closes or after an hour idle.
- Limits: message length, messages per chat, one run at a time, per-visitor rate limit, site-wide daily run cap (`CHAT_DAILY_CAP`).
- `npm run demo`: the real chat code with a scripted reply, for previewing the UI without an API key.
- Tests for sessions, isolation, limits, prompt assembly, streaming, stop, retention, and routing (`npm test`, no network).
