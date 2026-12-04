// web_harness_starterkit chat page. One conversation per visit, nothing saved: reloading starts over, and the page deletes its
// conversation on the server when it closes. Talks to /api/chat (src/chat.js).
// Model and visitor text only ever reaches the page through textContent; never innerHTML.
(() => {
  'use strict';

  const agentBase = new URL('./', document.currentScript.src);
  const api = new URL('api/chat/', agentBase);
  const maxText = 2000;
  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('aria-') || key.startsWith('data-') || key === 'role' || key === 'type' || key === 'title') node.setAttribute(key, value);
      else node[key] = value;
    }
    for (const child of children) if (child != null) node.append(child);
    return node;
  };

  const thread = $('thread');
  const messagesEl = $('messages');
  const input = $('composer-input');
  const sendButton = $('send-button');
  const statusEl = $('status');
  const state = {conversation:null, running:null, available:true};

  const announce = message => { statusEl.textContent = ''; requestAnimationFrame(() => { statusEl.textContent = message; }); };

  // --- Markdown to DOM (paragraphs, headings, emphasis, code, lists, tables, links, quotes, rules) ---

  function safeHref(href) {
    try {
      const url = new URL(href);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch { return null; }
  }

  function link(href, children) {
    const safe = safeHref(href);
    if (!safe) return children;
    const a = el('a', {href:safe, target:'_blank', rel:'noopener noreferrer nofollow'});
    a.append(...children);
    return [a];
  }

  const inlinePattern = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|(https?:\/\/[^\s<>()"'`]+[^\s<>()"'`.,;:!?])|\*([^*\s][^*\n]*?)\*|(?<![\w])_([^_\s][^_\n]*?)_(?![\w])/g;

  function inline(text) {
    const out = [];
    let last = 0;
    for (const match of text.matchAll(inlinePattern)) {
      if (match.index > last) out.push(document.createTextNode(text.slice(last, match.index)));
      const [whole, code, bold, bold2, linkText, href, bare, italic, italic2] = match;
      if (code !== undefined) out.push(el('code', {text:code}));
      else if (bold !== undefined || bold2 !== undefined) { const b = el('strong'); b.append(...inline(bold ?? bold2)); out.push(b); }
      else if (linkText !== undefined) out.push(...link(href, inline(linkText)));
      else if (bare !== undefined) out.push(...link(bare, [document.createTextNode(bare)]));
      else if (italic !== undefined || italic2 !== undefined) { const i = el('em'); i.append(...inline(italic ?? italic2)); out.push(i); }
      else out.push(document.createTextNode(whole));
      last = match.index + whole.length;
    }
    if (last < text.length) out.push(document.createTextNode(text.slice(last)));
    return out;
  }

  const cells = line => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
  const isTableRule = line => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

  function renderMarkdown(source, target) {
    target.replaceChildren();
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    let paragraph = [];
    const flush = () => {
      if (!paragraph.length) return;
      const p = el('p');
      paragraph.forEach((line, index) => { if (index) p.append(el('br')); p.append(...inline(line)); });
      target.append(p);
      paragraph = [];
    };
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.match(/^\s*(`{3,}|~{3,})\s*([\w-]*)/);
      if (fence) {
        flush();
        const body = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
        const closed = i < lines.length;
        i++;
        if (fence[2].toLowerCase() === 'csv') { target.append(csvCard(body.join('\n').trim(), closed)); continue; }
        const code = el('code', {text:body.join('\n')});
        if (fence[2]) code.dataset.lang = fence[2].toLowerCase();
        target.append(el('pre', {}, code));
        continue;
      }
      if (!line.trim()) { flush(); i++; continue; }
      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) { flush(); const h = el(`h${Math.min(heading[1].length + 1, 4)}`); h.append(...inline(heading[2].replace(/\s+#+\s*$/, ''))); target.append(h); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); target.append(el('hr')); i++; continue; }
      if (line.includes('|') && i + 1 < lines.length && isTableRule(lines[i + 1])) {
        flush();
        const table = el('table');
        const head = el('tr');
        for (const cell of cells(line)) { const th = el('th', {scope:'col'}); th.append(...inline(cell)); head.append(th); }
        table.append(el('thead', {}, head));
        const body = el('tbody');
        i += 2;
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          const row = el('tr');
          for (const cell of cells(lines[i])) { const td = el('td'); td.append(...inline(cell)); row.append(td); }
          body.append(row);
          i++;
        }
        table.append(body);
        target.append(el('div', {class:'table-wrap', tabIndex:0, role:'region', 'aria-label':'Table'}, table));
        continue;
      }
      const item = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
      if (item) {
        flush();
        const ordered = /\d/.test(item[1]);
        const list = el(ordered ? 'ol' : 'ul');
        while (i < lines.length) {
          const next = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
          if (next && /\d/.test(next[1]) === ordered) { const li = el('li'); li.append(...inline(next[2])); list.append(li); i++; }
          else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && list.lastChild) { list.lastChild.append(el('br'), ...inline(lines[i].trim())); i++; }
          else break;
        }
        target.append(list);
        continue;
      }
      if (/^\s*>/.test(line)) {
        flush();
        const quote = el('blockquote');
        const quoted = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s*>\s?/, ''));
        renderMarkdown(quoted.join('\n'), quote);
        target.append(quote);
        continue;
      }
      paragraph.push(line);
      i++;
    }
    flush();
  }

  // Columns in a CSV header row, counting commas outside quotes.
  const csvColumns = header => {
    let count = header ? 1 : 0;
    let quoted = false;
    for (const char of header) { if (char === '"') quoted = !quoted; else if (char === ',' && !quoted) count++; }
    return count;
  };

  // The leads.csv block as a file card: "Writing…" while it streams, then download, copy, and an optional preview.
  function csvCard(csv, closed) {
    const lines = csv ? csv.split('\n') : [];
    const rows = Math.max(0, lines.length - 1);
    const meta = closed
      ? `${rows} ${rows === 1 ? 'lead' : 'leads'} · ${csvColumns(lines[0] || '')} columns`
      : `Writing… ${rows} ${rows === 1 ? 'row' : 'rows'} so far`;
    const card = el('div', {class:`file-card${closed ? '' : ' is-writing'}`, role:'group', 'aria-label':'leads.csv'},
      el('span', {class:'file-icon', 'aria-hidden':'true', text:'CSV'}),
      el('span', {class:'file-text'}, el('b', {text:'leads.csv'}), el('span', {text:meta})));
    if (closed && csv) {
      card.append(csvActions(csv));
      const preview = el('details', {class:'file-preview'}, el('summary', {text:'Preview'}), el('pre', {}, el('code', {text:csv})));
      return el('div', {class:'file'}, card, preview);
    }
    return el('div', {class:'file'}, card);
  }

  // --- API ---

  const call = (path, {method = 'POST', body, signal, keepalive} = {}) => fetch(new URL(path, api), {
    method, signal, keepalive, credentials:'same-origin',
    headers:body !== undefined ? {'Content-Type':'application/json'} : {},
    body:body !== undefined ? JSON.stringify(body) : undefined,
  });
  const errorOf = async response => {
    try { return (await response.json()).error || 'Something went wrong. Please try again.'; } catch { return 'Something went wrong. Please try again.'; }
  };

  // --- Scrolling ---

  const atBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
  const jump = $('jump-latest');
  function follow(wasAtBottom) {
    if (wasAtBottom) { thread.scrollTop = thread.scrollHeight; jump.hidden = true; } else jump.hidden = false;
  }
  thread.addEventListener('scroll', () => { if (atBottom()) jump.hidden = true; });
  jump.addEventListener('click', () => { thread.scrollTop = thread.scrollHeight; jump.hidden = true; input.focus(); });

  function unavailable(message) {
    state.available = false;
    $('setup-notice').hidden = false;
    $('setup-notice-text').textContent = message;
    $('hero').hidden = true;
    input.disabled = true;
    updateComposer();
  }

  // --- The agent's reply: steps, thinking, text ---

  const stepWords = {search:'Searching', fetch:'Reading'};
  const doneWords = {search:'Searched', fetch:'Read'};
  const stateText = step => step.status === 'running' ? '' : step.status === 'done' ? (step.kind === 'search' && step.count !== undefined ? `✓ ${step.count} results` : '✓') : step.status === 'error' ? 'Failed' : 'Stopped';

  function agentMessage() {
    const run = el('div', {class:'run is-running'});
    const summaryLabel = el('span', {text:'Researching…'});
    const summary = el('button', {class:'run-summary', type:'button', 'aria-expanded':'true'}, el('span', {class:'chevron', 'aria-hidden':'true', text:'›'}), summaryLabel);
    const stepList = el('ol', {class:'run-steps', 'aria-live':'polite', 'aria-relevant':'additions', 'aria-label':'Agent steps'});
    const thoughts = el('div', {class:'thoughts'});
    const latest = el('span', {class:'latest'});
    const thinkingEl = el('details', {class:'run-thinking'}, el('summary', {}, el('span', {text:'Thinking…'}), latest), thoughts);
    thinkingEl.hidden = true;
    run.append(summary, stepList, thinkingEl);
    let thoughtCount = 0;
    summary.addEventListener('click', () => {
      const open = summary.getAttribute('aria-expanded') !== 'true';
      summary.setAttribute('aria-expanded', String(open));
      stepList.hidden = !open;
      if (!run.classList.contains('is-running')) thinkingEl.hidden = !open || !thoughtCount;
    });
    const started = Date.now();
    const elapsed = () => { const s = Math.round((Date.now() - started) / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; };
    const clock = setInterval(() => { summaryLabel.textContent = `Researching… ${elapsed()}`; }, 1000);
    const reply = el('div', {class:'reply is-streaming'}, el('p'));
    const extras = el('div');
    const node = el('article', {class:'msg-agent', 'aria-label':'Lead research agent'}, el('span', {class:'agent-avatar', 'aria-hidden':'true', text:'LR'}), el('div', {class:'msg-agent-body'}, run, reply, extras));
    const rows = new Map();
    const view = {node, text:'', steps:new Map()};

    view.step = step => {
      const merged = Object.assign(view.steps.get(step.id) || {}, step);
      view.steps.set(step.id, merged);
      let row = rows.get(step.id);
      if (!row) {
        row = el('li', {class:'step'}, el('span', {class:'step-icon', 'aria-hidden':'true', text:merged.kind === 'search' ? '⌕' : '↗'}), el('span', {class:'step-text'}), el('span', {class:'step-state'}));
        rows.set(step.id, row);
        stepList.append(row);
      }
      row.className = `step is-${merged.status}`;
      const words = merged.status === 'running' ? stepWords : doneWords;
      row.children[1].replaceChildren(`${words[merged.kind] || 'Using'} `, el('b', {text:merged.kind === 'search' ? `“${merged.label}”` : merged.label}));
      row.children[2].textContent = stateText(merged);
    };
    view.thinking = text => {
      thoughtCount++;
      thinkingEl.hidden = false;
      latest.textContent = text.split('\n').find(line => line.trim()) || '';
      thoughts.append(el('p', {text}));
    };
    view.append = delta => { view.text += delta; view.dirty = true; };
    view.paint = () => {
      if (!view.dirty) return;
      view.dirty = false;
      renderMarkdown(view.text, reply);
    };
    view.finish = ({notice, error} = {}) => {
      clearInterval(clock);
      const took = elapsed();
      view.paint();
      if (!view.text) reply.replaceChildren();
      reply.classList.remove('is-streaming');
      run.classList.remove('is-running');
      for (const step of view.steps.values()) if (step.status === 'running') view.step({id:step.id, status:'stopped'});
      const counts = {search:0, fetch:0};
      for (const step of view.steps.values()) counts[step.kind] = (counts[step.kind] || 0) + 1;
      const parts = [];
      if (counts.search) parts.push(`Searched ${counts.search} ${counts.search === 1 ? 'time' : 'times'}`);
      if (counts.fetch) parts.push(`${parts.length ? 'read' : 'Read'} ${counts.fetch} ${counts.fetch === 1 ? 'page' : 'pages'}`);
      summaryLabel.textContent = parts.length ? `${parts.join(', ')} · ${took}` : (thoughtCount ? `Thought for ${took}` : '');
      summary.hidden = !parts.length && !thoughtCount;
      summary.setAttribute('aria-expanded', 'false');
      stepList.hidden = true;
      thinkingEl.hidden = true;
      thinkingEl.open = false;
      run.hidden = summary.hidden;
      if (notice) extras.append(el('p', {class:'notice', text:notice}));
      if (error) extras.append(el('p', {class:'notice is-error', role:'alert', text:error}));
    };
    return view;
  }

  function csvActions(csv) {
    const actions = el('div', {class:'reply-actions'});
    const download = el('button', {type:'button', text:'Download leads.csv'});
    download.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([csv + '\n'], {type:'text/csv;charset=utf-8'}));
      const a = el('a', {href:url, download:'leads.csv'});
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      announce('leads.csv downloaded.');
    });
    const copy = el('button', {type:'button', text:'Copy table'});
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(csv);
        copy.textContent = 'Copied';
        copy.classList.add('is-copied');
        announce('Table copied as CSV.');
        setTimeout(() => { copy.textContent = 'Copy table'; copy.classList.remove('is-copied'); }, 2000);
      } catch {
        if (actions.nextElementSibling?.classList.contains('copy-fallback')) return;
        const area = el('textarea', {class:'copy-fallback', readOnly:true, 'aria-label':'Lead table as CSV, select and copy'});
        area.value = csv;
        actions.after(area);
        area.focus();
        area.select();
        announce('Copying isn’t available here. The table is selected below; copy it with your keyboard.');
      }
    });
    actions.append(download, copy);
    return actions;
  }

  const stopNotices = {
    refusal:'The agent couldn’t help with this request. Try describing the businesses you’re looking for differently.',
    max_tokens:'The reply hit its length limit and was cut off. Ask the agent to continue, or narrow the search.',
    pause_turn:'The agent reached its step limit for this message. Send “continue” to let it keep going.',
  };

  // --- Sending ---

  function setRunning(controller) {
    state.running = controller;
    sendButton.classList.toggle('is-stop', Boolean(controller));
    sendButton.setAttribute('aria-label', controller ? 'Stop' : 'Send');
    sendButton.type = controller ? 'button' : 'submit';
    input.readOnly = Boolean(controller);
    updateComposer();
  }

  // --- Voice input (browser speech recognition; the button stays hidden where it isn't supported) ---

  const micButton = $('mic-button');
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voice = {recognition:null, base:''};

  function stopListening() {
    if (voice.recognition) voice.recognition.stop();
  }

  function setListening(on) {
    micButton.classList.toggle('is-listening', on);
    micButton.setAttribute('aria-pressed', String(on));
    micButton.setAttribute('aria-label', on ? 'Stop listening' : 'Speak your message');
    micButton.title = on ? 'Stop listening' : 'Speak your message';
  }

  function startListening() {
    if (voice.recognition || state.running || !state.available) return;
    const recognition = new Recognition();
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    voice.base = input.value.trim();
    recognition.addEventListener('result', event => {
      let heard = '';
      for (const result of event.results) heard += result[0].transcript;
      heard = heard.trim();
      input.value = `${voice.base}${voice.base && heard ? ' ' : ''}${heard}`.slice(0, maxText);
      updateComposer();
    });
    recognition.addEventListener('error', event => {
      const messages = {
        'not-allowed':'Microphone access was blocked. Allow it in your browser settings to use voice input.',
        'service-not-allowed':'Voice input isn’t available in this browser.',
        'audio-capture':'No microphone was found.',
        'network':'Voice input needs a network connection.',
      };
      if (messages[event.error]) announce(messages[event.error]);
    });
    recognition.addEventListener('end', () => {
      voice.recognition = null;
      setListening(false);
      if (state.running) return;
      announce('Stopped listening.');
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    voice.recognition = recognition;
    try { recognition.start(); } catch { voice.recognition = null; return; }
    setListening(true);
    announce('Listening. Speak your request.');
  }

  if (Recognition) {
    micButton.hidden = false;
    micButton.addEventListener('click', () => voice.recognition ? stopListening() : startListening());
  }

  function startConversationView() {
    document.body.classList.remove('is-empty');
  }

  async function send(text) {
    if (state.running || !state.available) return;
    stopListening();
    const controller = new AbortController();
    setRunning(controller);
    startConversationView();
    messagesEl.append(el('div', {class:'msg-user', text}));
    const view = agentMessage();
    messagesEl.append(view.node);
    follow(true);
    input.value = '';
    updateComposer();
    announce('Researching.');
    let painter;
    try {
      if (!state.conversation) {
        const created = await call('conversations');
        if (!created.ok) {
          if (created.status === 503) unavailable(await errorOf(created.clone()));
          throw Object.assign(new Error(await errorOf(created)), {visible:true});
        }
        state.conversation = (await created.json()).id;
      }
      const response = await call(`conversations/${state.conversation}/messages`, {body:{text}, signal:controller.signal});
      if (!response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
        if (response.status === 404) state.conversation = null;
        throw Object.assign(new Error(await errorOf(response)), {visible:true});
      }
      painter = setInterval(() => { const bottom = atBottom(); view.paint(); follow(bottom); }, 80);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      let ended = null;
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        buffer += value;
        let split;
        while ((split = buffer.indexOf('\n\n')) >= 0) {
          const chunk = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          if (!chunk.startsWith('data: ')) continue;
          let event;
          try { event = JSON.parse(chunk.slice(6)); } catch { continue; }
          const bottom = atBottom();
          if (event.type === 'step') view.step(event);
          else if (event.type === 'thinking') view.thinking(event.text);
          else if (event.type === 'text') view.append(event.delta);
          else if (event.type === 'done' || event.type === 'error') ended = event;
          if (event.type !== 'text') follow(bottom);
        }
      }
      clearInterval(painter);
      if (ended?.type === 'error') { view.finish({error:ended.message}); announce(ended.message); }
      else if (ended?.type === 'done') { view.finish({notice:stopNotices[ended.stop_reason]}); announce('Done.'); }
      else { view.finish({error:'The connection closed before the agent finished. Send your message again to retry.'}); announce('Connection closed.'); }
    } catch (error) {
      clearInterval(painter);
      if (controller.signal.aborted) { view.finish({notice:'Stopped.'}); announce('Stopped.'); }
      else { const message = error.visible ? error.message : 'Couldn’t reach the agent. Check your connection and try again.'; view.finish({error:message}); announce(message); }
    } finally {
      setRunning(null);
      follow(atBottom());
      input.focus();
    }
  }

  // Nothing is kept: when the page closes, delete this visit's conversation.
  window.addEventListener('pagehide', () => {
    if (state.conversation) call(`conversations/${state.conversation}`, {method:'DELETE', keepalive:true}).catch(() => {});
  });

  // --- Message box ---

  function updateComposer() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
    const count = $('composer-count');
    count.textContent = input.value.length >= maxText * .8 ? `${input.value.length.toLocaleString()} / ${maxText.toLocaleString()}` : '';
    count.classList.toggle('is-near', input.value.length >= maxText * .95);
    sendButton.disabled = !state.available || (!state.running && !input.value.trim());
    micButton.disabled = !state.available || Boolean(state.running);
  }

  input.addEventListener('input', updateComposer);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!state.running) $('composer').requestSubmit();
    }
  });
  $('composer').addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (text && !state.running) send(text);
  });
  sendButton.addEventListener('click', event => {
    if (state.running) { event.preventDefault(); state.running.abort(); }
  });
  document.querySelectorAll('.starter').forEach(button => button.addEventListener('click', () => {
    input.value = button.textContent;
    updateComposer();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }));

  // --- Help and Escape ---

  const help = $('agent-help');
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && help.open) { help.open = false; help.querySelector('summary').focus(); }
  });

  window.addEventListener('beforeunload', event => { if (state.running) event.preventDefault(); });
  updateComposer();
  input.focus();
})();
