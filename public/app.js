const $ = (id) => document.getElementById(id);
const SAMPLES = { clinic: 'samples/clinic.html' };
const state = { lines: [], issues: [], at: 0, playing: false, mode: 'before', total: 0, left: 0, ai: false, page: '', name: '' };
let frameReady = 0, timer, waiting = {};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const say = (t, err) => { $('status').textContent = t; $('status').classList.toggle('err', !!err); };
const tell = (m) => $('view').contentWindow.postMessage(m, '*');

// ---- Loading a page ----
async function api(path, body) {
  const r = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: 'The server did not answer properly. Try again.' }));
  if (!r.ok) throw new Error(d.error);
  return d;
}
api('api/status').then((d) => { state.ai = d.ai; }).catch(() => {});

async function openUrl(url) {
  if (!url.trim()) return say('Enter a web address first.', true);
  begin('Fetching the page…');
  try { const d = await api(`api/page?url=${encodeURIComponent(url)}`); show(d.html, d.url, d.url.replace(/^https?:\/\/|\/$/g, '')); } catch (e) { fail(e.message || 'The page could not be fetched.'); }
}
async function openSample(name) {
  begin('Opening the sample…');
  try { const r = await fetch(SAMPLES[name]); if (!r.ok) throw 0; show(await r.text(), new URL(SAMPLES[name], location).href, 'Sample: Riverside Clinic'); } catch { fail('The sample could not be opened.'); }
}
function begin(text) { stop(); clearTimeout(frameReady); $('work').hidden = true; say(text); }
function fail(text) { clearTimeout(frameReady); say(text, true); if ($('work').hidden) { $('home').hidden = false; $('again').hidden = true; } }

function show(html, base, name) {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const pageBase = doc.querySelector('base[href]')?.getAttribute('href');
  doc.querySelectorAll('script,noscript,base,object,embed,meta[http-equiv],link[rel~=preload],link[rel~=modulepreload],link[rel~=prefetch]').forEach((e) => e.remove());
  doc.querySelectorAll('*').forEach((e) => {
    for (const a of [...e.attributes]) if (/^on/i.test(a.name) || a.name === 'nonce' || a.name === 'autofocus') e.removeAttribute(a.name);
    if (e.tagName === 'IFRAME') { e.removeAttribute('src'); e.removeAttribute('srcdoc'); }
    if (e.tagName === 'IMG') {
      const lazy = e.getAttribute('data-src') || e.getAttribute('data-lazy-src');
      if (lazy && (!e.getAttribute('src') || e.getAttribute('src').startsWith('data:'))) e.setAttribute('src', lazy);
      e.removeAttribute('loading');
    }
  });
  const make = (tag, attrs) => { const e = doc.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  let href = base; try { href = new URL(pageBase || base, base).href; } catch { /* keep the page address */ }
  doc.head.prepend(make('meta', { charset: 'utf-8' }),
    make('meta', { 'http-equiv': 'Content-Security-Policy', content: `script-src 'nonce-${nonce}'; object-src 'none'; frame-src 'none'; connect-src 'none'; form-action 'none'` }),
    make('base', { href }));
  for (const f of ['vendor/axe.min.js', 'agent.js']) doc.body.append(make('script', { nonce, src: new URL(f, location).href }));
  Object.assign(state, { lines: [], issues: [], at: 0, mode: 'before', page: base, name });
  document.querySelector('[name=mode][value=before]').checked = true;
  say('Listening to the page…');
  $('home').hidden = true; $('again').hidden = false; $('url2').value = /^https?:/.test(base) && !name.startsWith('Sample') ? base : '';
  $('work').hidden = false; $('work').style.visibility = 'hidden';
  $('view').srcdoc = '<!doctype html>' + doc.documentElement.outerHTML;
  frameReady = setTimeout(() => { $('work').style.visibility = ''; $('work').hidden = true; fail('This page is too heavy to check here. Try a simpler page of the same site.'); }, 45000);
}

// ---- Messages from the copy of the page ----
addEventListener('message', (e) => {
  if (e.source !== $('view').contentWindow || !e.data?.hms) return;
  const m = e.data;
  if (m.type === 'ready') {
    clearTimeout(frameReady); $('work').style.visibility = '';
    Object.assign(state, { lines: m.lines, issues: m.issues, total: m.total, left: m.total });
    $('where').textContent = state.name; $('ai').hidden = !state.ai; $('review').disabled = false;
    say(m.empty ? 'This page is almost empty without its scripts, so there is little to hear. Open it in your browser, copy its HTML and paste it here.' : '');
    drawStrip(); drawList(); score(); move(0); $('play').focus();
  } else if (m.type === 'lines') { state.lines = m.lines; const again = state.playing; drawStrip(); state.at = Math.min(state.at, m.lines.length - 1); move(state.at); if (again) speak(); }
  else if (m.type === 'recheck') { state.left = m.left; score(); }
  else if (m.type === 'fixed') { const i = state.issues.find((x) => x.id === m.id); if (i) { i.fixed = m.code; paint(i); score(); } }
  else if (m.type === 'pick') { const n = m.chain.map((k) => state.lines.findIndex((l) => l.k === k)).find((x) => x >= 0); if (n >= 0) { move(n); if (state.playing) speak(); } }
  else if (m.type === 'items') waiting.items?.(m.items);
  else if (m.type === 'wording') { state.issues = [...m.issues, ...state.issues.filter((i) => !i.ai)]; drawList(); drawStrip(); move(state.at); }
  else if (m.type === 'error') { console.error(m.message); if ($('work').style.visibility === 'hidden') { $('work').style.visibility = ''; $('work').hidden = true; fail('This page could not be checked.'); } }
});

function score() {
  const fixes = state.issues.filter((i) => i.value).length;
  $('score').textContent = state.mode === 'before'
    ? (state.total ? `${plural(state.total, 'problem')} found` : 'No problems found by the automatic checks')
    : `Checked again: ${state.total} before, ${state.left} left`;
  $('fh').textContent = state.issues.length ? `Problems, ${fixes} of ${state.issues.length} with a fix` : 'No problems found';
  $('copyAll').hidden = !fixes;
  $('more').textContent = state.total > state.issues.length ? `Showing up to 40 of each kind, ${state.issues.length} of ${state.total} in all.` : '';
}

// ---- The strip and the voice ----
const isBad = (l) => l.bad || (state.mode === 'before' && state.issues.some((i) => i.ai && i.k === l.k));
function drawStrip() {
  $('strip').replaceChildren(...state.lines.map((l, n) => {
    const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.classList.toggle('bad', isBad(l));
    b.setAttribute('aria-label', `${n + 1}. ${l.say.slice(0, 80)}${isBad(l) ? ', sounds wrong' : ''}`); b.title = l.say.slice(0, 120);
    b.onclick = () => { move(n); start(); };
    return b;
  }));
}
$('strip').addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
  e.preventDefault(); const n = Math.max(0, Math.min(state.lines.length - 1, state.at + d)); move(n); if (state.playing) speak(); $('strip').children[n].focus();
});
function move(n) {
  const s = $('strip'); s.querySelector('.on')?.setAttribute('tabindex', -1); s.querySelector('.on')?.classList.remove('on');
  state.at = n; const l = state.lines[n]; if (!l) { $('now').textContent = ''; return; }
  const b = s.children[n]; b.classList.add('on'); b.tabIndex = 0;
  if (b.offsetTop - s.offsetTop < s.scrollTop || b.offsetTop - s.offsetTop > s.scrollTop + s.clientHeight - 24) s.scrollTop = b.offsetTop - s.offsetTop - 24;
  $('now').textContent = l.say; tell({ type: 'focus', k: l.k });
}
let turn = 0;
function speak() {
  const mine = ++turn; clearTimeout(timer); const synth = window.speechSynthesis; synth?.cancel();
  const l = state.lines[state.at]; if (!l) return stop();
  const rate = Number($('rate').value);
  const next = () => { if (mine !== turn || !state.playing) return; clearTimeout(timer); if (state.at + 1 >= state.lines.length) return stop(); move(state.at + 1); speak(); };
  const estimate = (l.say.length * 75) / rate + 700;
  if (!synth || !synth.getVoices().length) { timer = setTimeout(next, estimate); return; }
  const u = new SpeechSynthesisUtterance(l.say); u.rate = rate; u.lang = /[\u0980-\u09ff]/.test(l.say) ? 'bn-BD' : 'en-US'; u.onend = next;
  u.onerror = (e) => { if (!/cancel|interrupt/.test(e.error)) { clearTimeout(timer); timer = setTimeout(next, estimate); } };
  // Some browsers drop the end event, so never get stuck on one line.
  timer = setTimeout(next, estimate * 2 + 4000);
  state.utterance = u; synth.speak(u);
}
window.speechSynthesis?.getVoices();
function start() { state.playing = true; $('playText').textContent = 'Stop'; speak(); }
function stop() { state.playing = false; turn++; clearTimeout(timer); window.speechSynthesis?.cancel(); $('playText').textContent = 'Listen'; }
$('play').onclick = () => { if (state.playing) return stop(); if (state.at >= state.lines.length - 1) move(0); start(); };
$('rate').onchange = () => { if (state.playing) speak(); };
document.querySelectorAll('[name=mode]').forEach((r) => { r.onchange = () => { state.mode = r.value; $('score').textContent = r.value === 'after' ? 'Applying the fixes and checking again…' : ''; if (r.value === 'before') score(); tell({ type: 'show', mode: r.value }); }; });

// ---- The list of problems ----
const RANK = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const WORD = { critical: 'Blocks people', serious: 'Makes it hard', moderate: 'Gets in the way', minor: 'Small' };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
// What each fault means for the listener, in plain words.
const PLAIN = {
  'button-name': 'The listener hears only "button" and cannot know what it does.', 'link-name': 'The listener hears "link" and a piece of its address, not where it goes.',
  'image-alt': 'The listener learns that there is an image, but not what it shows.', label: 'The listener reaches a box without hearing what to type in it.', 'select-name': 'The listener reaches a list of choices without hearing what the choice is about.',
  'html-has-lang': 'The voice may read the page with the pronunciation of the wrong language.', 'document-title': 'With many tabs open, the listener cannot tell which one this is.',
  'landmark-one-main': 'The listener has no way to jump past the menu to the main part. Put the main content inside <main>.', 'page-has-heading-one': 'Many listeners move by headings and expect one main heading. Make the page title an <h1>.',
  'heading-order': 'Heading levels jump, so the outline of the page is hard to follow. Use the next level down without skipping.',
};
const heard = (i) => state.lines.findIndex((l) => l.k === i.k);
function drawList() { state.issues.sort((a, b) => RANK[a.impact] - RANK[b.impact]); $('list').replaceChildren(...state.issues.map(row)); }
function paint(i) {
  const d = document.querySelector(`[data-id="${CSS.escape(i.id)}"]`); if (!d) return;
  const s = d.querySelector('.state'); s.textContent = i.value ? 'Fix ready' : i.field ? 'Needs your words' : 'Fix by hand'; s.classList.toggle('ok', !!i.value);
  const p = d.querySelector('.fixed'); if (p) { p.hidden = !i.fixed; p.querySelector('pre').textContent = i.fixed || ''; }
  const c = d.querySelector('.sample'); if (c && i.value) c.style.color = i.value;
}
function row(i) {
  const d = el('details', { className: 'fault' }); d.dataset.id = i.id;
  d.append(el('summary', {}, el('b', { textContent: i.help }), el('span', { className: 'state' }), el('small', { textContent: `${WORD[i.impact]}${i.best ? ', good practice' : ''}. ${i.code.slice(0, 90)}` })));
  d.ontoggle = () => {
    if (!d.open || d.dataset.built) { if (d.open) tell({ type: 'focus', k: i.k }); return; }
    d.dataset.built = 1; tell({ type: 'focus', k: i.k });
    const body = el('div', { className: 'body' }, el('p', { textContent: (!i.ai && PLAIN[i.rule]) || i.why }));
    if (i.field) {
      const input = el('input', { value: i.value, type: i.field === 'color' ? 'color' : 'text' });
      let t; input.oninput = () => { i.value = input.value.trim(); hint.textContent = ''; clearTimeout(t); t = setTimeout(() => tell({ type: 'fix', id: i.id, k: i.k, rule: i.rule, value: i.value }), 350); };
      const hint = el('span', { className: 'hint', textContent: !i.value ? '' : i.from === 'AI' ? 'Written by AI. Check that it is true.' : i.field === 'color' ? `Suggested: ${i.from}.` : `Guessed from ${i.from}. Check that it is right.` });
      body.append(el('label', {}, i.ask, input), hint);
      if (i.field === 'color') { const s = el('p', { className: 'sample', textContent: 'How the text will look' }); s.style.background = i.bg; body.append(s); }
      if (i.image && state.ai && /^https?:/.test(i.image)) {
        const b = el('button', { type: 'button', textContent: 'Describe with AI' });
        b.onclick = async () => { b.disabled = true; hint.textContent = 'Looking at the image…'; try { const r = await api('api/ai', { kind: 'describe', imageUrl: i.image, context: i.near }); input.value = r.alt; input.oninput(); hint.textContent = 'Written by AI. Check that it is true.'; } catch (e) { hint.textContent = e.message; } b.disabled = false; };
        body.append(el('div', { className: 'acts' }, b));
      }
      body.append(el('div', { className: 'fixed' }, el('pre'), copyButton(() => i.fixed)));
    } else body.append(el('pre', { textContent: i.code }));
    const acts = el('div', { className: 'acts' });
    if (heard(i) >= 0) { const b = el('button', { type: 'button', textContent: 'Hear this part' }); b.onclick = () => { const n = heard(i); if (n >= 0) { move(n); start(); } }; acts.append(b); }
    if (i.helpUrl) acts.append(el('a', { href: i.helpUrl, target: '_blank', rel: 'noopener', textContent: 'Read about this rule' }));
    if (acts.children.length) body.append(acts);
    d.append(body); paint(i);
  };
  queueMicrotask(() => paint(i));
  return d;
}
function copyButton(get, label = 'Copy fix') {
  const b = el('button', { type: 'button', textContent: label });
  b.onclick = async () => { try { await navigator.clipboard.writeText(get()); b.textContent = 'Copied'; } catch { b.textContent = 'Select the text to copy it'; } setTimeout(() => { b.textContent = label; }, 2000); };
  const box = el('div', { className: 'acts' }, b); box.style.marginTop = '.6rem'; return box;
}
$('copyAll').onclick = async () => {
  const md = `# Fixes for ${state.name}\n\n` + state.issues.filter((i) => i.fixed).map((i) => `## ${i.help}\n\n${(!i.ai && PLAIN[i.rule]) || i.why}\n\nNow:\n\n    ${i.code}\n\nChange to:\n\n    ${i.fixed}\n`).join('\n');
  const b = $('copyAll'); try { await navigator.clipboard.writeText(md); b.textContent = 'Copied'; } catch { b.textContent = 'Copying is blocked'; } setTimeout(() => { b.textContent = 'Copy all fixes'; }, 2000);
};
$('review').onclick = async () => {
  const b = $('review'), n = $('aiNote'); b.disabled = true; n.textContent = 'Reading the wording…';
  try {
    const items = await new Promise((r) => { waiting.items = r; tell({ type: 'items' }); });
    const d = await api('api/ai', { kind: 'review', items });
    n.textContent = d.findings.length ? `${plural(d.findings.length, 'weak text')} found in ${d.checked} checked. They are in the list below.` : `Checked ${plural(d.checked, 'text')}. Nothing unclear found.`;
    if (d.findings.length) tell({ type: 'wording', findings: d.findings });
  } catch (e) { n.textContent = e.message; }
  b.disabled = false;
};

$('go').onsubmit = (e) => { e.preventDefault(); openUrl($('url').value); };
$('again').onsubmit = (e) => { e.preventDefault(); openUrl($('url2').value); };
$('paste').onsubmit = (e) => { e.preventDefault(); if (!$('html').value.trim()) return say('Paste the HTML first.', true); begin('Reading the HTML…'); show($('html').value, 'https://pasted.invalid/', 'Pasted HTML'); };
document.querySelectorAll('[data-sample]').forEach((b) => { b.onclick = () => openSample(b.dataset.sample); });
addEventListener('pagehide', () => window.speechSynthesis?.cancel());
