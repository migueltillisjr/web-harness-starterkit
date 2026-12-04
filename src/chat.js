// web_harness_starterkit: a chat that runs a Markdown-defined agent on Claude, with Anthropic's web search and web fetch tools.
//
// The agent is its Markdown files in public/agent/: CLAUDE.md's "Resource mapping" table lists the files Claude reads,
// in order, and CHAT.md (read last) adapts them to a chat. The code holds no prompt text.
//
// Chats aren't saved: a visit has one conversation, kept only so follow-up messages have context. Starting a new one
// deletes the visitor's previous conversation, the page deletes its conversation when it closes, and anything idle for
// an hour is purged. There is no endpoint that lists or reopens conversations.
// Sessions: a random id in an HttpOnly browser-session cookie; only its SHA-256 hash is stored. Every query is scoped to
// that hash, and another session's conversation is a 404. Storage: migrations/0001_chat.sql.
//
// Never logged: message text, model output, search queries, session ids, IP addresses. Errors log class and status only.
import Anthropic from '@anthropic-ai/sdk';

export const chatModel = 'claude-opus-5-5';
export const chatBasePath = '/api/chat';
export const chatLimits = Object.freeze({
  maxText:2000,
  maxUserMessages:20,
  dailyCap:200,
  runSeconds:300,
  retentionSeconds:3600,
  maxContinuations:3,
  maxContextTokens:400_000,
  maxStoredBytes:1_900_000,
  searchUses:8,
  fetchUses:8,
  fetchContentTokens:8000,
});
export const cookieName = 'leads_chat_sid';
// The agent's Markdown files control the chat. CLAUDE.md is the setup file (the chat runs on Claude); the files it reads,
// and their order, come from its "Resource mapping" table. CHAT.md comes last and covers what a chat can't do.
export const agentPath = '/agent/';
export const setupFile = 'CLAUDE.md';
export const adapterFile = 'CHAT.md';
const plainMarkdownName = /^[A-Za-z0-9_-]{1,60}\.md$/;


const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sessionIdPattern = /^[A-Za-z0-9_-]{43}$/;
const encoder = new TextEncoder();
const promptCache = new WeakMap();

const json = (body, status = 200, headers = {}) => Response.json(body, {status, headers:{'Cache-Control':'no-store', ...headers}});
const seconds = now => Math.floor(now / 1000);
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
// No Max-Age: the browser drops it when it closes.
const sessionCookie = id => `${cookieName}=${id}; HttpOnly; Secure; SameSite=Lax; Path=/`;

export const isChatPath = pathname => pathname === chatBasePath || pathname.startsWith(`${chatBasePath}/`);

function route(pathname) {
  const rest = pathname.slice(chatBasePath.length);
  if (rest === '/conversations') return {name:'conversations'};
  const match = rest.match(/^\/conversations\/([^/]+)(\/messages)?$/);
  if (match && uuidPattern.test(match[1])) return {name:match[2] ? 'messages' : 'conversation', id:match[1]};
  return null;
}

function readCookie(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === cookieName) return value.join('=');
  }
  return null;
}

async function currentSession(request, env, now) {
  const id = readCookie(request);
  if (!id || !sessionIdPattern.test(id)) return null;
  const hash = await sha256(id);
  const row = await env.CHAT_DB.prepare('SELECT id_hash FROM chat_sessions WHERE id_hash = ?').bind(hash).first();
  if (!row) return null;
  await env.CHAT_DB.prepare('UPDATE chat_sessions SET last_seen_at = ? WHERE id_hash = ?').bind(seconds(now), hash).run();
  return {id, hash};
}

async function createSession(env, now) {
  const id = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await sha256(id);
  await env.CHAT_DB.prepare('INSERT INTO chat_sessions (id_hash, created_at, last_seen_at) VALUES (?, ?, ?)').bind(hash, seconds(now), seconds(now)).run();
  return {id, hash, created:true};
}

// Deletes up to 100 conversations idle for an hour and their messages, messages left by a conversation deleted while
// its run was finishing, and empty idle sessions. Runs when a chat starts.
export async function purgeExpired(env, now) {
  const cutoff = seconds(now) - chatLimits.retentionSeconds;
  const oldest = 'SELECT id FROM chat_conversations WHERE updated_at < ?1 ORDER BY updated_at, id LIMIT 100';
  await env.CHAT_DB.prepare(`DELETE FROM chat_messages WHERE conversation_id IN (${oldest})`).bind(cutoff).run();
  await env.CHAT_DB.prepare(`DELETE FROM chat_conversations WHERE id IN (${oldest})`).bind(cutoff).run();
  await env.CHAT_DB.prepare('DELETE FROM chat_messages WHERE conversation_id NOT IN (SELECT id FROM chat_conversations)').run();
  await env.CHAT_DB.prepare('DELETE FROM chat_sessions WHERE last_seen_at < ? AND id_hash NOT IN (SELECT session_hash FROM chat_conversations)').bind(cutoff).run();
}

async function ownedConversation(env, session, id) {
  if (!session) return null;
  return env.CHAT_DB.prepare('SELECT id, title, running_until, context_tokens FROM chat_conversations WHERE id = ? AND session_hash = ?').bind(id, session.hash).first();
}

async function deleteConversations(env, where, value) {
  await env.CHAT_DB.prepare(`DELETE FROM chat_messages WHERE conversation_id IN (SELECT id FROM chat_conversations WHERE ${where})`).bind(value).run();
  await env.CHAT_DB.prepare(`DELETE FROM chat_conversations WHERE ${where}`).bind(value).run();
}

// One run against today's site-wide cap. False when the cap is reached or can't be checked: a missing table never
// means unlimited spending. CHAT_DAILY_CAP (a Worker var) overrides the default; 0 turns chat off.
export function chatDailyCap(env) {
  const configured = Number(env?.CHAT_DAILY_CAP ?? chatLimits.dailyCap);
  return Number.isFinite(configured) ? Math.max(0, Math.floor(configured)) : chatLimits.dailyCap;
}

export async function takeDailyRun(env, now) {
  const cap = chatDailyCap(env);
  if (cap <= 0) return false;
  try {
    const row = await env.CHAT_DB.prepare('INSERT INTO chat_runs (day, runs) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET runs = runs + 1 WHERE runs < ? RETURNING runs')
      .bind(new Date(now).toISOString().slice(0, 10), cap).first();
    return Boolean(row);
  } catch { return false; }
}

// The system prompt: the agent's own files, in order, then the chat adapter. Cached per ASSETS binding (per isolate).
// The files CLAUDE.md's "Resource mapping" table lists, in its order. Only plain Markdown file names in this agent's
// folder are accepted, each once; anything else in the table is ignored.
export function mappedResources(setup) {
  const section = setup.split(/^## /m).find(part => /^Resource mapping\b/.test(part)) || '';
  const names = [];
  for (const line of section.split('\n')) {
    const name = line.match(/^\|\s*\[[^\]]*\]\(\.\/([^)\s]+)\)/)?.[1];
    if (name && plainMarkdownName.test(name) && !names.includes(name)) names.push(name);
  }
  return names;
}

const readAsset = async (env, origin, name) => {
  const response = await env.ASSETS.fetch(new Request(new URL(`${agentPath}${name}`, origin)));
  return response.ok ? (await response.text()).trim() : null;
};

// The system prompt: every file CLAUDE.md maps, in its order, then CHAT.md. Null (the run is refused) when CLAUDE.md, its
// table, any mapped file, or CHAT.md can't be read: nothing is guessed. Cached per ASSETS binding (per isolate); the
// files only change with a deploy.
export async function systemPrompt(env, origin) {
  if (promptCache.has(env.ASSETS)) return promptCache.get(env.ASSETS);
  const setup = await readAsset(env, origin, setupFile);
  if (!setup) return null;
  const files = mappedResources(setup);
  if (!files.includes(setupFile)) return null;
  const parts = [];
  for (const file of files) {
    const text = file === setupFile ? setup : await readAsset(env, origin, file);
    if (text === null) return null;
    parts.push(`# File: ${file}\n\n${text}`);
  }
  const adapter = await readAsset(env, origin, adapterFile);
  if (adapter === null) return null;
  const prompt = [...parts, adapter].join('\n\n---\n\n');
  promptCache.set(env.ASSETS, prompt);
  return prompt;
}

export function requestParams(system, messages, now) {
  return {
    model:chatModel,
    max_tokens:64000,
    betas:['server-side-fallback-2026-07-01'],
    fallbacks:'default',
    thinking:{type:'adaptive', display:'summarized'},
    output_config:{effort:'medium'},
    cache_control:{type:'ephemeral'},
    system:[
      {type:'text', text:system, cache_control:{type:'ephemeral'}},
      {type:'text', text:`Today's date (UTC) is ${new Date(now).toISOString().slice(0, 10)}.`},
    ],
    tools:[
      {type:'web_search_20260209', name:'web_search', max_uses:chatLimits.searchUses},
      {type:'web_fetch_20260209', name:'web_fetch', max_uses:chatLimits.fetchUses, max_content_tokens:chatLimits.fetchContentTokens},
    ],
    messages,
  };
}

// --- Steps: what the page shows while the agent works, from tool blocks (live or stored). ---

const clip = (text, length) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

export function stepLabel(name, input) {
  if (name === 'web_search') return clip(String(input?.query ?? '').trim() || 'the web', 120);
  try { return new URL(String(input?.url)).hostname.replace(/^www\./, ''); } catch { return clip(String(input?.url ?? 'a page'), 80); }
}

const stepKind = name => (name === 'web_search' ? 'search' : 'fetch');

export function resultStep(block) {
  const content = block.content;
  if (block.type === 'web_search_tool_result') {
    return Array.isArray(content) ? {status:'done', count:content.length} : {status:'error'};
  }
  return content && typeof content === 'object' && 'error_code' in content ? {status:'error'} : {status:'done'};
}

const isResult = block => block?.type === 'web_search_tool_result' || block?.type === 'web_fetch_tool_result';

// What can be kept of a stopped or failed reply: finished blocks, and partial text. A tool call without its result, or
// a result without its call, would make the next request invalid, so they're dropped.
export function keepableContent(content, completed) {
  const kept = (content || []).filter((block, index) => completed.has(index) || (block?.type === 'text' && block.text));
  const calls = new Set(kept.filter(block => block.type === 'server_tool_use').map(block => block.id));
  const results = new Set(kept.filter(isResult).map(block => block.tool_use_id));
  return kept.filter(block => (block.type === 'server_tool_use' ? results.has(block.id) : isResult(block) ? calls.has(block.tool_use_id) : true));
}

// --- The run ---

function errorMessage(error) {
  if (error instanceof Anthropic.RateLimitError) return 'The research agent is busy right now. Please try again in a minute.';
  if (error instanceof Anthropic.APIError && error.status >= 500) return 'The research service is having trouble. Please try again shortly.';
  return 'The research agent ran into a problem. Please try again.';
}

async function saveAssistant(env, conversationId, content, now) {
  if (!content.length) return;
  let text = JSON.stringify(content);
  // D1 strings and rows are capped at 2,000,000 bytes. A larger reply keeps its text only, so the chat can continue.
  if (encoder.encode(text).length > chatLimits.maxStoredBytes) {
    text = JSON.stringify(content.filter(block => block.type === 'text'));
    if (text === '[]') return;
  }
  await env.CHAT_DB.prepare('INSERT INTO chat_messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)')
    .bind(conversationId, 'assistant', text, seconds(now())).run();
}

/**
 * Runs one visitor message: streams the model's reply as events through send(), saves each finished assistant
 * response, and resumes paused turns up to chatLimits.maxContinuations times. signal aborts it (Stop, closed tab).
 */
export async function runAgent({env, client, system, messages, conversationId, send, signal, now = Date.now}) {
  const history = [...messages];
  for (let continuation = 0; ; continuation++) {
    if (signal.aborted) return;
    const stream = client.beta.messages.stream(requestParams(system, history, now()));
    const onAbort = () => stream.abort();
    signal.addEventListener('abort', onAbort, {once:true});
    const completed = new Set();
    const open = new Map();
    let final;
    try {
      for await (const event of stream) {
        if (event.type === 'content_block_start') {
          const block = event.content_block;
          if (block.type === 'server_tool_use') open.set(event.index, {block, json:''});
          else if (block.type === 'thinking') open.set(event.index, {block, thinking:''});
          else if (isResult(block)) send({type:'step', id:block.tool_use_id, ...resultStep(block)});
        } else if (event.type === 'content_block_delta') {
          const delta = event.delta;
          if (delta.type === 'text_delta') send({type:'text', delta:delta.text});
          else if (delta.type === 'thinking_delta' && open.has(event.index)) open.get(event.index).thinking += delta.thinking;
          else if (delta.type === 'input_json_delta' && open.has(event.index)) open.get(event.index).json += delta.partial_json;
        } else if (event.type === 'content_block_stop') {
          completed.add(event.index);
          const item = open.get(event.index);
          open.delete(event.index);
          if (item?.block.type === 'thinking' && item.thinking.trim()) send({type:'thinking', text:item.thinking.trim()});
          if (item?.block.type === 'server_tool_use') {
            let input = item.block.input;
            try { if (item.json) input = JSON.parse(item.json); } catch { /* keep the start block's input */ }
            send({type:'step', id:item.block.id, kind:stepKind(item.block.name), label:stepLabel(item.block.name, input), status:'running'});
          }
        }
      }
      final = await stream.finalMessage();
    } catch (error) {
      await saveAssistant(env, conversationId, keepableContent(stream.currentMessage?.content, completed), now);
      if (signal.aborted) return;
      console.error('Chat run failed', error instanceof Anthropic.APIError ? `${error.constructor.name} ${error.status ?? ''}`.trim() : error?.name);
      send({type:'error', message:errorMessage(error)});
      return;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
    await saveAssistant(env, conversationId, final.content, now);
    const usage = final.usage || {};
    const context = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
    await env.CHAT_DB.prepare('UPDATE chat_conversations SET context_tokens = ? WHERE id = ?').bind(context, conversationId).run();
    if (final.stop_reason === 'pause_turn' && continuation < chatLimits.maxContinuations) {
      history.push({role:'assistant', content:final.content});
      continue;
    }
    send({type:'done', stop_reason:final.stop_reason});
    return;
  }
}

function streamRun({env, ctx, createClient, system, messages, conversationId, request, now}) {
  const abort = new AbortController();
  request.signal?.addEventListener?.('abort', () => abort.abort(), {once:true});
  let controller;
  let closed = false;
  const write = text => {
    if (closed) return;
    try { controller.enqueue(encoder.encode(text)); } catch { closed = true; abort.abort(); }
  };
  const body = new ReadableStream({
    start(c) { controller = c; },
    cancel() { closed = true; abort.abort(); },
  });
  // Cloudflare closes a connection that sends nothing for 100 seconds; long thinking can be quiet that long.
  const ping = setInterval(() => write(': ping\n\n'), 15000);
  const run = (async () => {
    try {
      await runAgent({env, client:createClient(env.ANTHROPIC_API_KEY), system, messages, conversationId, signal:abort.signal, now,
        send:event => write(`data: ${JSON.stringify(event)}\n\n`)});
    } catch (error) {
      console.error('Chat run failed', error?.name);
      write(`data: ${JSON.stringify({type:'error', message:'The research agent ran into a problem. Please try again.'})}\n\n`);
    } finally {
      clearInterval(ping);
      try {
        await env.CHAT_DB.prepare('UPDATE chat_conversations SET running_until = NULL, updated_at = ? WHERE id = ?').bind(seconds(now()), conversationId).run();
      } catch (error) { console.error('Chat could not release a run', error?.name); }
      if (!closed) { closed = true; try { controller.close(); } catch { /* already closed */ } }
    }
  })();
  ctx?.waitUntil?.(run);
  return new Response(body, {headers:{'Content-Type':'text/event-stream; charset=utf-8', 'Cache-Control':'no-store', 'X-Accel-Buffering':'no'}});
}

// --- HTTP ---

async function readJson(request, limit) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return {response:json({error:'Expected JSON'}, 415)};
  const raw = await request.text();
  if (raw.length > limit) return {response:json({error:'Payload too large'}, 413)};
  try { return {data:JSON.parse(raw)}; } catch { return {response:json({error:'Invalid JSON'}, 400)}; }
}

const defaultClient = key => new Anthropic({apiKey:key, maxRetries:1, timeout:10 * 60 * 1000});

export async function chatResponse(request, env, ctx, {createClient = defaultClient, now = Date.now} = {}) {
  const url = new URL(request.url);
  const target = route(url.pathname);
  if (!target) return json({error:'Not found'}, 404);
  const allowed = {conversations:['POST'], conversation:['DELETE'], messages:['POST']}[target.name];
  if (!allowed.includes(request.method)) return json({error:'Method not allowed'}, 405, {Allow:allowed.join(', ')});
  const origin = request.headers.get('Origin');
  if (origin !== url.origin) return json({error:'Invalid origin'}, 403);
  if (!env.ANTHROPIC_API_KEY || !env.CHAT_DB) return json({error:'Chat is not set up yet.'}, 503);

  try {
    const session = await currentSession(request, env, now());

    if (target.name === 'conversations') {
      await purgeExpired(env, now());
      const active = session || await createSession(env, now());
      // One conversation per visit: a new one replaces whatever this visitor had.
      await deleteConversations(env, 'session_hash = ?', active.hash);
      const id = crypto.randomUUID();
      const at = seconds(now());
      await env.CHAT_DB.prepare('INSERT INTO chat_conversations (id, session_hash, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, active.hash, 'Chat', at, at).run();
      return json({id}, 201, {'Set-Cookie':sessionCookie(active.id)});
    }

    const conversation = await ownedConversation(env, session, target.id);
    if (!conversation) return json({error:'Chat not found'}, 404);

    if (target.name === 'conversation') {
      await deleteConversations(env, 'id = ?', conversation.id);
      return json({ok:true});
    }

    // POST .../messages
    const {data, response} = await readJson(request, 8192);
    if (response) return response;
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!text) return json({error:'Type a message first.'}, 400);
    if (text.length > chatLimits.maxText) return json({error:`Messages can be up to ${chatLimits.maxText.toLocaleString('en-US')} characters.`}, 400);
    const sent = await env.CHAT_DB.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE conversation_id = ? AND role = 'user'").bind(conversation.id).first();
    if (Number(sent?.n || 0) >= chatLimits.maxUserMessages) return json({error:`This chat has reached ${chatLimits.maxUserMessages} messages. Reload the page to start over.`}, 429);
    if (Number(conversation.context_tokens || 0) >= chatLimits.maxContextTokens) return json({error:'This chat is too long to continue. Reload the page to start over.'}, 409);
    if (Number(conversation.running_until || 0) > seconds(now())) return json({error:'The agent is still working on your last message.'}, 409);
    const limiter = env.CHAT_RATE_LIMIT;
    // The IP is only the rate limiter's key; it's never stored or logged.
    if (limiter && !(await limiter.limit({key:request.headers.get('CF-Connecting-IP') || 'unknown'})).success) {
      return json({error:'You’re sending messages quickly. Wait a minute and try again.'}, 429);
    }
    const system = await systemPrompt(env, url.origin);
    if (!system) return json({error:'The research instructions couldn’t be loaded. Please try again later.'}, 503);
    const at = seconds(now());
    const claimed = await env.CHAT_DB.prepare('UPDATE chat_conversations SET running_until = ? WHERE id = ? AND (running_until IS NULL OR running_until <= ?) RETURNING id')
      .bind(at + chatLimits.runSeconds, conversation.id, at).first();
    if (!claimed) return json({error:'The agent is still working on your last message.'}, 409);
    if (!await takeDailyRun(env, now())) {
      await env.CHAT_DB.prepare('UPDATE chat_conversations SET running_until = NULL WHERE id = ?').bind(conversation.id).run();
      return json({error:'The chat has reached today’s limit. Try again tomorrow, or use the agent in ChatGPT or Claude.'}, 429);
    }
    await env.CHAT_DB.prepare('INSERT INTO chat_messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)')
      .bind(conversation.id, 'user', JSON.stringify([{type:'text', text}]), at).run();
    await env.CHAT_DB.prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').bind(at, conversation.id).run();
    const {results} = await env.CHAT_DB.prepare('SELECT role, content FROM chat_messages WHERE conversation_id = ? ORDER BY id').bind(conversation.id).all();
    const messages = results.map(row => ({role:row.role, content:JSON.parse(row.content)}));
    return streamRun({env, ctx, createClient, system, messages, conversationId:conversation.id, request, now});
  } catch (error) {
    console.error('Chat storage failure', error?.name);
    return json({error:'Chat is temporarily unavailable. Please try again.'}, 503);
  }
}
