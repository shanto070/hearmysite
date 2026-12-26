// Runs inside the sandboxed copy of the page. It has no access to
// HearMySite itself; the two sides only exchange messages.
(() => {
  const keys = new WeakMap(), els = new Map();
  let next = 1, fixes = new Map(), extra = [], applied = [], mode = 'before';
  const key = (el) => { if (!keys.has(el)) { keys.set(el, next); els.set(next++, el); } return keys.get(el); };
  const send = (m) => parent.postMessage({ hms: true, ...m }, '*');
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const words = (s) => clean((s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_+.]+/g, ' '));

  // ---- Suggested wording that needs no AI ----
  const fileName = (src) => { try { return decodeURIComponent(new URL(src, document.baseURI).pathname.split('/').pop()); } catch { return ''; } };
  function guessAlt(el) {
    const cap1 = el.closest('figure')?.querySelector('figcaption');
    if (cap1) return { text: clean(cap1.textContent).slice(0, 120), from: 'the caption' };
    const w = words(fileName(el.currentSrc || el.src || '').replace(/\.\w+$/, ''));
    if (/^[a-z][a-z ]{4,}$/i.test(w) && w.includes(' ') && !/^(img|image|photo|dsc|screenshot|untitled|banner|hero)\b/i.test(w)) return { text: cap(w.toLowerCase()), from: 'the file name' };
    return { text: '', from: '' };
  }
  const ICONS = { search: 'Search', magnif: 'Search', cart: 'Shopping cart', basket: 'Shopping cart', menu: 'Menu', hamburger: 'Menu', bars: 'Menu', close: 'Close', times: 'Close', dismiss: 'Close', facebook: 'Facebook', twitter: 'Twitter', instagram: 'Instagram', linkedin: 'LinkedIn', youtube: 'YouTube', whatsapp: 'WhatsApp', github: 'GitHub', user: 'Account', account: 'Account', login: 'Log in', phone: 'Phone', tel: 'Phone', mail: 'Email', envelope: 'Email', home: 'Home', logo: 'Home', prev: 'Previous', next: 'Next', play: 'Play', share: 'Share', print: 'Print', download: 'Download', heart: 'Save to favourites', bell: 'Notifications', settings: 'Settings', gear: 'Settings', language: 'Change language' };
  function guessName(el) {
    const bits = [el, ...el.querySelectorAll('*')].slice(0, 12).map((e) => `${e.getAttribute('class') || ''} ${e.id || ''} ${e.getAttribute('href') || ''} ${e.getAttribute('xlink:href') || ''} ${e.getAttribute('src') || ''}`).join(' ').toLowerCase();
    const hit = Object.keys(ICONS).find((k) => new RegExp(`(^|[^a-z])${k}`).test(bits));
    if (hit) return { text: ICONS[hit], from: 'its icon or address' };
    const href = el.getAttribute('href');
    if (href) { const w = words(fileName(href).replace(/\.(html?|php|aspx?)$/i, '')); if (/^[a-z][a-z0-9 ]{2,110}$/i.test(w) && !/\d{6}/.test(w)) return { text: cap(w), from: 'its address' }; }
    return { text: '', from: '' };
  }
  function guessLabel(el) {
    if (el.placeholder) return { text: clean(el.placeholder), from: 'the placeholder' };
    let p = el.previousSibling;
    while (p && !clean(p.textContent)) p = p.previousSibling;
    const t = clean(p?.textContent);
    if (t && t.length < 60) return { text: t.replace(/[:*]+$/, '').trim(), from: 'the text before it' };
    const w = words(el.name || el.id);
    return w ? { text: cap(w), from: 'its code name' } : { text: '', from: '' };
  }
  function guessLang() {
    const t = (document.body?.innerText || '').slice(0, 4000);
    const table = [['bn', /[\u0980-\u09ff]/g], ['hi', /[\u0900-\u097f]/g], ['ar', /[\u0600-\u06ff]/g], ['ja', /[\u3040-\u30ff]/g], ['ko', /[\uac00-\ud7af]/g], ['zh', /[\u4e00-\u9fff]/g], ['ru', /[\u0400-\u04ff]/g]];
    for (const [l, re] of table) if ((t.match(re) || []).length > t.length * 0.15) return { text: l, from: 'the letters on the page' };
    return { text: 'en', from: 'the letters on the page' };
  }

  // ---- Contrast ----
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  function nearestColor(fg, bg, need) {
    const f = rgb(fg), b = rgb(bg);
    let best = null;
    for (const end of [[0, 0, 0], [255, 255, 255]]) for (let t = 0; t <= 1.0001; t += 0.02) {
      const c = f.map((v, i) => Math.round(v + (end[i] - v) * Math.min(t, 1)));
      if (ratio(c, b) >= need) { if (!best || t < best.t) best = { t, c }; break; }
    }
    return best && hex(best.c);
  }

  // ---- How to repair each kind of problem ----
  const attr = (name) => (el, v) => { const old = el.getAttribute(name); el.setAttribute(name, v); return () => (old === null ? el.removeAttribute(name) : el.setAttribute(name, old)); };
  const NAME = { field: 'name', ask: 'What should it be called?', guess: guessName, set: attr('aria-label'), attr: 'aria-label' };
  const LABEL = { ...NAME, ask: 'What should go in this box?', guess: guessLabel };
  const ALT = { field: 'alt', ask: 'What does the image show?', guess: guessAlt, set: attr('alt'), attr: 'alt' };
  const FIX = {
    'image-alt': ALT, 'input-image-alt': ALT, 'area-alt': { ...NAME, set: attr('alt'), attr: 'alt' },
    'role-img-alt': { ...NAME, ask: ALT.ask }, 'svg-img-alt': { ...NAME, ask: ALT.ask },
    'button-name': NAME, 'link-name': NAME, 'aria-command-name': NAME, 'input-button-name': NAME,
    label: LABEL, 'select-name': LABEL, 'aria-input-field-name': LABEL, 'aria-toggle-field-name': LABEL,
    'html-has-lang': { field: 'lang', ask: 'Which language is the page in?', guess: guessLang, set: attr('lang'), attr: 'lang' },
    'document-title': { field: 'title', ask: 'What is this page called?', guess: () => { const t = clean(document.querySelector('h1,h2')?.textContent); return { text: t, from: t && 'the main heading' }; },
      set: (el, v) => { const old = document.title; document.title = v; return () => { document.title = old; }; } },
    'color-contrast': { field: 'color', ask: 'Text colour', set: (el, v) => { const o = el.style.getPropertyValue('color'), p = el.style.getPropertyPriority('color'); el.style.setProperty('color', v, 'important'); return () => (o ? el.style.setProperty('color', o, p) : el.style.removeProperty('color')); } },
  };
  FIX['html-lang-valid'] = FIX['html-has-lang'];
  const tag = (el, limit = 260) => { const c = el.cloneNode(false); c.removeAttribute('data-hms-on'); if (c.src?.startsWith?.('data:')) c.setAttribute('src', '…'); const s = c.outerHTML.replace(/<\/[^>]+>$/, ''); return s.length > limit ? s.slice(0, limit) + '…' : s; };
  function fixedCode(el, rule, v) {
    const f = FIX[rule];
    if (f.field === 'title') return `<title>${v.replace(/</g, '&lt;')}</title>`;
    if (f.field === 'color') return `color: ${v};`;
    const c = el.cloneNode(false); c.setAttribute(f.attr, v); if (c.src?.startsWith?.('data:')) c.setAttribute('src', '…');
    c.removeAttribute('data-hms-on');
    return c.outerHTML.replace(/<\/[^>]+>$/, '').slice(0, 600);
  }

  // ---- What a screen reader would say ----
  const BLOCK = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BR|DD|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|TABLE|TD|TH|TR|UL|LEGEND|LABEL)$/;
  const FIELD = { textbox: 'edit text', searchbox: 'search box', combobox: 'combo box', listbox: 'list box', checkbox: 'checkbox', radio: 'radio button', slider: 'slider', spinbutton: 'number box', switch: 'switch' };
  const LAND = { navigation: 'navigation', main: 'main content', banner: 'banner', contentinfo: 'footer', search: 'search', complementary: 'side content' };
  function transcript() {
    const lines = [];
    axe.setup(document.documentElement);
    const { text, aria, dom } = axe.commons;
    const shown = (el) => { try { return dom.isVisibleToScreenReaders ? dom.isVisibleToScreenReaders(el) : true; } catch { return false; } };
    const nameOf = (el) => { try { return clean(text.accessibleText(el)); } catch { return ''; } };
    const roleOf = (el) => { try { return aria.getRole(el) || ''; } catch { return ''; } };
    let buf = '', bufEl = null;
    const flush = () => { const t = clean(buf); if (t && /[\p{L}\p{N}]/u.test(t)) lines.push({ k: key(bufEl), say: t.slice(0, 600), kind: 'text' }); buf = ''; bufEl = null; };
    const put = (el, say, kind, bad = false) => { flush(); lines.push({ k: key(el), say: say.slice(0, 600), kind, bad }); };
    const title = clean(document.title);
    lines.push({ k: key(document.documentElement), say: title ? `${title}, web page` : 'Untitled page', kind: 'title', bad: !title });
    const walk = (node) => {
      if (lines.length > 600) return;
      if (node.nodeType === 3) { if (clean(node.data)) { bufEl ||= node.parentElement; buf += node.data; } else buf += ' '; return; }
      if (node.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD)$/.test(node.tagName)) return;
      if (!shown(node)) return;
      const role = roleOf(node), block = BLOCK.test(node.tagName);
      if (role === 'heading') { const n = nameOf(node); const lv = node.getAttribute('aria-level') || node.tagName[1] || 2; put(node, n ? `Heading level ${lv}, ${n}` : `Heading level ${lv}, empty`, 'heading', !n); return; }
      if (role === 'link') { const n = nameOf(node); put(node, n ? `Link, ${n}` : `Link, ${(node.getAttribute('href') || 'no name').replace(/^(https?:\/\/|tel:\+?|mailto:)/, '').replace(/[/?=&_#.-]+/g, ' ').trim().slice(0, 60) || 'no name'}`, 'link', !n); return; }
      if (role === 'button') { const n = nameOf(node); put(node, n ? `${n}, button` : 'Button', 'button', !n); return; }
      if (role === 'img' || (node.tagName === 'IMG' && !['presentation', 'none'].includes(role))) { const n = nameOf(node); put(node, n ? `Image, ${n}` : 'Image, no description', 'image', !n); return; }
      if (FIELD[role] || /^(INPUT|SELECT|TEXTAREA)$/.test(node.tagName)) { const n = nameOf(node); const r = FIELD[role] || 'edit text'; put(node, n ? `${n}, ${r}` : `${cap(r)}, no label`, 'field', !n); return; }
      if (LAND[role]) put(node, `${cap(LAND[role])} region`, 'region');
      if (role === 'list') { const c = [...node.children].filter((e) => e.tagName === 'LI' || e.getAttribute('role') === 'listitem').length; if (c) put(node, `List, ${c} item${c > 1 ? 's' : ''}`, 'region'); }
      if (block) flush();
      if (node.tagName === 'SVG' || node.tagName === 'svg') return;
      (node.shadowRoot || node).childNodes.forEach(walk);
      if (block) flush();
    };
    try { if (document.body) walk(document.body); flush(); } finally { axe.teardown(); }
    return lines;
  }

  // ---- Finding problems ----
  async function audit() {
    const r = await axe.run(document, { resultTypes: ['violations'], elementRef: true, preload: false, iframes: false, rules: { region: { enabled: false } }, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
    return r.violations;
  }
  const count = (v) => v.reduce((n, x) => n + x.nodes.length, 0);
  function describe(violations) {
    const out = [];
    for (const v of violations) v.nodes.slice(0, 40).forEach((n) => {
      const el = n.element; if (!el) return;
      const f = FIX[v.id];
      const issue = { id: `${v.id}:${key(el)}`, k: key(el), rule: v.id, impact: v.impact || 'minor', best: !v.tags.some((t) => /^wcag/.test(t)), help: v.help, helpUrl: v.helpUrl, code: tag(el), why: clean((n.failureSummary || '').replace(/^Fix (any|all) of the following:/gm, '')) };
      if (f) {
        let g = { text: '', from: '' };
        if (v.id === 'color-contrast') {
          const d = [...n.any, ...n.all].find((c) => c.data?.fgColor)?.data;
          if (d?.bgColor) { const need = parseFloat(d.expectedContrastRatio) || 4.5; g = { text: nearestColor(d.fgColor, d.bgColor, need + 0.05) || '', from: 'the closest colour that passes' }; issue.why = `The contrast is ${d.contrastRatio} to 1. It needs at least ${need} to 1.`; issue.was = d.fgColor; issue.bg = d.bgColor; }
        } else g = f.guess(el);
        Object.assign(issue, { field: f.field, ask: f.ask, value: g.text || '', from: g.from || '' });
        if (/alt$/.test(v.id) && el.tagName === 'IMG') { issue.image = el.currentSrc || el.src; issue.near = clean((el.closest('a,figure,li,article,section') || el.parentElement)?.textContent).slice(0, 300); }
        if (g.text) { fixes.set(issue.id, { el, rule: v.id, value: g.text }); issue.fixed = fixedCode(el, v.id, g.text); }
      }
      out.push(issue);
    });
    return out;
  }
  function reviewItems() {
    const items = [];
    axe.setup(document.documentElement);
    try {
      document.querySelectorAll('img[alt], a[href]').forEach((el) => {
        if (items.length >= 80) return;
        const t = el.tagName === 'IMG' ? clean(el.alt) : clean(axe.commons.text.accessibleText(el));
        if (t) items.push({ id: key(el), type: el.tagName === 'IMG' ? 'image' : 'link', text: t.slice(0, 200), near: clean((el.closest('li,article,section,p,div') || el.parentElement)?.textContent).slice(0, 160) });
      });
    } finally { axe.teardown(); }
    return items;
  }
  const undo = () => { while (applied.length) applied.pop()(); };
  function apply() { undo(); for (const f of fixes.values()) if (f.value) applied.push(FIX[f.rule].set(f.el, f.value)); }

  // ---- Highlighting ----
  const style = document.createElement('style');
  style.textContent = '[data-hms-on]{outline:4px solid #F7C600!important;outline-offset:3px!important;box-shadow:0 0 0 8px #15233E!important}';
  document.head.append(style);
  let on = null;
  function focus(k) { on?.removeAttribute('data-hms-on'); on = els.get(k) || null; if (!on || on === document.documentElement) { on = null; scrollTo(0, 0); return; } on.setAttribute('data-hms-on', ''); const b = on.getBoundingClientRect(); if (b.top < 20 || b.bottom > innerHeight - 20) on.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }

  addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); let el = e.target; const chain = []; while (el && el.nodeType === 1) { chain.push(key(el)); el = el.parentElement; } send({ type: 'pick', chain }); }, true);
  addEventListener('submit', (e) => e.preventDefault(), true);

  let queue = Promise.resolve();
  const jobs = {
    async show(m) {
      mode = m.mode; if (mode === 'after') apply(); else undo();
      const lines = transcript();
      send({ type: 'lines', mode, lines });
      if (mode === 'after') { const v = await audit(); send({ type: 'recheck', left: count(v) }); }
    },
    async fix(m) {
      const cur = fixes.get(m.id) || { el: els.get(m.k), rule: m.rule };
      if (!cur.el || !FIX[cur.rule]) return;
      cur.value = m.value; if (m.value) fixes.set(m.id, cur); else fixes.delete(m.id);
      const was = mode; undo();
      send({ type: 'fixed', id: m.id, code: m.value ? fixedCode(cur.el, cur.rule, m.value) : '' });
      if (was === 'after') await jobs.show({ mode: 'after' });
    },
    async items() { const was = mode; undo(); const items = reviewItems(); if (was === 'after') apply(); send({ type: 'items', items }); },
    async wording(m) {
      const was = mode; undo();
      const out = m.findings.flatMap((f) => {
        const el = els.get(f.id); if (!el) return [];
        const rule = el.tagName === 'IMG' ? 'image-alt' : 'link-name', id = `wording:${f.id}`;
        fixes.set(id, { el, rule, value: f.better });
        return [{ id, k: f.id, rule, ai: true, impact: 'moderate', help: `"${f.quote}" does not say enough`, why: f.why, code: tag(el), field: FIX[rule].field, ask: rule === 'image-alt' ? FIX[rule].ask : 'What should the link say?', value: f.better, from: 'AI', fixed: fixedCode(el, rule, f.better) }];
      });
      send({ type: 'wording', issues: out });
      if (was === 'after') await jobs.show({ mode: 'after' });
    },
    async focus(m) { focus(m.k); },
  };
  addEventListener('message', (e) => { if (e.source !== parent || !jobs[e.data?.type]) return; queue = queue.then(() => jobs[e.data.type](e.data)).catch((err) => send({ type: 'error', message: String(err?.message || err) })); });

  // Some pages stay hidden until their own scripts run. Ours has no scripts,
  // so show large blocks that are still transparent and drop empty covers.
  function reveal() {
    const { body } = document;
    if (!body) return;
    const area = innerWidth * innerHeight, blocks = [document.documentElement, body, ...body.querySelectorAll('body>*,body>*>*,body>*>*>*,body>*>*>*>*,main,section')];
    for (const el of new Set(blocks)) {
      const cs = getComputedStyle(el), text = clean(el.textContent).length;
      if (text > 200 && el.getAttribute('aria-hidden') !== 'true') {
        if (Number(cs.opacity) < 0.1) el.style.setProperty('opacity', '1', 'important');
        if (cs.visibility === 'hidden' && (el === body || el === document.documentElement || el.parentElement === body)) el.style.setProperty('visibility', 'visible', 'important');
      }
      const b = el.getBoundingClientRect();
      if (text < 20 && cs.position === 'fixed' && b.width * b.height > area * 0.9 && !el.querySelector('img,video,input,a[href]')) el.style.setProperty('display', 'none', 'important');
    }
  }

  async function start() {
    reveal();
    const v = await audit();
    const issues = describe(v);
    // Which announcements belong to a problem element, or sit inside or around one.
    const lines = transcript();
    send({ type: 'ready', total: count(v), issues, lines, empty: !clean(document.body?.innerText) && lines.length < 3 });
  }
  const loaded = new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r, { once: true })));
  Promise.race([loaded, new Promise((r) => setTimeout(r, 7000))]).then(start).catch((err) => send({ type: 'error', message: String(err?.message || err) }));
})();
