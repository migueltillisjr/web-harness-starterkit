// Demo server: the real chat API (src/chat.js) and page (public/), with an in-memory SQLite database and a scripted
// Claude client that streams a sample research reply. No API key, no network, no cost.
//   npm run demo            # http://localhost:8788
//   PORT=9000 npm run demo
// The reply is sample data for previewing the UI; use `npm run dev` with an API key for real research.
import http from 'node:http';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {chatResponse, isChatPath} from '../src/chat.js';

const root = new URL('../', import.meta.url);
const port = Number(process.env.PORT) || 8788;

// D1 stand-in: SQLite with every migration applied.
const db = new DatabaseSync(':memory:');
for (const file of readdirSync(new URL('migrations/', root)).filter(name => name.endsWith('.sql')).sort()) {
  db.exec(readFileSync(new URL(`migrations/${file}`, root), 'utf8'));
}
const statement = (sql, params = []) => ({
  bind:(...values) => statement(sql, values),
  all:async () => ({results:db.prepare(sql).all(...params)}),
  first:async () => db.prepare(sql).get(...params) ?? null,
  run:async () => { db.prepare(sql).run(...params); return {success:true}; },
});

// ASSETS stand-in: files from public/.
const types = {'.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.md':'text/markdown; charset=utf-8', '.png':'image/png'};
function asset(pathname) {
  let file = fileURLToPath(new URL(`public${decodeURIComponent(pathname)}`, root));
  try {
    if (statSync(file).isDirectory()) file += '/index.html';
    return new Response(readFileSync(file), {headers:{'Content-Type':types[extname(file)] || 'application/octet-stream'}});
  } catch { return new Response('Not found', {status:404}); }
}
const env = {ANTHROPIC_API_KEY:'demo', CHAT_DB:{prepare:sql => statement(sql)}, ASSETS:{fetch:async request => asset(new URL(request.url).pathname)}};

// A sample reply, shaped like a real one: the ad, a summary, a lead table, prospects, and leads.csv.
const ad = readFileSync(new URL('public/agent/AD.md', root), 'utf8').replace(/^#.*\n/, '').trim();
const names = ['Cafe Rumi', 'Taqueria El Sol', 'Golden Lotus', 'Lakeview Diner', 'Bao Bros', 'Mama Ji Kitchen', 'Uptown Pho', 'Grand Ave Grill', 'Little Saigon Deli', 'Peralta Pizza', 'Fruitvale Tamales', 'Jack London Bistro'];
const slug = name => name.toLowerCase().replace(/[^a-z]/g, '');
const reply = [
  '**Advertisement**', '', ad, '', '---', '',
  '## Summary', '', `Search center: **Oakland, CA 94612**. Lead type: restaurants that could use online ordering help. Reviewed 26 businesses; verified **${names.length}** leads (5 High, ${names.length - 5} Medium). *Sample data from the demo server.*`, '',
  '## Ranked leads', '',
  '| rank | business | industry | address | website | public_contact | documented_role | sources | phone_number | email | date_checked |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...names.map((name, i) => `| ${i + 1} | ${name} | Restaurant | ${100 + i * 7} Grand Ave, Oakland, CA 94610 | [Website](https://${slug(name)}.example.com) | (510) 555-0${100 + i} | Owner (public) | [Menu page](https://${slug(name)}.example.com/menu) | (510) 555-0${100 + i} |  | 2026-12-04 |`),
  '',
  '## Five strongest prospects', '',
  ...names.slice(0, 5).flatMap((name, i) => [`### ${i + 1}. ${name}`, '', '**Why it qualifies:** The menu page says orders are taken by phone only ([Menu page](https://example.com/menu), checked 2026-12-04).', '', '**Outreach draft:**', '', `> I noticed ${name} takes orders by phone only. Would a short conversation about simple online ordering be useful?`, '']),
  '```csv',
  '"rank","business","industry","address","estimated_latitude","estimated_longitude","distance_miles_estimate","website","verified_workflow","inferred_service","public_contact","documented_role","score_evidence","score_fit","score_ease","score_total","priority","sources","phone_number","email","date_checked"',
  ...names.map((name, i) => `"${i + 1}","${name}","Restaurant","${100 + i * 7} Grand Ave, Oakland, CA 94610","37.81","-122.25","${(0.4 + i * 0.3).toFixed(1)}","https://${slug(name)}.example.com","Orders by phone only","Online ordering setup","(510) 555-0${100 + i}","","4","5","4","13","${i < 5 ? 'High' : 'Medium'}","[[""Menu page"",""https://${slug(name)}.example.com/menu""]]","(510) 555-0${100 + i}","","2026-12-04"`),
  '```', '',
  '**Advertisement**', '', ad, '', '© 2026 Info Pioneer. All rights reserved.',
].join('\n');
const content = [
  {type:'thinking', thinking:'Search for Oakland restaurants that take orders by phone, then verify each on its own website.', signature:'demo'},
  {type:'server_tool_use', id:'s1', name:'web_search', input:{query:'Oakland 94612 restaurants order by phone'}},
  {type:'web_search_tool_result', tool_use_id:'s1', content:Array.from({length:8}, (_, i) => ({type:'web_search_result', url:`https://r${i}.example`, title:`Result ${i}`, encrypted_content:'demo'}))},
  {type:'server_tool_use', id:'f1', name:'web_fetch', input:{url:'https://www.caferumi.example.com/menu'}},
  {type:'web_fetch_tool_result', tool_use_id:'f1', content:{type:'web_fetch_result', url:'https://caferumi.example.com/menu', content:{type:'document'}}},
  {type:'server_tool_use', id:'f2', name:'web_fetch', input:{url:'https://taqueriaelsol.example.com/'}},
  {type:'web_fetch_tool_result', tool_use_id:'f2', content:{type:'web_fetch_result', url:'https://taqueriaelsol.example.com/', content:{type:'document'}}},
  {type:'text', text:reply},
];

// Scripted client with the SDK's stream shape: raw events, finalMessage(), abort(), currentMessage.
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const client = {beta:{messages:{stream:() => {
  let aborted = false;
  const snapshot = {content:[]};
  const check = () => { if (aborted) throw Object.assign(new Error('aborted'), {name:'APIUserAbortError'}); };
  return {
    abort() { aborted = true; },
    get currentMessage() { return snapshot; },
    async finalMessage() { return {content, stop_reason:'end_turn', usage:{input_tokens:1200}}; },
    async *[Symbol.asyncIterator]() {
      for (const [index, block] of content.entries()) {
        await sleep(700); check();
        if (block.type === 'text') {
          snapshot.content[index] = {type:'text', text:''};
          yield {type:'content_block_start', index, content_block:{type:'text', text:''}};
          for (const piece of block.text.match(/[\s\S]{1,90}/g)) {
            await sleep(12); check();
            snapshot.content[index].text += piece;
            yield {type:'content_block_delta', index, delta:{type:'text_delta', text:piece}};
          }
        } else if (block.type === 'thinking') {
          yield {type:'content_block_start', index, content_block:{type:'thinking', thinking:'', signature:''}};
          yield {type:'content_block_delta', index, delta:{type:'thinking_delta', thinking:block.thinking}};
        } else if (block.type === 'server_tool_use') {
          yield {type:'content_block_start', index, content_block:{...block, input:{}}};
          yield {type:'content_block_delta', index, delta:{type:'input_json_delta', partial_json:JSON.stringify(block.input)}};
        } else {
          yield {type:'content_block_start', index, content_block:block};
        }
        snapshot.content[index] = block;
        yield {type:'content_block_stop', index};
      }
    },
  };
}}}};

http.createServer(async (req, res) => {
  const url = `http://${req.headers.host}${req.url}`;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const request = new Request(url, {method:req.method, headers:req.headers, body:['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)});
  const {pathname} = new URL(url);
  const response = isChatPath(pathname) ? await chatResponse(request, env, {waitUntil() {}}, {createClient:() => client}) : asset(pathname);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) return res.end();
  const reader = response.body.getReader();
  res.on('close', () => { if (!res.writableEnded) reader.cancel().catch(() => {}); });
  for (;;) { const {value, done} = await reader.read(); if (done) break; res.write(value); }
  res.end();
}).listen(port, () => console.log(`web_harness_starterkit demo (sample replies, no API key): http://localhost:${port}/`));
