-- web_harness_starterkit chat (src/chat.js). Anonymous visitors, no accounts, chats not saved.
-- chat_sessions.id_hash: SHA-256 of the random session id in the visitor's cookie; the raw id is never stored.
-- chat_messages.content: the message's content blocks as JSON, exactly as sent to or returned by the Claude API.
-- One conversation per visit, kept only for follow-up context: deleted when the visitor starts over or closes the page,
-- or after an hour idle (retention runs in the Worker). chat_conversations.title is unused ('Chat').
-- context_tokens: input tokens of the conversation's last model request, used to stop a chat before it gets too long.
-- chat_runs: runs per UTC day, the site-wide daily cap. Counts only; it outlives the chats themselves.
CREATE TABLE IF NOT EXISTS chat_sessions (
  id_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_conversations (
  id TEXT PRIMARY KEY,
  session_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  running_until INTEGER,
  context_tokens INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS chat_conversations_session_updated ON chat_conversations (session_hash, updated_at);
CREATE INDEX IF NOT EXISTS chat_conversations_updated ON chat_conversations (updated_at);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_conversation ON chat_messages (conversation_id, id);

CREATE TABLE IF NOT EXISTS chat_runs (
  day TEXT PRIMARY KEY,
  runs INTEGER NOT NULL
);
