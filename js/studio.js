/* NoCode Studio — the visual editor.
 * Pages, blocks, drag & drop, the inspector, data sources, login, memory, theme,
 * preview and publishing. The website itself is drawn by runtime.js. */
(function () {
  'use strict';
  const NC = createNoCodeRuntime();
  const { K, PRESETS, TEMPLATES } = window.NCLibrary;

  /* ================= helpers ================= */
  const $ = (s, r) => (r || document).querySelector(s);
  const deep = v => JSON.parse(JSON.stringify(v));
  const rid = (p) => (p || 'n') + Math.random().toString(36).slice(2, 9);
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const slugify = s => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const keyify = s => { const w = String(s || '').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean); const k = w.map((x, i) => i ? x[0].toUpperCase() + x.slice(1).toLowerCase() : x.toLowerCase()).join(''); return /^[a-z]/.test(k) ? k : 'data' + k; };
  const short = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };

  function el(tag, a, ...kids) {
    const e = document.createElement(tag);
    if (a) for (const k in a) {
      const v = a[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked') e.checked = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false && c !== '') e.append(c.nodeType ? c : String(c));
    return e;
  }
  function toast(msg, kind) {
    document.querySelectorAll('.s-toast').forEach(t => t.remove());
    const t = el('div', { class: 's-toast ' + (kind || ''), text: msg });
    document.body.append(t);
    setTimeout(() => t.remove(), kind === 'bad' ? 5000 : 2800);
  }

  /* ================= state ================= */
  const S = {
    project: null, pageId: null, sel: null, hover: null, mode: 'edit', device: 'desktop', tab: 'add',
    past: [], future: [], co: null, coAt: 0, viewAs: 'user', clip: null, drag: null, dropHint: null,
    open: { Content: true, Data: true, Columns: true, 'When clicked': true, 'When submitted': true, 'When an item is clicked': true, 'When a row is clicked': true, 'When changed': true },
    collapsed: {}, palQuery: ''
  };
  let editApp = null, liveApp = null;

  /* ================= storage ================= */
  const LS = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };
  const PKEY = id => 'ncs_project_' + id;
  function listProjects() { return (LS.get('ncs_index') || []).sort((a, b) => b.updated - a.updated); }
  let saveTimer = null;
  function scheduleSave() {
    setSaveState('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 350);
  }
  function saveNow() {
    if (!S.project) return;
    try {
      LS.set(PKEY(S.project.id), S.project);
      const idx = (LS.get('ncs_index') || []).filter(x => x.id !== S.project.id);
      idx.push({ id: S.project.id, name: S.project.name, updated: Date.now(), pages: S.project.pages.length });
      LS.set('ncs_index', idx);
      LS.set('ncs_last', S.project.id);
      setSaveState('✓ All changes saved');
    } catch (e) {
      setSaveState('⚠ Not saved — browser storage is full. Use ⋯ › Download project file.');
    }
  }
  function setSaveState(t) { const s = $('#saveState'); if (s) s.textContent = t; }

  function migrate(p) {
    const base = NCLibrary.baseProject(p.name);
    for (const k of ['theme', 'backend', 'auth']) p[k] = Object.assign({}, base[k], p[k] || {});
    p.layout = p.layout || { header: [], footer: [] };
    p.layout.header = p.layout.header || []; p.layout.footer = p.layout.footer || [];
    p.apis = p.apis || []; p.variables = p.variables || []; p.blocks = p.blocks || [];
    p.pages = (p.pages && p.pages.length) ? p.pages : base.pages.length ? base.pages : [NCLibrary.page(rid('pg_'), 'Home', '/', [])];
    p.pages.forEach(pg => { pg.children = pg.children || []; });
    return p;
  }
  function openProject(p) {
    if (S.mode === 'preview') setMode('edit');
    S.project = migrate(p);
    S.pageId = S.project.pages[0].id;
    S.sel = null; S.past = []; S.future = []; S.blockId = null;
    if (editApp) { editApp.destroy(); editApp = null; }
    saveNow();
    renderAll();
    refreshMissingSamples();
  }

  /* ================= tree utilities ================= */
  function currentPage() { return S.project.pages.find(p => p.id === S.pageId) || S.project.pages[0]; }
  const blockById = id => (S.project.blocks || []).find(b => b.id === id);
  function activeBlock() { return S.blockId ? blockById(S.blockId) : null; }
  function usesOf(blockId) { let c = 0; rootsAll().forEach(r => walk(r.list, n => { if (n.type === 'use' && n.props && n.props.block === blockId) c++; })); return c; }
  function blockUses(blockId, targetId, seen) {
    seen = seen || new Set();
    if (seen.has(blockId)) return false;
    seen.add(blockId);
    const b = blockById(blockId);
    let hit = false;
    walk(b ? b.children : [], n => { if (!hit && n.type === 'use' && n.props && (n.props.block === targetId || blockUses(n.props.block, targetId, seen))) hit = true; });
    return hit;
  }
  function rootsAll() {
    const p = S.project;
    const r = [{ zone: 'header', list: p.layout.header }, { zone: 'footer', list: p.layout.footer }];
    p.pages.forEach(pg => r.push({ zone: 'page', page: pg, list: pg.children }));
    (p.blocks || []).forEach(b => r.push({ zone: 'block', block: b, list: b.children }));
    return r;
  }
  function findIn(list, id, parent) {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n.id === id) return { node: n, list, index: i, parent };
      if (n.children) { const r = findIn(n.children, id, n); if (r) return r; }
    }
    return null;
  }
  function find(id) {
    if (!id || !S.project) return null;
    for (const r of rootsAll()) { const f = findIn(r.list, id, null); if (f) return Object.assign(f, { zone: r.zone, page: r.page, block: r.block }); }
    return null;
  }
  function zoneList(zone) { return zone === 'header' ? S.project.layout.header : zone === 'footer' ? S.project.layout.footer : activeBlock() ? activeBlock().children : currentPage().children; }
  function contains(ancestorId, id) {
    const a = find(ancestorId);
    return !!(a && a.node.children && findIn(a.node.children, id, a.node));
  }
  function ancestors(id) {
    const out = [];
    let f = find(id);
    while (f && f.parent) { out.unshift(f.parent); f = find(f.parent.id); }
    return out;
  }
  function reId(n) { n.id = rid(); (n.children || []).forEach(reId); return n; }
  function walk(list, fn) { (list || []).forEach(n => { fn(n); walk(n.children, fn); }); }
  const isContainer = n => !!(NC.components[n.type] && NC.components[n.type].container);
  const apiById = id => S.project.apis.find(a => a.id === id);
  const pageById = id => S.project.pages.find(p => p.id === id);

  /* ================= history ================= */
  function commit(fn, co) {
    const now = Date.now();
    if (!(co && S.co === co && now - S.coAt < 1500)) {
      S.past.push(JSON.stringify(S.project));
      if (S.past.length > 100) S.past.shift();
      S.future = [];
    }
    S.co = co || null; S.coAt = now;
    fn(S.project);
    changed();
  }
  function undo() { if (!S.past.length) return; S.future.push(JSON.stringify(S.project)); S.project = JSON.parse(S.past.pop()); S.co = null; afterHistory(); }
  function redo() { if (!S.future.length) return; S.past.push(JSON.stringify(S.project)); S.project = JSON.parse(S.future.pop()); S.co = null; afterHistory(); }
  function afterHistory() {
    if (!pageById(S.pageId)) S.pageId = S.project.pages[0].id;
    if (S.blockId && !activeBlock()) S.blockId = null;
    if (S.sel && !find(S.sel)) S.sel = null;
    renderAll(true);
    scheduleSave();
    refreshMissingSamples();
  }
  function typingIn(panelSel) {
    const a = document.activeElement;
    return !!(a && a.closest && a.closest(panelSel) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/checkbox|radio|color|button/.test(a.type))));
  }
  function changed() {
    if (S.sel && !find(S.sel)) S.sel = null;
    scheduleSave();
    renderCanvas();
    updateTop();
    renderCanvasBar();
    if (!typingIn('#rightPanel')) renderRight();
    if (!typingIn('#leftPanel') && S.tab !== 'add' && S.tab !== 'help') renderLeft();
  }

  /* value bindings: { get, set } pairs used by every control */
  const nodeBind = (id, bucket, key) => ({
    get: () => { const f = find(id); return f && f.node[bucket] ? f.node[bucket][key] : undefined; },
    set: v => commit(() => { const f = find(id); if (!f) return; const o = f.node[bucket] = f.node[bucket] || {}; if (v === '' || v == null) delete o[key]; else o[key] = v; }, id + bucket + key)
  });
  const P = (id, key) => nodeBind(id, 'props', key);
  const ST = (id, key) => nodeBind(id, 'style', key);
  const objBind = (id, pick, key, tag) => ({
    get: () => { const f = find(id); const o = f && pick(f.node, false); return o ? o[key] : undefined; },
    set: v => commit(() => { const f = find(id); if (!f) return; const o = pick(f.node, true); if (!o) return; if (v === '' || v == null) delete o[key]; else o[key] = v; }, id + tag + key)
  });
  const projBind = (...path) => ({
    get: () => path.reduce((o, k) => o == null ? undefined : o[k], S.project),
    set: v => commit(() => { let o = S.project; for (let i = 0; i < path.length - 1; i++) o = o[path[i]] = o[path[i]] || {}; o[path[path.length - 1]] = v; }, 'proj.' + path.join('.'))
  });
  const pageBind = (pid, key, after) => ({
    get: () => { const p = pageById(pid); return p ? p[key] : undefined; },
    set: v => commit(() => { const p = pageById(pid); if (!p) return; p[key] = v; if (after) after(p, v); }, 'page.' + pid + key)
  });

  /* ================= controls ================= */
  function F(label, ctl, hint) { return el('div', { class: 'f' }, label ? el('label', { class: 'f-l' }, label) : null, ctl, hint ? el('div', { class: 'f-h' }, hint) : null); }
  function inText(b, o) {
    o = o || {};
    const inp = el(o.multi ? 'textarea' : 'input', { class: 'f-in' + (o.mono ? ' mono' : ''), placeholder: o.ph || '', rows: o.multi ? (o.rows || 3) : null, type: o.multi ? null : (o.type || 'text'), spellcheck: o.mono ? 'false' : null, min: o.min, max: o.max });
    const cur = b.get();
    inp.value = cur == null ? '' : cur;
    inp.addEventListener('input', () => b.set(o.num ? (inp.value === '' ? '' : +inp.value) : inp.value));
    if (o.onChange) inp.addEventListener('change', () => o.onChange(inp.value));
    if (!o.data) return inp;
    const btn = el('button', { class: 'f-data', type: 'button', title: 'Insert live data (fields from your API, user, memory…)', text: '⚡' });
    btn.addEventListener('click', e => { e.preventDefault(); openPicker(btn, inp, o.data, o.pick); });
    return el('div', { class: 'f-withdata' }, inp, btn);
  }
  const inNum = (b, o) => inText(b, Object.assign({ type: 'number', num: true }, o));
  function inSelect(b, options, o) {
    o = o || {};
    const s = el('select', { class: 'f-in' });
    options.forEach(([v, l]) => s.append(el('option', { value: v }, l)));
    const cur = b.get();
    s.value = cur == null ? (o.def == null ? '' : o.def) : cur;
    if (s.selectedIndex < 0) s.selectedIndex = 0;
    s.addEventListener('change', () => b.set(o.num ? +s.value : s.value));
    return s;
  }
  function inSeg(b, options, o) {
    o = o || {};
    const cur = b.get() == null ? (o.def == null ? '' : o.def) : b.get();
    return el('div', { class: 'f-seg' }, options.map(([v, l, t]) => el('button', { type: 'button', title: t || null, class: String(cur) === String(v) ? 'on' : '', onclick: () => b.set(v) }, l)));
  }
  function inToggle(b, label, o) {
    o = o || {};
    const cur = b.get();
    const on = cur === undefined ? !!o.def : !!cur;
    return el('label', { class: 'f-tog' }, el('input', { type: 'checkbox', checked: on, onchange: e => b.set(e.target.checked) }), el('span', { class: 'sw' }), el('span', {}, label));
  }
  function inColor(b) {
    const cur = b.get() || '';
    const sw = [['', 'none', 'No color'], ['#ffffff', '#ffffff', 'White'], ['#f8fafc', '#f8fafc', 'Light'], ['var(--nb-surface)', 'var(--s-panel)', 'Card color (theme)'], ['var(--nb-primary)', S.project.theme.primary, 'Main color (theme)'], ['#0f172a', '#0f172a', 'Dark'], ['#64748b', '#64748b', 'Gray']];
    const picker = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#4f46e5', title: 'Pick any color' });
    picker.addEventListener('input', () => b.set(picker.value));
    return el('div', { class: 'f-sw' }, sw.map(([v, c, t]) => el('button', { type: 'button', title: t, class: (cur === v ? 'on ' : '') + (v ? '' : 'none'), style: v ? { background: c } : null, onclick: () => b.set(v) })), picker,
      el('input', { class: 'f-in mono', style: { width: '110px', flex: '1' }, value: cur, placeholder: 'or type #hex / gradient', oninput: e => b.set(e.target.value) }));
  }
  function inSize(b, presets) {
    presets = presets || [['', '–'], [0, '0'], [8, 'S'], [16, 'M'], [32, 'L'], [64, 'XL']];
    const cur = b.get();
    return el('div', { class: 'f-size' },
      el('div', { class: 'f-seg' }, presets.map(([v, l]) => el('button', { type: 'button', class: String(cur == null ? '' : cur) === String(v) ? 'on' : '', onclick: () => b.set(v) }, l))),
      inText(b, { type: 'number', num: true, ph: 'px' }));
  }
  function details(name, body, opts) {
    opts = opts || {};
    const d = el('details', { class: 'sec' }, el('summary', {}, opts.icon ? opts.icon + ' ' : '', name, opts.count ? el('span', { class: 'cnt' }, opts.count) : null), el('div', { class: 'sec-body' }, body));
    d.open = S.open[name] != null ? S.open[name] : !!opts.open;
    d.addEventListener('toggle', () => { S.open[name] = d.open; });
    return d;
  }

  /* ================= block types for the inspector ================= */
  const KIND_OPTS = [['text', 'Text'], ['email', 'Email'], ['password', 'Password'], ['number', 'Number'], ['tel', 'Phone'], ['date', 'Date'], ['url', 'Web address'], ['textarea', 'Long text'], ['select', 'Dropdown'], ['checkbox', 'Checkbox']];
  const TYPES = {
    box: { name: 'Box', icon: '▢', fields: n => {
      const p = n.props, row = p.layout === 'row';
      return [
        F('Arrange the blocks inside', inSeg(P(n.id, 'layout'), [['stack', '↓ Stacked'], ['row', '→ Side by side'], ['grid', '▦ Grid']], { def: 'stack' })),
        p.layout === 'grid' && F('Columns', inSeg(P(n.id, 'columns'), [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], { def: 3 })),
        F('Space between blocks', inSize(P(n.id, 'gap'))),
        F('Align', inSeg(P(n.id, 'align'), row ? [['start', 'Top'], ['center', 'Middle'], ['end', 'Bottom'], ['stretch', 'Stretch']] : [['stretch', 'Fill'], ['start', 'Left'], ['center', 'Center'], ['end', 'Right']], { def: row ? 'center' : 'stretch' })),
        row && F('Spread', inSeg(P(n.id, 'justify'), [['', 'Start'], ['center', 'Center'], ['end', 'End'], ['between', 'Spread out']])),
        row && inToggle(P(n.id, 'stack'), 'Stack them on phones', { def: true }),
        inToggle(P(n.id, 'boxed'), 'Keep content in the center (page width)')
      ];
    } },
    use: { name: 'Reusable block', icon: '🧩', fields: n => {
      const b = blockById(n.props.block);
      if (!b) return [el('div', { class: 'note note-bad' }, 'This reusable block was deleted. You can remove this copy.')];
      const count = usesOf(b.id);
      return [
        el('div', { class: 'note note-info' }, el('b', {}, '🧩 Shared block. '), 'It is used in ' + count + ' place' + (count === 1 ? '' : 's') + '. When you change it, every copy changes too — like a component in React.'),
        F('Block name', inText({ get: () => b.name, set: v => commit(() => { const x = blockById(b.id); if (x) x.name = v || 'Reusable block'; }, 'blkname' + b.id) })),
        el('div', { class: 'btn-row' },
          el('button', { class: 'btn btn-primary btn-sm', onclick: () => editBlock(b.id) }, '✏️ Edit this block'),
          el('button', { class: 'btn btn-sm', title: 'Turn this copy into normal blocks you can change on their own', onclick: () => unlinkUse(n.id) }, '⛓ Unlink this copy')),
        el('div', { class: 'f-h' }, 'Tip: double-click it on the page to edit it.')
      ];
    } },
    heading: { name: 'Heading', icon: 'H', fields: n => [
      F('Text', inText(P(n.id, 'text'), { data: n.id, multi: true, rows: 2 }), 'Tip: double-click the heading on the page to type directly.'),
      F('Size', inSeg(P(n.id, 'level'), [[1, 'Huge'], [2, 'Large'], [3, 'Medium'], [4, 'Small']], { def: 2 }))
    ] },
    text: { name: 'Text', icon: '¶', fields: n => [
      F('Text', inText(P(n.id, 'text'), { data: n.id, multi: true, rows: 5 }), 'Press Enter for a new line. ⚡ inserts live data.'),
      inToggle(P(n.id, 'muted'), 'Softer (gray) color')
    ] },
    button: { name: 'Button', icon: '⬭', actions: 'When clicked', fields: n => [
      F('Text', inText(P(n.id, 'text'), { data: n.id })),
      F('Style', inSelect(P(n.id, 'variant'), [['primary', 'Main color'], ['secondary', 'Soft color'], ['outline', 'Outline'], ['white', 'White'], ['ghost', 'Plain'], ['danger', 'Red (danger)'], ['link', 'Text link']], { def: 'primary' })),
      F('Size', inSeg(P(n.id, 'size'), [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']], { def: 'm' })),
      inToggle(P(n.id, 'full'), 'Full width'),
      insideForm(n.id) && F('Text while sending', inText(P(n.id, 'busyText'), { ph: 'Please wait…' }), 'Inside a form, a button with no steps sends the form.')
    ] },
    image: { name: 'Image', icon: '🖼', actions: 'When clicked', fields: n => [
      F('Image link', inText(P(n.id, 'src'), { data: n.id, ph: 'https://…/photo.jpg' }), 'Paste a link to a picture, or ⚡ pick an image field from your data.'),
      F('Upload from computer', el('input', { type: 'file', accept: 'image/*', class: 'f-in', onchange: e => uploadImage(e.target, n.id) }), 'Small images only (under 300 KB) — they are stored inside the website file.'),
      F('Description (for blind visitors & Google)', inText(P(n.id, 'alt'), { data: n.id })),
      F('Height (px)', inNum(P(n.id, 'height'), { ph: 'auto' })),
      F('Fit', inSeg(P(n.id, 'fit'), [['cover', 'Fill & crop'], ['contain', 'Show whole picture']], { def: 'cover' }))
    ] },
    badge: { name: 'Badge', icon: '🏷', fields: n => [
      F('Text', inText(P(n.id, 'text'), { data: n.id })),
      F('Color', inSeg(P(n.id, 'color'), [['primary', 'Main'], ['green', 'Green'], ['orange', 'Orange'], ['red', 'Red'], ['blue', 'Blue'], ['gray', 'Gray']], { def: 'primary' }))
    ] },
    alert: { name: 'Message box', icon: '💡', fields: n => [
      F('Text', inText(P(n.id, 'text'), { data: n.id, multi: true })),
      F('Kind', inSeg(P(n.id, 'kind'), [['info', 'Info'], ['success', 'Success'], ['warning', 'Warning'], ['error', 'Error']], { def: 'info' }))
    ] },
    divider: { name: 'Divider', icon: '—', fields: () => [el('p', { class: 'muted' }, 'A thin line between blocks.')] },
    spacer: { name: 'Spacer', icon: '↕', fields: n => [F('Height (px)', inNum(P(n.id, 'height')))] },
    video: { name: 'Video', icon: '▶', fields: n => [F('Video link', inText(P(n.id, 'url'), { data: n.id, ph: 'https://www.youtube.com/watch?v=…' }), 'YouTube links or direct .mp4 links.')] },
    html: { name: 'Custom HTML', icon: '</>', fields: n => [F('HTML code', inText(P(n.id, 'html'), { multi: true, rows: 8, mono: true, data: n.id }), 'For embeds like Google Maps or forms from other services. Scripts do not run here.')] },
    navbar: { name: 'Menu bar', icon: '🧭', fields: n => [
      F('Site name', inText(P(n.id, 'brand'), { data: n.id })),
      F('Logo image link (optional)', inText(P(n.id, 'logo'), { ph: 'https://…/logo.png' })),
      inToggle(P(n.id, 'sticky'), 'Stay at the top when scrolling'),
      inToggle(P(n.id, 'showAuth'), 'Show Log in / Sign up / Log out automatically', { def: true }),
      el('div', { class: 'note note-info' }, 'Links come from your pages automatically. Choose which pages appear in 📄 Pages › “Show in menu”. Pages only for logged-in visitors appear after they log in.')
    ] },
    list: { name: 'Card list', icon: '🃏', actions: 'When an item is clicked', fields: () => [] },
    table: { name: 'Table', icon: '▤', actions: 'When a row is clicked', fields: () => [] },
    form: { name: 'Form', icon: '🧾', actions: 'When submitted', fields: n => [
      F('Message after success', inText(P(n.id, 'successText'), { data: n.id, ph: 'Thank you! Your form was sent.' }), 'Use ⚡ to include what they typed, e.g. Thanks {{form.name}}!'),
      inToggle(P(n.id, 'reset'), 'Clear the fields after success', { def: true }),
      el('div', { class: 'note note-info' }, '✅ Validation is automatic: required fields, email format, minimum length, matching passwords… Set the rules on each field.')
    ] },
    input: { name: 'Form field', icon: '⌨', actions: 'When changed', fields: n => {
      const p = n.props, kind = p.kind || 'text';
      const others = formFieldNames(n.id).filter(x => x !== (p.name || ''));
      return [
        F('Label', inText(P(n.id, 'label'), { data: n.id })),
        F('Field type', inSelect(P(n.id, 'kind'), KIND_OPTS, { def: 'text' })),
        F('Name (sent to the API)', inText(P(n.id, 'name'), { mono: true, ph: 'e.g. email' }), 'The key your server receives, like "email" or "username".'),
        kind !== 'checkbox' && F('Placeholder', inText(P(n.id, 'placeholder'))),
        kind === 'select' && F('Options (one per line)', inText(P(n.id, 'options'), { multi: true, rows: 4 }), 'Use value|Label to send a different value. Or load them from data below.'),
        kind === 'select' && F('…or options from a data source', inSelect(P(n.id, 'optionsSource'), [['', '— none —']].concat(S.project.apis.map(a => [a.id, a.name])))),
        kind === 'select' && p.optionsSource && el('div', { class: 'f-two' }, F('Label field', inText(P(n.id, 'labelField'), { ph: 'name' })), F('Value field', inText(P(n.id, 'valueField'), { ph: 'id' }))),
        F('Help text', inText(P(n.id, 'help'))),
        F('Starting value', inText(P(n.id, 'value'), { data: n.id })),
        F('Remember what is typed in memory', inSelect(P(n.id, 'saveTo'), [['', '— no —']].concat(S.project.variables.map(v => [v.name, '🧠 ' + v.name]))), 'Use this for search boxes: a list can filter itself with the same memory.'),
        el('div', { class: 'p-group' }, 'Validation rules'),
        inToggle(P(n.id, 'required'), 'Required (cannot be empty)'),
        ['text', 'password', 'textarea', 'tel', 'email', 'url'].includes(kind) && el('div', { class: 'f-two' }, F('Min. characters', inNum(P(n.id, 'minLength'))), F('Max. characters', inNum(P(n.id, 'maxLength')))),
        kind === 'number' && el('div', { class: 'f-two' }, F('Smallest number', inNum(P(n.id, 'min'))), F('Largest number', inNum(P(n.id, 'max')))),
        kind === 'password' && inToggle(P(n.id, 'strong'), 'Require a strong password (A-z + number, 8+)'),
        others.length > 0 && F('Must match another field', inSelect(P(n.id, 'match'), [['', '— no —']].concat(others.map(x => [x, x]))), 'For “Confirm password”. Matching fields are not sent to the server.'),
        F('Custom rule (advanced)', inText(P(n.id, 'pattern'), { mono: true, ph: 'regular expression, e.g. ^[A-Z]{5}[0-9]{4}[A-Z]$' })),
        p.pattern && F('Message when the rule fails', inText(P(n.id, 'patternMsg'))),
        inToggle(P(n.id, 'exclude'), 'Do not send this field to the server')
      ];
    } }
  };
  function typeInfo(n) {
    const t = TYPES[n.type] || { name: n.type, icon: '?', fields: () => [] };
    if (n.type === 'use') { const b = blockById((n.props || {}).block); return Object.assign({}, t, { name: b ? b.name : 'Deleted block', icon: '🧩' }); }
    if (n.type !== 'box') return t;
    const p = n.props || {}, st = n.style || {};
    const name = p.boxed ? 'Section' : p.layout === 'row' ? 'Side by side' : p.layout === 'grid' ? 'Grid' : st.shadow || st.border ? 'Card' : 'Box';
    const icon = p.boxed ? '▭' : p.layout === 'row' ? '◫' : p.layout === 'grid' ? '▦' : st.shadow || st.border ? '🗂' : '▢';
    return Object.assign({}, t, { name, icon });
  }
  /* blocks dropped straight onto the page get a section around them, so they are not glued to the edges */
  function wrapForRoot(node, zone) {
    if (zone !== 'page' || activeBlock()) return node;
    if (node.type === 'use') { const b = blockById(node.props.block), r = b && b.children.length === 1 ? b.children[0] : null; if (!r || r.type === 'navbar' || (r.type === 'box' && r.props && r.props.boxed)) return node; }
    if (node.type === 'navbar' || (node.type === 'box' && node.props && node.props.boxed)) return node;
    return K.section([node], { padding: 40 });
  }
  function nodeLabel(n) {
    const p = n.props || {};
    const t = p.text || p.label || p.brand || (n.type === 'list' || n.type === 'table' ? (apiById(p.source) || {}).name : '') || '';
    return typeInfo(n).name + (t ? ' · ' + short(t, 26) : '');
  }
  function insideForm(id) { return ancestors(id).some(a => a.type === 'form'); }
  function formFieldNames(id) {
    const form = ancestors(id).reverse().find(a => a.type === 'form');
    if (!form) return [];
    const out = [];
    walk(form.children, c => { if (c.type === 'input' && c.props.name) out.push(c.props.name); });
    return out;
  }

  /* ================= samples & field discovery ================= */
  function apiSample(a) { if (!a) return undefined; if (a.kind === 'static') { const d = NC.parseStatic(a.staticData); return d && d.__invalid ? undefined : d; } return a.sample; }
  function listNodeFor(id, includeSelf) {
    const f = find(id);
    if (!f) return null;
    if (includeSelf && (f.node.type === 'list' || f.node.type === 'table')) return f.node;
    return ancestors(id).reverse().find(a => a.type === 'list' || a.type === 'table') || null;
  }
  function firstItem(listNode) {
    if (!listNode) return null;
    const a = apiById(listNode.props.source);
    const items = NC.toList(apiSample(a), listNode.props.path);
    return items.find(isObj) || items[0] || null;
  }
  function flatten(obj, prefix, depth, out) {
    out = out || [];
    if (depth == null) depth = 2;
    if (!isObj(obj) || out.length > 90) return out;
    for (const k of Object.keys(obj)) {
      const v = obj[k], path = prefix + '.' + k;
      if (Array.isArray(v)) {
        out.push({ token: path + ' | count', label: k + ' (how many)', sample: v.length });
        if (v.length && !isObj(v[0])) out.push({ token: path + ' | join', label: k + ' (all, joined)', sample: v.slice(0, 3).join(', ') });
        if (isObj(v[0]) && depth > 0) flatten(v[0], path + '.0', depth - 1, out);
        else if (v.length && typeof v[0] === 'string' && /^https?:/.test(v[0])) out.push({ token: path + '.0', label: k + ' (first)', sample: v[0] });
      } else if (isObj(v)) { if (depth > 0) flatten(v, path, depth - 1, out); }
      else out.push({ token: path, label: path.split('.').slice(1).join('.'), sample: v });
    }
    return out;
  }
  function sampleUser() {
    const au = S.project.auth;
    if (au.sampleUser) return NC.niceUser(au.sampleUser);
    const u = { id: 1, name: 'Demo User', email: 'demo@example.com' };
    if (au.mode !== 'api') {
      walk(rootsAll().flatMap(r => r.list), n => { if (n.type === 'form' && (n.actions || []).some(s => s.type === 'signup')) walk(n.children, c => { if (c.type === 'input' && c.props.name && !c.props.match && !/password/i.test(c.props.name) && !(c.props.name in u)) u[c.props.name] = c.props.kind === 'checkbox' ? true : '…'; }); });
      u.joined = new Date().toISOString();
    }
    return u;
  }
  function pickerGroups(nodeId, pick) {
    const groups = [];
    const ln = listNodeFor(nodeId, pick === 'item');
    if (ln) {
      const it = firstItem(ln);
      const a = apiById(ln.props.source);
      groups.push({ title: 'This item' + (a ? ' — from “' + a.name + '”' : ''), items: isObj(it) ? flatten(it, 'item', 2) : it != null ? [{ token: 'item', label: 'item', sample: it }] : [], empty: a ? 'No sample yet — open the data source and press ▶ Test.' : 'Connect the list to a data source first.' });
    }
    if (pick === 'item') return groups;
    const form = nodeId && ancestors(nodeId).concat(find(nodeId) ? [find(nodeId).node] : []).reverse().find(a => a.type === 'form');
    if (form) { const names = []; walk(form.children, c => { if (c.type === 'input' && c.props.name) names.push(c.props.name); }); if (names.length) groups.push({ title: 'What the visitor typed in this form', items: names.map(x => ({ token: 'form.' + x, label: x, sample: '' })) }); }
    if (S.project.auth.enabled) groups.push({ title: 'Logged-in person', items: flatten(sampleUser(), 'user', 1) });
    const pg = currentPage();
    const params = ((pg.path || '').match(/:\w+/g) || []).map(x => x.slice(1));
    if (params.length) groups.push({ title: 'From the page address (' + pg.path + ')', items: params.map(x => ({ token: 'params.' + x, label: x, sample: 'e.g. 1' })) });
    if (S.project.variables.length) groups.push({ title: 'Memory (variables)', items: S.project.variables.filter(v => v.name).map(v => ({ token: 'state.' + v.name, label: v.name, sample: v.initial })).concat([{ token: 'state.selected.id', label: 'selected item (last clicked in a list) › id', sample: '' }]) });
    for (const a of S.project.apis) {
      const s = apiSample(a);
      let items;
      if (Array.isArray(s)) items = [{ token: 'api.' + a.key + ' | count', label: 'number of items', sample: s.length }];
      else if (isObj(s)) items = flatten(s, 'api.' + a.key, 2);
      else items = [];
      groups.push({ title: 'Data source — ' + a.name, items, empty: 'No sample yet — open it in 🔌 Data and press ▶ Test.' });
    }
    groups.push({ title: 'Other', items: [{ token: 'app.name', label: 'website name', sample: S.project.name }, { token: 'now | date', label: 'today’s date', sample: new Date().toLocaleDateString() }] });
    return groups;
  }

  /* ================= field picker ================= */
  function closePicker() { document.querySelectorAll('.picker').forEach(p => p.remove()); document.removeEventListener('mousedown', pickerOutside, true); }
  function pickerOutside(e) { if (!e.target.closest('.picker') && !e.target.closest('.f-data')) closePicker(); }
  function openPicker(btn, input, nodeId, pick) {
    closePicker();
    const groups = pickerGroups(nodeId, pick);
    const fmt = el('select', { class: 'f-in' }, [['', 'Show as it is'], ['money', 'As money (₹ / $)'], ['date', 'As a date'], ['number', 'With thousands separators'], ['upper', 'UPPERCASE'], ['capitalize', 'Capitalized'], ['truncate:80', 'Shortened (80 letters)'], ['count', 'Count items'], ['default:\'—\'', 'Dash when empty']].map(([v, l]) => el('option', { value: v }, l)));
    const q = el('input', { class: 'f-in', placeholder: 'Search fields…' });
    const body = el('div', { class: 'picker-b' });
    const draw = () => {
      body.replaceChildren();
      const s = q.value.toLowerCase();
      let any = false;
      for (const g of groups) {
        const items = g.items.filter(it => !s || (it.label + ' ' + it.token).toLowerCase().includes(s));
        if (!items.length && !(g.empty && !g.items.length && !s)) continue;
        body.append(el('div', { class: 'picker-g' }, g.title));
        if (!items.length) body.append(el('div', { class: 'picker-empty' }, g.empty));
        items.forEach(it => {
          any = true;
          body.append(el('div', { class: 'picker-i', title: '{{' + it.token + '}}', onclick: () => insertToken(input, it.token, fmt.value) }, el('b', {}, it.label), el('span', {}, short(it.sample, 40))));
        });
      }
      if (!any && !body.children.length) body.append(el('div', { class: 'picker-empty' }, 'No fields found. Add a data source in 🔌 Data, test it, and its fields appear here.'));
    };
    q.addEventListener('input', draw);
    const box = el('div', { class: 'picker' }, el('div', { class: 'picker-h' }, el('b', {}, '⚡ Insert live data'), q, fmt), body);
    draw();
    document.body.append(box);
    const r = btn.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - 330, window.innerWidth - 340));
    const top = r.bottom + 6 + 440 > window.innerHeight ? Math.max(8, r.top - 446) : r.bottom + 6;
    Object.assign(box.style, { left: left + 'px', top: top + 'px' });
    q.focus();
    setTimeout(() => document.addEventListener('mousedown', pickerOutside, true), 0);
  }
  function insertToken(input, token, fmt) {
    let t = token;
    if (fmt) t = token.includes('|') ? token : token + ' | ' + fmt;
    const txt = '{{' + t + '}}';
    input.focus();
    const s = input.selectionStart == null ? input.value.length : input.selectionStart;
    const e = input.selectionEnd == null ? input.value.length : input.selectionEnd;
    input.setRangeText(txt, s, e, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    closePicker();
  }

  /* ================= rendering ================= */
  function renderAll(keepScroll) {
    updateTop();
    renderLeft();
    renderCanvas();
    renderRight(keepScroll);
    renderCanvasBar();
  }
  function updateTop() {
    if (!S.project) return;
    const pn = $('#projName');
    if (document.activeElement !== pn) pn.value = S.project.name;
    const ps = $('#pageSwitch');
    ps.replaceChildren(...S.project.pages.map(p => el('option', { value: p.id }, '📄 ' + p.name + '  ' + p.path)));
    ps.value = S.pageId;
    ps.disabled = S.mode === 'preview';
    $('#undoBtn').disabled = !S.past.length || S.mode === 'preview';
    $('#redoBtn').disabled = !S.future.length || S.mode === 'preview';
    $('#previewBtn').textContent = S.mode === 'preview' ? '✎ Back to editing' : '▶ Preview';
    $('#previewBtn').className = 'btn ' + (S.mode === 'preview' ? 'btn-go' : '');
    document.querySelectorAll('#devices button').forEach(b => b.classList.toggle('on', b.dataset.dev === S.device));
    document.querySelectorAll('#rail button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  }
  function sampleParams() {
    const pg = currentPage();
    const out = {};
    ((pg.path || '').match(/:\w+/g) || []).forEach(x => { out[x.slice(1)] = '1'; });
    for (const a of S.project.apis) Object.entries(a.testValues || {}).forEach(([k, v]) => { if (k.startsWith('params.')) out[k.slice(7)] = v; });
    return out;
  }
  function renderCanvas() {
    if (!S.project || S.mode !== 'edit') return;
    const opts = { mode: 'edit', pageId: S.pageId, blockId: S.blockId || null, editLoggedIn: S.viewAs === 'user', sampleParams: sampleParams(), onRender: () => requestAnimationFrame(() => { fitFrame(); drawOverlay(); }) };
    if (!editApp) editApp = NC.mount($('#canvasRoot'), S.project, opts);
    else editApp.update(S.project, opts);
  }
  function renderCanvasBar() {
    const bar = $('#canvasBar');
    bar.replaceChildren();
    if (S.mode === 'preview') {
      const addr = el('input', { value: liveApp ? liveApp.currentPath() : '/', spellcheck: 'false' });
      addr.addEventListener('keydown', e => { if (e.key === 'Enter' && liveApp) { liveApp.navigate(addr.value.startsWith('/') ? addr.value : '/' + addr.value); setTimeout(() => { if (liveApp) addr.value = liveApp.currentPath(); }, 0); } });
      bar.append(
        el('span', { class: 's-live' }, 'LIVE PREVIEW'),
        el('button', { class: 'btn btn-sm', title: 'Back', onclick: () => liveApp && liveApp.back() }, '←'),
        el('div', { class: 's-addr' }, el('span', { class: 'muted' }, 'mysite.com'), addr),
        el('button', { class: 'btn btn-sm', title: 'Start again (reloads all data)', onclick: () => { setMode('edit'); setMode('preview'); } }, '⟳ Restart'),
        el('span', { class: 'muted', style: { fontSize: '12px' } }, 'Everything works here: links, data, forms and login.')
      );
      return;
    }
    const ab = activeBlock();
    if (ab) {
      const n = usesOf(ab.id);
      bar.append(el('div', { class: 'where' }, '🧩 Editing reusable block: ' + ab.name, el('span', { class: 'chip chip-acc' }, 'used in ' + n + ' place' + (n === 1 ? '' : 's'))),
        el('span', { class: 's-spacer' }), el('span', { class: 'muted', style: { fontSize: '12px' } }, 'Changes apply everywhere it is used.'),
        el('button', { class: 'btn btn-sm btn-go', onclick: doneBlock }, '✓ Done'));
      requestAnimationFrame(fitFrame);
      return;
    }
    const pg = currentPage();
    bar.append(el('div', { class: 'where' }, '📄 ' + pg.name, el('small', {}, pg.path), pg.access === 'loggedIn' ? el('span', { class: 'chip chip-warn' }, '🔒 logged-in only') : null, pg.access === 'role' ? el('span', { class: 'chip chip-warn' }, '👑 ' + (pg.roles || 'admin') + ' only') : null, pg.access === 'loggedOut' ? el('span', { class: 'chip' }, '🚪 logged-out only') : null));
    bar.append(el('span', { class: 's-spacer' }));
    if (S.project.auth.enabled) {
      bar.append(el('span', { class: 'muted', style: { fontSize: '12px' } }, 'See the page as:'), inSeg({ get: () => S.viewAs, set: v => { S.viewAs = v; renderCanvas(); renderCanvasBar(); } }, [['user', '👤 Logged in'], ['guest', '👋 Visitor']]));
    }
    bar.append(el('span', { class: 's-zoom', id: 'zoomLabel' }));
    bar.append(el('button', { class: 'btn btn-sm btn-ghost', onclick: () => { S.sel = null; renderRight(); drawOverlay(); } }, '⚙ Page settings'));
    requestAnimationFrame(fitFrame);
  }

  /* ================= overlay (selection, hover, drop) ================= */
  const nodeEl = id => id ? $('#canvasRoot').querySelector('[data-nid="' + id + '"]') : null;
  /* the page is drawn at real device width, then scaled to fit the screen */
  const DEVICE_W = { desktop: 1180, tablet: 820, mobile: 390 };
  function fitFrame() {
    const sc = $('#canvasScroll'), frame = $('#frame'), inner = $('#frameInner'), root = $('#canvasRoot');
    if (!sc || !frame) return;
    const avail = Math.max(320, sc.clientWidth - 44);
    const w = S.device === 'desktop' ? Math.max(DEVICE_W.desktop, avail) : DEVICE_W[S.device];
    const z = Math.min(1, avail / w);
    S.zoom = z;
    inner.style.width = w + 'px';
    inner.style.transform = z < 1 ? 'scale(' + z + ')' : '';
    root.style.setProperty('--minh', Math.round((sc.clientHeight - 24) / z) + 'px');
    frame.style.width = Math.round(w * z) + 'px';
    frame.style.height = Math.ceil(root.offsetHeight * z) + 'px';
    const zl = $('#zoomLabel');
    if (zl) zl.textContent = z < 0.999 ? 'Shown at ' + Math.round(z * 100) + '% to fit (' + w + 'px wide)' : '';
  }
  function rel(elm) {
    const f = $('#frame').getBoundingClientRect(), r = elm.getBoundingClientRect();
    return { x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height };
  }
  function drawOverlay() {
    const ov = $('#overlay');
    for (const c of Array.from(ov.children)) { if (S.drag && c === S.dragSrc) c.style.visibility = 'hidden'; else c.remove(); }
    if (S.mode !== 'edit' || !S.project) return;
    if (S.hover && S.hover !== S.sel && !S.drag) {
      const e = nodeEl(S.hover), f = find(S.hover);
      if (e && f) { const r = rel(e); ov.append(el('div', { class: 'o-box o-hover', style: { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' } }, r.y > 22 ? el('div', { class: 'o-tag' }, typeInfo(f.node).name) : null)); }
    }
    if (S.sel && !S.drag) {
      const e = nodeEl(S.sel), f = find(S.sel);
      if (e && f) {
        const r = rel(e);
        const top = r.y > 28;
        ov.append(el('div', { class: 'o-box o-sel', style: { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' } },
          el('div', { class: 'o-tag', style: { top: top ? '-22px' : '0', borderRadius: top ? '5px 5px 0 0' : '0 0 5px 0' } }, typeInfo(f.node).icon + ' ' + typeInfo(f.node).name, f.node.show && f.node.show.when && f.node.show.when !== 'always' ? '  👁' : '', (f.node.actions || []).length ? '  ⚡' : '')));
        const tools = el('div', { class: 'o-tools' },
          f.parent ? el('button', { title: 'Select the block around this one', onclick: () => select(f.parent.id) }, '⬑') : null,
          el('span', { class: 'grab', role: 'button', title: 'Drag to move', draggable: 'true', ondragstart: e2 => startDrag(e2, { kind: 'move', id: f.node.id }) }, '✥'),
          el('button', { title: 'Move up', onclick: () => moveBy(f.node.id, -1) }, '↑'),
          el('button', { title: 'Move down', onclick: () => moveBy(f.node.id, 1) }, '↓'),
          el('button', { title: 'Duplicate (Ctrl+D)', onclick: () => duplicate(f.node.id) }, '⧉'),
          el('button', { title: 'Delete (Del)', onclick: () => removeNode(f.node.id) }, '🗑'));
        const tw = 172, narrow = r.w < 300;
        Object.assign(tools.style, { left: Math.max(0, r.x + r.w - tw) + 'px', top: (narrow ? r.y + r.h + 4 : top ? r.y - 28 : r.y + 2) + 'px' });
        ov.append(tools);
      }
    }
    const d = S.dropHint;
    if (d && S.drag) {
      if (d.box) ov.append(el('div', { class: 'o-drop-box', style: { left: d.box.x + 'px', top: d.box.y + 'px', width: d.box.w + 'px', height: d.box.h + 'px' } }));
      if (d.line) ov.append(el('div', { class: 'o-drop-line', style: { left: d.line.x + 'px', top: d.line.y + 'px', width: d.line.w + 'px', height: d.line.h + 'px' } }));
      if (d.label && d.box) ov.append(el('div', { class: 'o-drop-label', style: { left: d.box.x + 'px', top: Math.max(0, d.box.y - 20) + 'px' } }, d.label));
    }
  }

  /* ================= selecting & editing blocks ================= */
  function select(id, opts) {
    S.sel = id;
    closePicker();
    renderRight();
    drawOverlay();
    if (S.tab === 'layers') renderLeft();
    if (opts && opts.scroll) { const e = nodeEl(id); if (e) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  function insertNode(node, target) {
    let list, idx;
    const f = S.sel && find(S.sel);
    if (target && target.zone) { list = zoneList(target.zone); idx = list.length; }
    else if (f && isContainer(f.node) && f.node.type !== 'list') { list = f.node.children; idx = list.length; }
    else if (f) { list = f.list; idx = f.index + 1; }
    else { list = zoneList('page'); idx = list.length; }
    const inRoot = list === zoneList('page');
    list.splice(idx, 0, inRoot ? wrapForRoot(node, 'page') : node);
    S.sel = node.id;
  }
  function addPreset(preset) {
    if (S.mode !== 'edit') return;
    const node = preset.make();
    commit(() => insertNode(node, preset.zone && !(S.sel && find(S.sel) && find(S.sel).zone === preset.zone) ? { zone: preset.zone } : null));
    setTimeout(() => { const e = nodeEl(node.id); if (e) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 60);
    if (preset.key === 'search' && !S.project.variables.some(v => v.name === 'search')) commit(p => p.variables.push({ name: 'search', initial: '' }));
    if (['login', 'signup'].includes(preset.key) && !S.project.auth.enabled) toast('Tip: turn on login in the 🔐 Login tab so this form can log people in.');
  }
  function removeNode(id) {
    const f = find(id);
    if (!f) return;
    const nextSel = f.list[f.index + 1] || f.list[f.index - 1] || f.parent;
    commit(() => { const g = find(id); if (g) g.list.splice(g.index, 1); S.sel = nextSel ? nextSel.id : null; });
  }
  function duplicate(id) {
    const f = find(id);
    if (!f) return;
    const copy = reId(deep(f.node));
    commit(() => { const g = find(id); g.list.splice(g.index + 1, 0, copy); S.sel = copy.id; });
  }
  /* ---------- reusable blocks (shared, like React components) ---------- */
  function makeReusable(id) {
    const f = find(id);
    if (!f || f.node.type === 'use') return;
    if (f.zone === 'block' && f.list === (blockById(f.block.id) || {}).children && f.list.length === 1) { toast('This is already the whole reusable block.'); return; }
    const name = prompt('Name this reusable block (you will find it in ＋ Add):', typeInfo(f.node).name);
    if (name === null) return;
    const b = { id: rid('blk_'), name: name.trim() || typeInfo(f.node).name, children: [] };
    const inst = { id: rid(), type: 'use', props: { block: b.id } };
    commit(p => { const g = find(id); if (!g) return; b.children.push(g.node); g.list.splice(g.index, 1, inst); p.blocks.push(b); S.sel = inst.id; });
    renderLeft();
    toast('🧩 “' + b.name + '” is now reusable. Add it anywhere from ＋ Add — edit one, all copies change.', 'ok');
  }
  function useNode(blockId) { return { id: rid(), type: 'use', props: { block: blockId } }; }
  function canPlaceUse(blockId) {
    const ab = activeBlock();
    if (ab && (ab.id === blockId || blockUses(blockId, ab.id))) { toast('A reusable block cannot be placed inside itself.', 'bad'); return false; }
    return true;
  }
  function editBlock(id) {
    if (!blockById(id)) return;
    if (S.mode === 'preview') setMode('edit');
    S.blockId = id; S.sel = null;
    renderAll();
    $('#canvasScroll').scrollTop = 0;
  }
  function doneBlock() { S.blockId = null; S.sel = null; renderAll(); }
  function unlinkUse(id) {
    const f = find(id);
    const b = f && blockById(f.node.props.block);
    if (!b) return;
    const copies = b.children.map(c => reId(deep(c)));
    commit(() => { const g = find(id); if (!g) return; g.list.splice(g.index, 1, ...copies); S.sel = copies[0] ? copies[0].id : null; });
    toast('Unlinked — this copy is now normal blocks.');
  }
  function deleteBlock(id) {
    const b = blockById(id);
    if (!b) return;
    const n = usesOf(id);
    if (!confirm('Delete the reusable block “' + b.name + '”?' + (n ? ' The ' + n + ' place' + (n === 1 ? '' : 's') + ' using it will keep a normal copy.' : '') + ' (Ctrl+Z can undo.)')) return;
    commit(p => {
      rootsAll().forEach(r => { const fix = list => { for (let i = 0; i < list.length; i++) { const x = list[i]; if (x.type === 'use' && x.props.block === id) { const cs = b.children.map(c => reId(deep(c))); list.splice(i, 1, ...cs); i += cs.length - 1; } else if (x.children) fix(x.children); } }; if (r.block !== b) fix(r.list); });
      p.blocks = p.blocks.filter(x => x.id !== id);
      if (S.blockId === id) S.blockId = null;
      S.sel = null;
    });
    renderAll();
  }

  function moveBy(id, dir) {
    commit(() => {
      const f = find(id);
      if (!f) return;
      const j = f.index + dir;
      if (j < 0 || j >= f.list.length) return;
      const [n] = f.list.splice(f.index, 1);
      f.list.splice(j, 0, n);
    });
  }
  function pasteNode() {
    if (!S.clip) return;
    const copy = reId(deep(S.clip));
    commit(() => insertNode(copy));
    toast('Pasted');
  }
  function uploadImage(input, id) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size > 300 * 1024) { toast('That image is too big (max 300 KB). Use an image link instead — e.g. upload it to imgur.com or your server.', 'bad'); return; }
    const r = new FileReader();
    r.onload = () => P(id, 'src').set(r.result);
    r.readAsDataURL(file);
  }

  /* ---------- inline text editing (double-click) ---------- */
  function inlineEdit(target, f) {
    const n = f.node;
    if (NC.hasTokens(n.props.text || '')) { toast('This text shows live data — change it on the right.'); return; }
    S.inline = true;
    target.setAttribute('contenteditable', 'plaintext-only');
    if (target.contentEditable !== 'plaintext-only') target.setAttribute('contenteditable', 'true');
    target.focus();
    const range = document.createRange(); range.selectNodeContents(target);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    $('#overlay').replaceChildren();
    let cancelled = false;
    const finish = () => {
      target.removeEventListener('keydown', onKey);
      S.inline = false;
      target.removeAttribute('contenteditable');
      const txt = target.innerText.replace(/\n+$/, '');
      if (!cancelled && txt !== (n.props.text || '')) commit(() => { const g = find(n.id); if (g) g.node.props.text = txt; });
      else renderCanvas();
    };
    const onKey = e => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey && n.type !== 'text') { e.preventDefault(); target.blur(); }
      if (e.key === 'Escape') { cancelled = true; target.blur(); }
    };
    target.addEventListener('keydown', onKey);
    target.addEventListener('blur', finish, { once: true });
  }

  /* ================= drag & drop ================= */
  function startDrag(e, payload) {
    S.drag = payload;
    S.dragSrc = e.currentTarget && e.currentTarget.closest ? e.currentTarget.closest('.o-tools') : null;
    try { e.dataTransfer.setData('text/plain', 'nocode'); e.dataTransfer.effectAllowed = payload.kind === 'move' ? 'move' : 'copy'; } catch (x) { /* ignore */ }
    document.body.classList.add('dragging');
    setTimeout(drawOverlay, 0);
  }
  function endDrag() {
    S.drag = null; S.dropHint = null; S.dropKey = null;
    if (S.dragSrc) { S.dragSrc.remove(); S.dragSrc = null; }
    document.body.classList.remove('dragging');
    document.querySelectorAll('.drop-before,.drop-after,.drop-inside').forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-inside'));
    drawOverlay();
  }
  const targetUp = elm => elm && elm.parentElement ? elm.parentElement.closest('[data-nid],[data-zone]') : null;
  function axisOf(elm) {
    if (!elm || elm.hasAttribute('data-zone')) return 'y';
    const f = find(elm.getAttribute('data-nid'));
    if (!f || f.node.type !== 'box') return 'y';
    return f.node.props.layout === 'row' ? 'x' : f.node.props.layout === 'grid' ? 'grid' : 'y';
  }
  function childEls(containerEl) {
    return Array.from(containerEl.querySelectorAll('[data-nid]')).filter(c => targetUp(c) === containerEl);
  }
  function containerRef(elm) { return elm.hasAttribute('data-zone') ? { zone: elm.getAttribute('data-zone') } : { id: elm.getAttribute('data-nid') }; }
  function listOfRef(ref) { if (ref.zone) return zoneList(ref.zone); const f = find(ref.id); return f && f.node.children; }
  function insideHint(cEl, x, y) {
    const kids = childEls(cEl);
    const ax = axisOf(cEl);
    let i = kids.length;
    for (let k = 0; k < kids.length; k++) {
      const r = kids[k].getBoundingClientRect();
      const before = ax === 'y' ? y < r.top + r.height / 2 : (y < r.top || (y < r.bottom && x < r.left + r.width / 2));
      if (before) { i = k; break; }
    }
    const ref = containerRef(cEl);
    const list = listOfRef(ref) || [];
    let index = list.length;
    if (i < kids.length) { const f = find(kids[i].getAttribute('data-nid')); index = f ? f.index : list.length; }
    const box = rel(cEl);
    let line;
    if (kids.length) {
      const k = kids[Math.min(i, kids.length - 1)];
      const r = rel(k);
      const after = i >= kids.length;
      if (ax === 'y') line = { x: r.x, y: (after ? r.y + r.h : r.y) - 2, w: r.w, h: 4 };
      else line = { x: (after ? r.x + r.w : r.x) - 2, y: r.y, w: 4, h: r.h };
    }
    const name = ref.zone ? (ref.zone === 'page' ? 'page' : ref.zone) : typeInfo(find(ref.id).node).name;
    return { ref, index, box, line, label: 'Drop into ' + name };
  }
  function siblingHint(tEl, where) {
    const f = find(tEl.getAttribute('data-nid'));
    const up = targetUp(tEl);
    const ref = f.parent ? { id: f.parent.id } : { zone: f.zone };
    const ax = axisOf(up);
    const r = rel(tEl);
    const after = where === 'after';
    const line = ax === 'y' ? { x: r.x, y: (after ? r.y + r.h : r.y) - 2, w: r.w, h: 4 } : { x: (after ? r.x + r.w : r.x) - 2, y: r.y, w: 4, h: r.h };
    return { ref, index: f.index + (after ? 1 : 0), box: up ? rel(up) : null, line, label: (after ? 'After ' : 'Before ') + typeInfo(f.node).name.toLowerCase() };
  }
  function computeDrop(x, y) {
    const root = $('#canvasRoot');
    const hit = document.elementFromPoint(x, y);
    if (!hit || !root.contains(hit)) return null;
    let t = hit.closest('[data-nid],[data-zone]');
    if (S.drag.kind === 'api') {
      const ln = hit.closest('[data-nid]');
      const lf = ln && find(ln.getAttribute('data-nid'));
      const lnode = lf && (lf.node.type === 'list' || lf.node.type === 'table') ? lf.node : (lf ? listNodeFor(lf.node.id) : null);
      if (lnode) { const le = nodeEl(lnode.id); return { bind: lnode.id, box: le ? rel(le) : null, label: 'Connect this ' + typeInfo(lnode).name.toLowerCase() + ' to the data' }; }
    }
    for (let guard = 0; t && guard < 40; guard++) {
      const zone = t.hasAttribute('data-zone');
      const id = t.getAttribute('data-nid');
      const f = zone ? null : find(id);
      if (!zone && !f) { t = targetUp(t); continue; }
      if (zone) { if (t.classList.contains('nb-zone-off')) return null; return insideHint(t, x, y); }
      if (S.drag.kind === 'move' && (id === S.drag.id || contains(S.drag.id, id))) { t = targetUp(t); continue; }
      const r = t.getBoundingClientRect();
      const pax = axisOf(targetUp(t));
      if (isContainer(f.node)) {
        const size = pax === 'x' ? r.width : r.height;
        const edge = Math.min(14, size / 4);
        const pos = pax === 'x' ? x - r.left : y - r.top;
        if (pos < edge) return siblingHint(t, 'before');
        if (size - pos < edge) return siblingHint(t, 'after');
        if (f.node.type === 'list') { const item = t.querySelector('.nb-item'); if (item && childEls(t).length === 0) { const h = insideHint(t, x, y); h.box = rel(item); return h; } }
        return insideHint(t, x, y);
      }
      const before = pax === 'y' ? y < r.top + r.height / 2 : x < r.left + r.width / 2;
      return siblingHint(t, before ? 'before' : 'after');
    }
    return null;
  }
  function doDrop(h) {
    const d = S.drag;
    if (!h || !d) return;
    if (h.bind) {
      const a = apiById(d.apiId);
      commit(() => { const f = find(h.bind); if (!f) return; f.node.props.source = d.apiId; const arr = NC.findArrays(apiSample(a)).find(x => x.objects); f.node.props.path = arr ? arr.path : ''; S.sel = h.bind; });
      toast('✅ Connected to “' + (a ? a.name : 'data') + '”', 'ok');
      return;
    }
    commit(() => {
      const list = listOfRef(h.ref);
      if (!list) return;
      let node, idx = h.index;
      if (d.kind === 'new') { if (d.block && !canPlaceUse(d.block)) return; node = d.make(); }
      else if (d.kind === 'api') node = makeApiBlock(d.apiId, 'cards');
      else {
        const f = find(d.id);
        if (!f) return;
        if (f.list === list && f.index < idx) idx--;
        f.list.splice(f.index, 1);
        node = f.node;
      }
      const put = d.kind !== 'move' && h.ref.zone === 'page' ? wrapForRoot(node, 'page') : node;
      list.splice(Math.max(0, Math.min(idx, list.length)), 0, put);
      S.sel = node.id;
    });
  }
  function bindCanvas() {
    const root = $('#canvasRoot');
    root.addEventListener('mousemove', e => {
      if (S.mode !== 'edit' || S.drag || S.inline) return;
      const t = e.target.closest('[data-nid]');
      const id = t ? t.getAttribute('data-nid') : null;
      if (id !== S.hover) { S.hover = id; drawOverlay(); }
    });
    root.addEventListener('mouseleave', () => { if (S.hover) { S.hover = null; drawOverlay(); } });
    root.addEventListener('mousedown', e => {
      if (S.mode !== 'edit' || S.inline) return;
      if (e.target.closest('input,select,textarea')) e.preventDefault();
    }, true);
    root.addEventListener('click', e => {
      if (S.mode !== 'edit') return;
      if (S.inline) return;
      e.preventDefault(); e.stopPropagation();
      const t = e.target.closest('[data-nid]');
      select(t ? t.getAttribute('data-nid') : null);
    }, true);
    root.addEventListener('dblclick', e => {
      if (S.mode !== 'edit' || S.inline) return;
      const t = e.target.closest('[data-nid]');
      const f = t && find(t.getAttribute('data-nid'));
      if (f && ['heading', 'text', 'button', 'badge', 'alert'].includes(f.node.type)) { e.preventDefault(); select(f.node.id); inlineEdit(t, f); }
      else if (f && f.node.type === 'use') { e.preventDefault(); editBlock(f.node.props.block); }
    });
    root.addEventListener('submit', e => { if (S.mode === 'edit') e.preventDefault(); }, true);
    const scroll = $('#canvasScroll');
    scroll.addEventListener('dragover', e => {
      if (!S.drag || S.mode !== 'edit') return;
      e.preventDefault();
      const h = computeDrop(e.clientX, e.clientY);
      e.dataTransfer.dropEffect = h ? (S.drag.kind === 'move' ? 'move' : 'copy') : 'none';
      const key = h ? JSON.stringify([h.ref, h.index, h.bind]) : '';
      if (key !== S.dropKey) { S.dropKey = key; S.dropHint = h; drawOverlay(); }
    });
    scroll.addEventListener('drop', e => {
      if (!S.drag) return;
      e.preventDefault();
      const h = computeDrop(e.clientX, e.clientY);
      doDrop(h);
      endDrag();
    });
    document.addEventListener('dragend', endDrag);
    window.addEventListener('resize', () => requestAnimationFrame(() => { fitFrame(); drawOverlay(); }));
    if (window.ResizeObserver) {
      new ResizeObserver(() => requestAnimationFrame(() => { fitFrame(); drawOverlay(); })).observe(root);
      new ResizeObserver(() => requestAnimationFrame(() => { fitFrame(); drawOverlay(); })).observe($('#canvasScroll'));
    }
  }

  /* ================= left panel ================= */
  function renderLeft() {
    const lp = $('#leftPanel');
    if (!S.project) return;
    const top = lp.scrollTop;
    const views = { add: addPanel, layers: layersPanel, pages: pagesPanel, data: dataPanel, login: loginPanel, vars: varsPanel, theme: themePanel, help: helpPanel };
    lp.replaceChildren((views[S.tab] || addPanel)());
    lp.scrollTop = top;
    updateTop();
  }
  function setTab(t) { S.tab = t; $('#leftPanel').scrollTop = 0; renderLeft(); }

  function addPanel() {
    const wrap = el('div', { class: 'pad' });
    const q = el('input', { class: 'f-in pal-search', placeholder: '🔎 Find a block…', value: S.palQuery });
    const list = el('div');
    const draw = () => {
      list.replaceChildren();
      const s = q.value.toLowerCase();
      const groups = {};
      PRESETS.filter(p => !s || (p.name + ' ' + p.desc + ' ' + p.group).toLowerCase().includes(s)).forEach(p => { (groups[p.group] = groups[p.group] || []).push(p); });
      Object.entries(groups).forEach(([g, items]) => {
        list.append(el('div', { class: 'p-group' }, g));
        list.append(el('div', { class: 'pal' }, items.map(p => el('div', {
          class: 'pal-item', draggable: 'true', title: p.desc + ' — drag onto the page, or click to add',
          ondragstart: e => startDrag(e, { kind: 'new', make: p.make }),
          onclick: () => addPreset(p)
        }, el('i', {}, p.icon), el('span', {}, el('b', {}, p.name), el('small', {}, p.desc))))));
      });
      const mine = (S.project.blocks || []).filter(b => !s || b.name.toLowerCase().includes(s));
      if (mine.length) {
        const head = el('div', { class: 'p-group' }, '🧩 Your reusable blocks');
        const pal = el('div', { class: 'pal' }, mine.map(b => el('div', {
          class: 'pal-item pal-mine', draggable: 'true', title: 'Shared block — edit one copy and all change. Drag onto the page, or click to add',
          ondragstart: e => startDrag(e, { kind: 'new', block: b.id, make: () => useNode(b.id) }),
          onclick: () => { if (S.mode === 'edit' && canPlaceUse(b.id)) { const node = useNode(b.id); commit(() => insertNode(node)); } }
        }, el('i', {}, '🧩'), el('span', {}, el('b', {}, b.name), el('small', {}, 'used ' + usesOf(b.id) + '×')))));
        list.prepend(head, pal);
      }
      if (!list.children.length) list.append(el('div', { class: 'empty-state' }, 'No block matches “' + q.value + '”.'));
    };
    q.addEventListener('input', () => { S.palQuery = q.value; draw(); });
    draw();
    wrap.append(el('div', { class: 'p-title' }, 'Add blocks'), el('p', { class: 'p-sub' }, 'Drag a block onto the page — or click it to add it below the selected block.'), q, list);
    return wrap;
  }

  function layersPanel() {
    const wrap = el('div', { class: 'pad' }, el('div', { class: 'p-title' }, 'Layers'), el('p', { class: 'p-sub' }, 'Every block on this page. Click to select, drag to reorder.'));
    const pg = currentPage();
    const zone = (title, list, z) => {
      const head = el('div', { class: 'ly-zone' }, el('span', {}, title), el('span', {}, list.length + ' blocks'));
      head.addEventListener('dragover', e => { if (S.drag && S.drag.kind === 'move') { e.preventDefault(); head.classList.add('drop-inside'); } });
      head.addEventListener('dragleave', () => head.classList.remove('drop-inside'));
      head.addEventListener('drop', e => { e.preventDefault(); const id = S.drag && S.drag.id; endDrag(); if (id) moveRel(id, { zone: z }, 'inside'); });
      wrap.append(head);
      if (!list.length) wrap.append(el('div', { class: 'f-h', style: { padding: '2px 8px 6px' } }, 'Empty'));
      list.forEach(n => row(n, 0));
    };
    const row = (n, depth) => {
      const kids = n.children || [];
      const collapsed = S.collapsed[n.id];
      const r = el('div', { class: 'ly-row' + (S.sel === n.id ? ' on' : ''), draggable: 'true', style: { paddingLeft: (6 + depth * 14) + 'px' } },
        el('span', { class: 'car', onclick: e => { e.stopPropagation(); S.collapsed[n.id] = !collapsed; renderLeft(); } }, kids.length ? (collapsed ? '▸' : '▾') : ''),
        el('span', { class: 'ic' }, typeInfo(n).icon),
        el('span', { class: 'nm' }, nodeLabel(n)),
        n.show && n.show.when && n.show.when !== 'always' ? el('span', { class: 'fl', title: 'Shown only sometimes' }, '👁') : null,
        (n.actions || []).length ? el('span', { class: 'fl', title: 'Does something when used' }, '⚡') : null);
      r.addEventListener('click', () => select(n.id, { scroll: true }));
      r.addEventListener('mouseenter', () => { S.hover = n.id; drawOverlay(); });
      r.addEventListener('mouseleave', () => { S.hover = null; drawOverlay(); });
      r.addEventListener('dragstart', e => startDrag(e, { kind: 'move', id: n.id }));
      r.addEventListener('dragover', e => {
        if (!S.drag || S.drag.kind !== 'move' || S.drag.id === n.id || contains(S.drag.id, n.id)) return;
        e.preventDefault();
        const rc = r.getBoundingClientRect(), y = e.clientY - rc.top;
        const where = isContainer(n) && y > rc.height * 0.3 && y < rc.height * 0.7 ? 'inside' : y < rc.height / 2 ? 'before' : 'after';
        r.classList.remove('drop-before', 'drop-after', 'drop-inside');
        r.classList.add('drop-' + where);
        r.dataset.where = where;
      });
      r.addEventListener('dragleave', () => r.classList.remove('drop-before', 'drop-after', 'drop-inside'));
      r.addEventListener('drop', e => { e.preventDefault(); const id = S.drag && S.drag.id; const where = r.dataset.where; endDrag(); if (id) moveRel(id, { id: n.id }, where); });
      wrap.append(r);
      if (!collapsed) kids.forEach(k => row(k, depth + 1));
    };
    const ab = activeBlock();
    if (ab) { zone('🧩 Reusable block: ' + ab.name, ab.children, 'page'); return wrap; }
    zone('Header (every page)', S.project.layout.header, 'header');
    zone('Page: ' + pg.name, pg.children, 'page');
    zone('Footer (every page)', S.project.layout.footer, 'footer');
    return wrap;
  }
  function moveRel(id, target, where) {
    if (target.id && (target.id === id || contains(id, target.id))) return;
    commit(() => {
      const f = find(id);
      if (!f) return;
      f.list.splice(f.index, 1);
      if (target.zone) { zoneList(target.zone).push(f.node); return; }
      const t = find(target.id);
      if (!t) { f.list.splice(f.index, 0, f.node); return; }
      if (where === 'inside' && t.node.children) t.node.children.push(f.node);
      else t.list.splice(t.index + (where === 'after' ? 1 : 0), 0, f.node);
      S.sel = id;
    });
  }

  function pageIcon(p) { return (p.path || '/') === '/' ? '🏠' : p.access === 'role' ? '👑' : p.access === 'loggedIn' ? '🔒' : p.access === 'loggedOut' ? '🚪' : /:/.test(p.path) ? '🔗' : '📄'; }
  function openPage(id) {
    S.pageId = id; S.sel = null; S.blockId = null;
    if (S.mode === 'preview') { const pg = pageById(id); if (liveApp) liveApp.go(pg.id, '1'); return; }
    renderAll();
    $('#canvasScroll').scrollTop = 0;
  }
  function addPage(name, opts) {
    opts = opts || {};
    const base = slugify(name) || 'page';
    let path = '/' + base, i = 2;
    while (S.project.pages.some(p => p.path === path)) path = '/' + base + '-' + i++;
    const pg = NCLibrary.page(rid('pg_'), name, path, opts.children || [K.section([K.heading(name, 1), K.text('Start adding blocks to this page.', {}, { muted: true })])], { autoPath: true });
    commit(p => { p.pages.push(pg); S.pageId = pg.id; S.sel = null; });
    return pg;
  }
  function pagesPanel() {
    const wrap = el('div', { class: 'pad' }, el('div', { class: 'p-title' }, 'Pages'), el('p', { class: 'p-sub' }, 'Each page has its own address. Routing, links and the menu are handled for you.'));
    S.project.pages.forEach(p => {
      wrap.append(el('div', { class: 'row-item' + (p.id === S.pageId ? ' on' : ''), onclick: () => openPage(p.id) },
        el('span', { style: { fontSize: '16px' } }, pageIcon(p)),
        el('div', { class: 'ri-main' }, el('b', {}, p.name), el('small', {}, p.path + (p.inMenu === false ? ' · not in menu' : ''))),
        p.id === S.pageId ? el('span', { class: 'chip chip-acc' }, 'open') : null));
    });
    wrap.append(el('button', { class: 'btn btn-primary btn-block', style: { marginTop: '6px' }, onclick: () => { addPage('New page'); toast('Page added — rename it on the right.'); } }, '＋ Add a page'));
    wrap.append(el('div', { class: 'p-group', style: { marginTop: '16px' } }, '🧩 Reusable blocks'));
    if (!(S.project.blocks || []).length) wrap.append(el('div', { class: 'f-h' }, 'None yet. Select any block on the page and press 🧩 to make it reusable — then use it on many pages and edit it in one place.'));
    (S.project.blocks || []).forEach(b => {
      wrap.append(el('div', { class: 'row-item' + (b.id === S.blockId ? ' on' : ''), onclick: () => editBlock(b.id) },
        el('span', { style: { fontSize: '16px' } }, '🧩'),
        el('div', { class: 'ri-main' }, el('b', {}, b.name), el('small', {}, 'used in ' + usesOf(b.id) + ' place' + (usesOf(b.id) === 1 ? '' : 's'))),
        el('button', { class: 'btn btn-ghost btn-icon btn-danger', title: 'Delete this reusable block', onclick: e => { e.stopPropagation(); deleteBlock(b.id); } }, '🗑')));
    });
    wrap.append(el('div', { class: 'note note-info', style: { marginTop: '14px' } },
      el('b', {}, 'Detail pages: '), 'give a page an address like ', el('span', { class: 'mono' }, '/product/:id'), '. When a visitor clicks an item in a list, use the step “Go to a page” and send ', el('span', { class: 'mono' }, '{{item.id}}'), '. On that page, ', el('span', { class: 'mono' }, '{{params.id}}'), ' holds the value.'));
    wrap.append(el('div', { class: 'note note-info' }, el('b', {}, 'Header & footer: '), 'blocks you put at the very top or bottom of the page appear on every page.'));
    return wrap;
  }

  /* ---------- data panel ---------- */
  function makeApiBlock(apiId, kind) {
    const a = apiById(apiId);
    const sample = apiSample(a);
    const arr = NC.findArrays(sample).find(x => x.objects);
    const path = arr ? arr.path : '';
    const items = NC.toList(sample, path);
    if (kind === 'table') return K.table(apiId, { path, limit: 20 });
    const card = designCard(items.find(isObj) || {});
    const list = K.list(apiId, [card], { path, columns: 3, limit: 12 });
    return list;
  }
  function designCard(item) {
    const keys = Object.keys(item || {});
    const prim = keys.filter(k => item[k] == null || typeof item[k] !== 'object');
    const isUrl = v => typeof v === 'string' && /^https?:\/\//.test(v);
    const pick = (re, ok) => keys.find(k => re.test(k) && (!ok || ok(item[k])));
    let img = pick(/^(thumbnail|image|img|photo|picture|avatar|cover|logo|poster|icon|image_?url|thumb)/i, isUrl) || keys.find(k => typeof item[k] === 'string' && /^https?:\/\/\S+\.(png|jpe?g|webp|gif|svg|avif)/i.test(item[k]));
    if (!img) { const ar = pick(/^(images|photos|pictures)$/i, v => Array.isArray(v) && isUrl(v[0])); if (ar) img = ar + '.0'; }
    const title = pick(/^(title|name|heading|label|subject|full_?name|product_?name|username)$/i, v => typeof v === 'string') || prim.find(k => typeof item[k] === 'string' && item[k].length < 90 && !isUrl(item[k]) && !/id$/i.test(k));
    const desc = pick(/(desc|summary|body|about|content|details|excerpt|bio|overview)/i, v => typeof v === 'string' && v.length > 20);
    const price = pick(/(price|amount|cost|salary|fee|mrp)$/i, v => v !== '' && !isNaN(+v));
    const badge = pick(/^(category|type|status|tag|department|genre|role|brand|company)$/i, v => typeof v === 'string');
    const used = new Set([img, title, desc, price, badge].filter(Boolean).map(k => k.split('.')[0]));
    const extra = prim.filter(k => !used.has(k) && !/^(id|_id|uuid|.*_id)$/i.test(k) && !isUrl(item[k])).slice(0, 2);
    const kids = [];
    if (img) kids.push(K.image('{{item.' + img + '}}', { height: 180, alt: title ? '{{item.' + title + '}}' : '' }));
    if (badge) kids.push(K.badge('{{item.' + badge + '}}'));
    kids.push(K.heading(title ? '{{item.' + title + '}}' : 'Item', 3));
    if (desc) kids.push(K.text('{{item.' + desc + ' | truncate:110}}', {}, { muted: true }));
    extra.forEach(k => kids.push(K.text(k.replace(/[_-]/g, ' ').replace(/^\w/, c => c.toUpperCase()) + ': {{item.' + k + '}}', { fontSize: 14 })));
    if (price) kids.push(K.text('{{item.' + price + ' | money}}', { weight: '700', fontSize: 18, color: 'var(--nb-primary)' }));
    return K.card(kids, { padding: 16 });
  }
  function addApiBlock(apiId, kind) {
    if (S.mode !== 'edit') return;
    const node = makeApiBlock(apiId, kind);
    commit(() => insertNode(node));
    setTimeout(() => { const e = nodeEl(node.id); if (e) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 60);
    toast('✅ Added — it shows your data automatically.', 'ok');
  }
  const QUICK_APIS = [
    { name: 'Products (test)', url: 'https://dummyjson.com/products?limit=30' },
    { name: 'Users (test)', url: 'https://jsonplaceholder.typicode.com/users' },
    { name: 'Blog posts (test)', url: 'https://jsonplaceholder.typicode.com/posts' },
    { name: 'Recipes (test)', url: 'https://dummyjson.com/recipes?limit=20' }
  ];
  function uniqueKey(base, exceptId) {
    let k = keyify(base) || 'data', i = 2;
    const taken = new Set(S.project.apis.filter(a => a.id !== exceptId).map(a => a.key));
    const root = k;
    while (taken.has(k)) k = root + i++;
    return k;
  }
  function newApi(fields) {
    return Object.assign({ id: rid('api_'), key: '', name: '', kind: 'url', method: 'GET', url: '', autoLoad: true, sendToken: true, useKey: true, headers: [], body: '', staticData: '', testValues: {} }, fields || {});
  }
  async function quickApi(q) {
    const a = newApi({ name: q.name, url: q.url });
    a.key = uniqueKey(q.name.replace(/\(.*\)/, ''));
    commit(p => p.apis.push(a));
    toast('Testing “' + q.name + '”…');
    const r = await testApi(a);
    if (r.ok) { commit(() => { const x = apiById(a.id); if (x) { x.sample = trimSample(r.data); x.sampleCount = countOf(r.data); x.sampleAt = Date.now(); } }); toast('✅ Works! Drag it onto the page, or press + Cards.', 'ok'); }
    else toast('❌ ' + r.error, 'bad');
  }
  function dataPanel() {
    const wrap = el('div', { class: 'pad' }, el('div', { class: 'p-title' }, 'Data sources'), el('p', { class: 'p-sub' }, 'Connect your APIs here. Then drag a data source onto the page — or onto a list or table — and it shows live data.'));
    wrap.append(el('button', { class: 'btn btn-primary btn-block', onclick: () => openApiEditor(null) }, '＋ Connect an API'));
    wrap.append(el('div', { class: 'p-group' }, 'Your data sources (' + S.project.apis.length + ')'));
    if (!S.project.apis.length) wrap.append(el('div', { class: 'empty-state' }, el('div', { class: 'em' }, '🔌'), 'No data yet. Connect your own API, or try a free test API below.'));
    S.project.apis.forEach(a => {
      const sample = apiSample(a);
      const arr = NC.findArrays(sample).find(x => x.objects);
      const card = el('div', { class: 'api-card', draggable: 'true', title: 'Drag onto the page to show this data', ondragstart: e => startDrag(e, { kind: 'api', apiId: a.id }) },
        el('div', { class: 'top' }, el('span', { class: 'meth ' + (a.kind === 'static' ? 'JSON' : (a.method || 'GET')) }, a.kind === 'static' ? 'SAMPLE' : (a.method || 'GET')), el('b', {}, a.name), sample !== undefined ? el('span', { class: 'chip chip-ok' }, arr ? (a.kind === 'url' && a.sampleCount ? a.sampleCount : arr.length) + ' items' : '✓ ok') : el('span', { class: 'chip chip-warn' }, 'not tested')),
        el('div', { class: 'url' }, a.kind === 'static' ? 'Sample data typed in by you' : (a.url || '—')),
        el('div', { class: 'btn-row' },
          el('button', { class: 'btn btn-sm', onclick: () => openApiEditor(a.id) }, '✎ Edit / test'),
          el('button', { class: 'btn btn-sm', title: 'Add cards showing this data', onclick: () => addApiBlock(a.id, 'cards') }, '+ Cards'),
          el('button', { class: 'btn btn-sm', title: 'Add a table showing this data', onclick: () => addApiBlock(a.id, 'table') }, '+ Table')),
        el('div', { class: 'f-h', style: { marginTop: '6px' } }, 'In text: ', el('span', { class: 'mono' }, '{{api.' + a.key + '…}}')));
      wrap.append(card);
    });
    wrap.append(el('div', { class: 'p-group' }, 'Try a free test API'));
    wrap.append(el('div', { class: 'btn-row' }, QUICK_APIS.map(q => el('button', { class: 'btn btn-sm', onclick: () => quickApi(q) }, '+ ' + q.name))));
    const be = S.project.backend;
    const keyIn = el('div', {}, inText(projBind('backend', 'apiKey'), { type: 'password', ph: 'paste your key (optional)' }));
    wrap.append(el('div', { class: 'p-group' }, 'Your backend (optional)'));
    wrap.append(el('div', { class: 'card-box' },
      F('Base address', inText(projBind('backend', 'baseUrl'), { ph: 'https://api.yoursite.com', mono: true }), 'Then data sources can use short addresses like /users.'),
      F('API key', keyIn, 'Sent with every request automatically.'),
      F('Send the key as', inSelect(projBind('backend', 'keyIn'), [['header', 'A header (e.g. x-api-key)'], ['bearer', 'Authorization: Bearer KEY'], ['query', 'Part of the address (?api_key=KEY)']], { def: 'header' })),
      be.keyIn !== 'bearer' && F(be.keyIn === 'query' ? 'Address parameter name' : 'Header name', inText(projBind('backend', 'keyName'), { mono: true, ph: be.keyIn === 'query' ? 'api_key' : 'x-api-key' })),
      el('div', { class: 'note note-warn' }, '⚠ Anything inside a website — including this key — can be seen by visitors. Only use a public / browser key here. Secret keys must stay on your server.')));
    return wrap;
  }

  /* ---------- login panel ---------- */
  function ensureAuthPages() {
    const au = S.project.auth;
    commit(p => {
      p.auth.enabled = true;
      const made = [];
      if (!pageById('pg_login') || (au.mode === 'api' ? false : !pageById('pg_signup'))) {
        NCLibrary.authPages(p, au.mode === 'api' ? { loginHint: K.alert('Log in with your account.', 'info') } : {}).forEach(pg => { if (!p.pages.some(x => x.id === pg.id)) { p.pages.push(pg); made.push(pg.name); } });
      }
      if (!p.pages.some(x => x.id === 'pg_dash') && !pageById(p.auth.afterLogin)) {
        p.pages.push(NCLibrary.page('pg_dash', 'My account', '/account', [K.section([
          K.heading('Welcome, {{user.name}} 👋', 1),
          K.text('Only logged-in visitors can open this page. Your email: {{user.email}}', {}, { muted: true }),
          K.button('Log out', [{ type: 'logout' }], { variant: 'outline' })
        ])], { access: 'loggedIn' }));
        made.push('My account');
      }
      p.auth.loginPage = p.auth.loginPage || (p.pages.some(x => x.id === 'pg_login') ? 'pg_login' : '');
      p.auth.signupPage = p.auth.signupPage || (p.pages.some(x => x.id === 'pg_signup') ? 'pg_signup' : '');
      p.auth.afterLogin = p.auth.afterLogin || (p.pages.some(x => x.id === 'pg_dash') ? 'pg_dash' : '');
      p.auth.afterLogout = p.auth.afterLogout || p.pages[0].id;
      if (!p.layout.header.some(n => n.type === 'navbar')) p.layout.header.unshift(K.navbar(p.name));
      toast(made.length ? '✅ Created: ' + made.join(', ') : 'Your login pages are ready.', 'ok');
    });
  }
  function loginPanel() {
    const au = S.project.auth;
    const pages = [['', '— choose —']].concat(S.project.pages.map(p => [p.id, p.name + '  ' + p.path]));
    const wrap = el('div', { class: 'pad' }, el('div', { class: 'p-title' }, 'Login & sign-up'), el('p', { class: 'p-sub' }, 'Turn it on, connect your server (or use demo mode), and everything else is automatic.'));
    wrap.append(inToggle(projBind('auth', 'enabled'), el('b', {}, 'Turn on login for this website')));
    if (!au.enabled) {
      wrap.append(el('button', { class: 'btn btn-primary btn-block', onclick: ensureAuthPages }, '✨ Set up login for me'), el('p', { class: 'f-h', style: { marginTop: '8px' } }, 'Creates Log in, Sign up and My account pages, adds Log in / Log out to the menu, and protects the account page.'));
      wrap.append(autoList());
      return wrap;
    }
    wrap.append(F('How should logins work?', inSeg(projBind('auth', 'mode'), [['demo', '🧪 Demo (no server)'], ['api', '🔌 My server API']], { def: 'demo' })));
    if (au.mode !== 'api') wrap.append(el('div', { class: 'note note-info' }, 'Demo mode works instantly: accounts are saved only in each visitor’s own browser. Perfect for testing — switch to “My server API” before going live.'));
    else {
      wrap.append(el('div', { class: 'card-box' },
        F('Login address (POST)', inText(projBind('auth', 'loginUrl'), { mono: true, ph: '/auth/login' }), 'Receives the fields of your login form (e.g. email, password) and returns a token.'),
        F('Sign-up address (POST)', inText(projBind('auth', 'signupUrl'), { mono: true, ph: '/auth/register' })),
        F('Current user address (GET, optional)', inText(projBind('auth', 'meUrl'), { mono: true, ph: '/auth/me' }), 'Loaded after login to get the person’s name, photo…'),
        F('Refresh token address (POST, optional)', inText(projBind('auth', 'refreshUrl'), { mono: true, ph: '/auth/refresh' }), 'Used automatically when the token expires.'),
        details('Advanced', [
          F('Where is the token in the answer?', inText(projBind('auth', 'tokenPath'), { mono: true, ph: 'automatic (token, accessToken, jwt…)' })),
          F('Where are the user details?', inText(projBind('auth', 'userPath'), { mono: true, ph: 'automatic (user, data.user…)' })),
          el('div', { class: 'f-two' }, F('Header name', inText(projBind('auth', 'headerName'), { mono: true, ph: 'Authorization' })), F('Before the token', inText(projBind('auth', 'headerPrefix'), { mono: true, ph: 'Bearer ' })))
        ])));
      wrap.append(testLoginBox());
    }
    wrap.append(el('div', { class: 'p-group' }, 'Pages'));
    wrap.append(F('Login page', inSelect(projBind('auth', 'loginPage'), pages)));
    wrap.append(F('Sign-up page', inSelect(projBind('auth', 'signupPage'), pages)));
    wrap.append(F('After logging in, go to', inSelect(projBind('auth', 'afterLogin'), pages)));
    wrap.append(F('After logging out, go to', inSelect(projBind('auth', 'afterLogout'), pages)));
    wrap.append(el('button', { class: 'btn btn-block', onclick: ensureAuthPages }, '✨ Create any missing login pages'));
    wrap.append(el('div', { class: 'note note-info' }, '🔒 To protect a page: open it, click an empty spot, and set “Who can open this page?” to “Only logged-in visitors”. To show a block only to logged-in people, use its “Show when” section.'));
    wrap.append(autoList());
    return wrap;
  }
  function autoList() {
    return el('div', { class: 'note note-ok' }, el('b', {}, 'Handled for you automatically:'), el('ul', { class: 'steps-list', style: { margin: '6px 0 0', paddingLeft: '18px', lineHeight: '1.65' } },
      ['Form validation (email, password length, matching passwords)', 'Saving the token safely in the browser', 'Sending the token to your APIs', 'Refreshing the token, and logging out when it expires', 'Sending visitors to the login page for protected pages', 'Showing Log in / Log out in the menu', 'Showing the person’s name with {{user.name}}'].map(t => el('li', {}, t))));
  }
  function testLoginBox() {
    const u = el('input', { class: 'f-in', placeholder: 'email or username' });
    const pw = el('input', { class: 'f-in', type: 'password', placeholder: 'password' });
    const nameSel = el('select', { class: 'f-in', style: { width: '110px' } }, ['email', 'username', 'phone'].map(x => el('option', { value: x }, x)));
    const out = el('div');
    const go = async () => {
      out.replaceChildren(el('div', { class: 'note note-info' }, 'Trying to log in…'));
      const app = NC.headless(deep(S.project));
      try {
        const au = S.project.auth;
        const raw = await app.http(app.resolveUrl(au.loginUrl, {}, true), { method: 'POST', body: { [nameSel.value]: u.value, password: pw.value } });
        const token = au.tokenPath ? NC.getPath(raw, au.tokenPath) : NC.findDeep(raw, ['token', 'accessToken', 'access_token', 'jwt', 'idToken', 'id_token', 'authToken', 'auth_token', 'bearerToken']);
        const user = NC.niceUser(au.userPath ? NC.getPath(raw, au.userPath) : NC.findUser(raw));
        if (!token) { out.replaceChildren(el('div', { class: 'note note-warn' }, 'The server answered, but no token was found. Look at the answer below and set “Where is the token?” under Advanced.'), el('pre', { class: 'json' }, short(JSON.stringify(raw, null, 2), 3000))); return; }
        const exp = NC.jwtExp(token);
        commit(p => { p.auth.sampleUser = trimSample(user); });
        out.replaceChildren(el('div', { class: 'note note-ok' }, '✅ Login works! Token found' + (exp ? ' (expires ' + new Date(exp * 1000).toLocaleString() + ')' : '') + '. User fields: ' + Object.keys(user).slice(0, 8).join(', ') + '. These now appear in ⚡ under “Logged-in person”.'));
      } catch (e) {
        out.replaceChildren(el('div', { class: 'note note-bad' }, '❌ ' + e.message));
      }
    };
    return el('div', { class: 'card-box' }, el('b', {}, '🧪 Test your login'), el('div', { class: 'f-h', style: { margin: '4px 0 8px' } }, 'Checks your server and finds the token and user details.'),
      el('div', { style: { display: 'flex', gap: '4px', marginBottom: '6px' } }, nameSel, u), pw, el('button', { class: 'btn btn-sm', style: { marginTop: '8px' }, onclick: go }, '▶ Test login'), out);
  }

  /* ---------- memory (variables) ---------- */
  function varsPanel() {
    const wrap = el('div', { class: 'pad' }, el('div', { class: 'p-title' }, 'Memory'), el('p', { class: 'p-sub' }, 'Memory (variables) lets your website remember things while someone uses it — what they typed in a search box, which tab is open, a counter…'));
    S.project.variables.forEach((v, i) => {
      const b = k => ({ get: () => (S.project.variables[i] || {})[k], set: val => commit(p => { if (p.variables[i]) p.variables[i][k] = k === 'name' ? String(val).replace(/[^A-Za-z0-9_]/g, '') : val; }, 'var' + i + k) });
      wrap.append(el('div', { class: 'card-box' },
        el('div', { class: 'f-two' }, F('Name', inText(b('name'), { mono: true })), F('Starts as', inText(b('initial'), { ph: 'empty' }))),
        inToggle(b('remember'), 'Remember even after the page is reloaded'),
        el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, el('span', { class: 'mono muted' }, '{{state.' + v.name + '}}'), el('button', { class: 'btn btn-sm btn-danger', onclick: () => commit(p => p.variables.splice(i, 1)) }, 'Delete'))));
    });
    wrap.append(el('button', { class: 'btn btn-primary btn-block', onclick: () => commit(p => { let n = 'myValue', i = 2; while (p.variables.some(v => v.name === n)) n = 'myValue' + i++; p.variables.push({ name: n, initial: '' }); }) }, '＋ Add memory'));
    wrap.append(el('div', { class: 'note note-info', style: { marginTop: '14px' } }, el('b', {}, 'How to use it'), el('ul', { class: 'steps-list', style: { margin: '6px 0 0', paddingLeft: '18px' } },
      el('li', {}, 'A text field can save what is typed: “Remember what is typed in memory”.'),
      el('li', {}, 'A button can change it: step “Set a memory value”.'),
      el('li', {}, 'Show it in any text with ⚡, or use it in an API address: ', el('span', { class: 'mono' }, '/search?q={{state.search}}')),
      el('li', {}, 'Show or hide blocks with it: “Show when” › a condition.'))));
    return wrap;
  }

  /* ---------- theme ---------- */
  const PALETTES = [
    ['Indigo', { primary: '#4f46e5', bg: '#f8fafc', surface: '#ffffff', text: '#0f172a', muted: '#64748b', border: '#e2e8f0' }],
    ['Ocean', { primary: '#0369a1', bg: '#f0f9ff', surface: '#ffffff', text: '#0c1a2b', muted: '#5b6b7c', border: '#dbe7f0' }],
    ['Forest', { primary: '#15803d', bg: '#f7faf7', surface: '#ffffff', text: '#14261a', muted: '#5f6f63', border: '#dfe8e0' }],
    ['Sunset', { primary: '#ea580c', bg: '#fffaf5', surface: '#ffffff', text: '#271a10', muted: '#7a6555', border: '#f2e3d6' }],
    ['Rose', { primary: '#e11d48', bg: '#fff7f9', surface: '#ffffff', text: '#2a1218', muted: '#7d5b63', border: '#f3dde2' }],
    ['Night', { primary: '#818cf8', bg: '#0b1120', surface: '#111a2e', text: '#e5e7eb', muted: '#94a3b8', border: '#1f2a44' }]
  ];
  function themePanel() {
    const t = S.project.theme;
    const wrap = el('div', { class: 'pad' }, el('div', { class: 'p-title' }, 'Theme'), el('p', { class: 'p-sub' }, 'Colors and fonts for the whole website.'));
    wrap.append(el('div', { class: 'p-group' }, 'Quick color sets'));
    wrap.append(el('div', { class: 'btn-row' }, PALETTES.map(([n, pal]) => el('button', { class: 'btn btn-sm', onclick: () => commit(p => Object.assign(p.theme, pal)) }, el('span', { style: { width: '12px', height: '12px', borderRadius: '50%', background: pal.primary, display: 'inline-block', boxShadow: '0 0 0 2px ' + pal.bg + ' inset' } }), n))));
    const color = (label, key) => F(label, el('div', { class: 'f-sw' }, el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(t[key] || '') ? t[key] : '#000000', oninput: e => projBind('theme', key).set(e.target.value) }), inText(projBind('theme', key), { mono: true })));
    wrap.append(el('div', { class: 'p-group' }, 'Colors'), color('Main color (buttons, links)', 'primary'), color('Page background', 'bg'), color('Cards & menu', 'surface'), color('Text', 'text'), color('Soft text', 'muted'), color('Lines & borders', 'border'));
    wrap.append(el('div', { class: 'p-group' }, 'Text & shape'));
    wrap.append(F('Font', inSelect(projBind('theme', 'font'), [['inter', 'Inter (modern)'], ['poppins', 'Poppins (friendly)'], ['roboto', 'Roboto (clean)'], ['noto', 'Noto Sans (supports हिन्दी)'], ['merriweather', 'Merriweather (classic serif)'], ['playfair', 'Playfair (elegant headings)'], ['system', 'System (fastest)']], { def: 'inter' })));
    wrap.append(F('Rounded corners: ' + (t.radius == null ? 12 : t.radius) + 'px', el('input', { type: 'range', min: 0, max: 24, value: t.radius == null ? 12 : t.radius, style: { width: '100%' }, onchange: e => projBind('theme', 'radius').set(+e.target.value) })));
    wrap.append(F('Money shows as', inSelect(projBind('theme', 'currency'), [['INR', '₹ Indian Rupee'], ['USD', '$ US Dollar'], ['EUR', '€ Euro'], ['GBP', '£ Pound'], ['AED', 'AED Dirham'], ['JPY', '¥ Yen']], { def: 'INR' })));
    wrap.append(el('div', { class: 'p-group' }, 'Browser tab'));
    wrap.append(F('Title in the browser tab', inText(projBind('theme', 'title'), { ph: S.project.name })));
    wrap.append(F('Tab icon (an emoji)', inText(projBind('theme', 'favicon'), { ph: '🌐' })));
    return wrap;
  }

  function helpPanel() {
    return el('div', { class: 'pad' },
      el('div', { class: 'p-title' }, 'How it works'),
      el('ol', { class: 'steps-list' },
        el('li', {}, el('b', {}, 'Add blocks'), ' — drag from ＋ Add, or click one.'),
        el('li', {}, el('b', {}, 'Change them'), ' — click a block, edit it on the right. Double-click text to type on the page.'),
        el('li', {}, el('b', {}, 'Connect data'), ' — 🔌 Data › Connect an API › Test. Drag it onto the page. Use ⚡ in any text to show a field.'),
        el('li', {}, el('b', {}, 'Make it do things'), ' — on a button: “When clicked” › add steps (go to page, call API, log in…).'),
        el('li', {}, el('b', {}, 'Login'), ' — 🔐 Login › Set up login for me.'),
        el('li', {}, el('b', {}, 'Try it'), ' — ▶ Preview. Everything works for real.'),
        el('li', {}, el('b', {}, 'Publish'), ' — 🚀 Publish downloads one file you can upload to any web host.')),
      el('div', { class: 'p-group' }, 'Words you will see'),
      el('div', { class: 'help-grid' },
        el('b', {}, 'Data source'), el('span', {}, 'An API address that gives data, or sample data you type.'),
        el('b', {}, '⚡ / {{ }}'), el('span', {}, 'A live value, like {{item.title}}. ⚡ inserts them for you.'),
        el('b', {}, 'Card list'), el('span', {}, 'Repeats its blocks once for every item of data.'),
        el('b', {}, 'Steps'), el('span', {}, 'What happens when something is clicked or a form is sent.'),
        el('b', {}, 'Show when'), el('span', {}, 'Show a block only for logged-in people, or when a condition is true.'),
        el('b', {}, 'Memory'), el('span', {}, 'Values the website remembers, like the search text.')),
      el('div', { class: 'p-group' }, 'Keyboard shortcuts'),
      el('div', { class: 'help-grid' },
        el('span', { class: 'kbd' }, 'Ctrl Z'), el('span', {}, 'Undo'), el('span', { class: 'kbd' }, 'Ctrl Y'), el('span', {}, 'Redo'),
        el('span', { class: 'kbd' }, 'Ctrl D'), el('span', {}, 'Duplicate block'), el('span', { class: 'kbd' }, 'Ctrl C / V'), el('span', {}, 'Copy / paste block'),
        el('span', { class: 'kbd' }, 'Delete'), el('span', {}, 'Delete block'), el('span', { class: 'kbd' }, 'Esc'), el('span', {}, 'Select nothing')));
  }

  /* ================= right panel (inspector) ================= */
  function renderRight(keepScroll) {
    const rp = $('#rightPanel');
    if (!S.project || S.mode !== 'edit') return;
    const top = rp.scrollTop;
    const f = S.sel && find(S.sel);
    rp.replaceChildren(f ? inspector(f) : pageSettings());
    rp.scrollTop = (f && S.lastInsp === f.node.id) || keepScroll || !f ? top : 0;
    S.lastInsp = f ? f.node.id : null;
  }
  function pageSettings() {
    const ab = activeBlock();
    if (ab) {
      const n = usesOf(ab.id);
      return el('div', {},
        el('div', { class: 'insp-head' }, el('div', { class: 'ic' }, '🧩'), el('div', { class: 't' }, el('b', {}, 'Reusable block'), el('small', {}, 'Used in ' + n + ' place' + (n === 1 ? '' : 's')))),
        el('div', { class: 'pad' },
          F('Block name', inText({ get: () => ab.name, set: v => commit(() => { const x = blockById(ab.id); if (x) x.name = v || 'Reusable block'; }, 'blkname' + ab.id) })),
          el('div', { class: 'note note-info' }, 'Change anything here — every page that uses this block updates at once. Live data works too: inside a list it shows that item’s values ({{item…}}).'),
          el('div', { class: 'btn-row' }, el('button', { class: 'btn btn-go btn-sm', onclick: doneBlock }, '✓ Done editing'), el('button', { class: 'btn btn-sm btn-danger', onclick: () => deleteBlock(ab.id) }, '🗑 Delete block'))));
    }
    const pg = currentPage();
    const others = S.project.pages.filter(p => p.id !== pg.id);
    const wrap = el('div', {},
      el('div', { class: 'insp-head' }, el('div', { class: 'ic' }, pageIcon(pg)), el('div', { class: 't' }, el('b', {}, 'Page settings'), el('small', {}, 'Click any block on the page to change it'))),
      el('div', { class: 'pad' },
        F('Page name', inText(pageBind(pg.id, 'name', (p, v) => { if (p.autoPath && (p.path || '/') !== '/') { const base = '/' + (slugify(v) || 'page'); let path = base, i = 2; while (S.project.pages.some(x => x !== p && x.path === path)) path = base + '-' + i++; p.path = path; } }))),
        F('Address', inText(pageBind(pg.id, 'path', p => { p.autoPath = false; }), { mono: true, onChange: v => { const c = '/' + String(v).trim().replace(/^\/+/, '').replace(/\s+/g, '-').toLowerCase(); if (c !== v) pageBind(pg.id, 'path').set(c); } }),
          S.project.pages.some(p => p !== pg && p.path === pg.path) ? '⚠ Another page already uses this address.' : 'Add /:id at the end for a detail page, e.g. /job/:id'),
        F('Who can open this page?', inSelect(pageBind(pg.id, 'access'), [['public', '🌍 Everyone'], ['loggedIn', '🔒 Only logged-in visitors'], ['role', '👑 Only certain roles (e.g. admin)'], ['loggedOut', '🚪 Only visitors who are NOT logged in']], { def: 'public' }),
          (pg.access === 'loggedIn' || pg.access === 'role') && !S.project.auth.enabled ? '⚠ Turn on login in the 🔐 Login tab for this to work.' : pg.access === 'loggedIn' ? 'Visitors who are not logged in are sent to the login page first.' : pg.access === 'loggedOut' ? 'Good for Log in / Sign up pages: logged-in people skip them.' : null),
        pg.access === 'role' ? F('Allowed roles', inText(pageBind(pg.id, 'roles'), { ph: 'admin' }), 'Separate several with commas, e.g. admin, editor. Others are sent back, and the page is hidden from their menu.') : null,
        pg.access === 'role' ? F('Where the role is in the user data', inText({ get: () => S.project.auth.rolePath, set: v => commit(p => { p.auth.rolePath = v; }, 'rolepath') }, { mono: true, ph: 'role' }), S.project.auth.mode === 'api' ? 'The field in your server’s user data, e.g. role or roles (a list is fine).' : 'Demo mode: the first account created is “admin”, everyone after that is “user”.') : null,
        inToggle(pageBind(pg.id, 'inMenu'), 'Show in the menu bar', { def: true }),
        inToggle(pageBind(pg.id, 'hideLayout'), 'Hide the header & footer on this page'),
        el('div', { class: 'btn-row', style: { marginTop: '10px' } },
          (pg.path || '/') !== '/' ? el('button', { class: 'btn btn-sm', onclick: () => commit(p => { const old = p.pages.find(x => (x.path || '/') === '/'); if (old) old.path = '/' + (slugify(old.name) || 'old-home'); const me = p.pages.find(x => x.id === pg.id); me.path = '/'; p.pages.splice(p.pages.indexOf(me), 1); p.pages.unshift(me); }) }, '🏠 Make home page') : null,
          el('button', { class: 'btn btn-sm', onclick: () => { const copy = deep(pg); copy.id = rid('pg_'); copy.name = pg.name + ' (copy)'; copy.path = (pg.path === '/' ? '' : pg.path) + '-copy'; copy.children.forEach(reId); commit(p => { p.pages.push(copy); S.pageId = copy.id; }); } }, '⧉ Duplicate'),
          others.length ? el('button', { class: 'btn btn-sm btn-danger', onclick: () => { if (confirm('Delete the page “' + pg.name + '” and everything on it? (You can undo with Ctrl+Z.)')) commit(p => { p.pages = p.pages.filter(x => x.id !== pg.id); S.pageId = p.pages[0].id; }); } }, '🗑 Delete page') : null),
        el('div', { class: 'p-group' }, 'Tips'),
        el('div', { class: 'note note-info' }, 'Drag blocks from ＋ Add. Click a block to change it. Double-click any text to type directly on the page.'),
        el('div', { class: 'note note-info' }, 'Use ▶ Preview to try links, forms, data and login for real.')));
    return wrap;
  }
  function inspector(f) {
    const n = f.node, T = typeInfo(n);
    const crumbs = ancestors(n.id);
    const where = f.zone === 'header' ? 'Header · every page' : f.zone === 'footer' ? 'Footer · every page' : f.zone === 'block' ? '🧩 Reusable block: ' + (f.block ? f.block.name : '') : 'Page: ' + (f.page ? f.page.name : '');
    const wrap = el('div', {},
      el('div', { class: 'insp-head' }, el('div', { class: 'ic' }, T.icon), el('div', { class: 't' }, el('b', {}, T.name), el('small', {}, where)),
        el('button', { class: 'btn btn-ghost btn-icon', title: 'Copy (Ctrl+C)', onclick: () => { S.clip = deep(n); toast('Copied — select a spot and press Ctrl+V'); } }, '📋'),
        n.type !== 'use' ? el('button', { class: 'btn btn-ghost btn-icon', title: 'Make reusable: use it on many pages, edit it in one place', onclick: () => makeReusable(n.id) }, '🧩') : null,
        el('button', { class: 'btn btn-ghost btn-icon', title: 'Duplicate', onclick: () => duplicate(n.id) }, '⧉'),
        el('button', { class: 'btn btn-ghost btn-icon btn-danger', title: 'Delete', onclick: () => removeNode(n.id) }, '🗑')),
      crumbs.length ? el('div', { class: 'crumbs' }, crumbs.map(c => [el('a', { onclick: () => select(c.id, { scroll: true }) }, typeInfo(c).name), ' › ']), el('span', {}, T.name)) : null);
    const content = T.fields(n).filter(Boolean);
    if (content.length) wrap.append(details('Content', content, { icon: '✏️', open: true }));
    if (n.type === 'list' || n.type === 'table') wrap.append(details('Data', dataSection(n), { icon: '🔌', open: true }));
    if (n.type === 'table') wrap.append(details('Columns', columnsSection(n), { icon: '▤', open: true }));
    if (T.actions) wrap.append(details(T.actions, actionsSection(n), { icon: '⚡', open: true, count: (n.actions || []).length || null }));
    wrap.append(details('Show when', showSection(n), { icon: '👁', count: n.show && n.show.when && n.show.when !== 'always' ? 'on' : null }));
    wrap.append(details('Style', styleSection(n), { icon: '🎨' }));
    return wrap;
  }

  /* ---------- list / table data ---------- */
  function itemFieldOptions(listNode) {
    const it = firstItem(listNode);
    if (!isObj(it)) return [];
    return flatten(it, 'item', 1).filter(x => !x.token.includes('|')).map(x => x.token.replace(/^item\./, ''));
  }
  function dataSection(n) {
    const p = n.props;
    const a = apiById(p.source);
    const sample = apiSample(a);
    const arrays = NC.findArrays(sample);
    const items = NC.toList(sample, p.path);
    const fields = itemFieldOptions(n);
    const out = [];
    out.push(F('Data source', el('div', { style: { display: 'flex', gap: '4px' } },
      inSelect({ get: () => p.source, set: v => commit(() => { const g = find(n.id); if (!g) return; g.node.props.source = v; const arr = NC.findArrays(apiSample(apiById(v))).find(x => x.objects); g.node.props.path = arr ? arr.path : ''; }) }, [['', '— choose —']].concat(S.project.apis.map(x => [x.id, x.name]))),
      el('button', { class: 'btn btn-sm', title: 'Connect a new API', onclick: () => openApiEditor(null, { bindTo: n.id }) }, '＋'))));
    if (!a) { out.push(el('div', { class: 'note note-info' }, 'Choose a data source — or drag one from 🔌 Data onto this ' + (n.type === 'list' ? 'list' : 'table') + '.')); return out; }
    if (sample === undefined) out.push(el('div', { class: 'note note-warn' }, 'No test data yet, so the editor cannot show items. ', el('button', { class: 'btn btn-sm', onclick: () => openApiEditor(a.id) }, '▶ Open & test')));
    else { const total = a.kind === 'url' && a.sampleCount && (!p.path || p.path === (arrays.find(x => x.objects) || {}).path) ? a.sampleCount : items.length; out.push(el('div', { class: 'note note-ok' }, '✅ ' + total + ' item' + (total === 1 ? '' : 's') + ' found' + (a.kind === 'url' ? ' in the test. The editor shows the first few; the live site loads fresh data.' : '.'))); }
    if (arrays.length > 1 || (arrays.length === 1 && arrays[0].path)) out.push(F('Which list in the answer?', inSelect(P(n.id, 'path'), [['', 'Automatic']].concat(arrays.map(x => [x.path, (x.path || '(the whole answer)') + ' — ' + x.length + ' items'])))));
    if (n.type === 'list') {
      out.push(F('Layout', inSeg(P(n.id, 'layout'), [['grid', '▦ Grid'], ['list', '☰ One per row']], { def: 'grid' })));
      if ((p.layout || 'grid') === 'grid') out.push(F('Items per row', inSeg(P(n.id, 'columns'), [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], { def: 3 })));
      out.push(F('Space between items', inSize(P(n.id, 'gap'))));
    }
    out.push(el('div', { class: 'p-group' }, 'Filter & sort'));
    out.push(F('Filter with a search box', inSelect(P(n.id, 'searchVar'), [['', '— no —']].concat(S.project.variables.map(v => [v.name, '🧠 ' + v.name]))), 'Pick the memory your Search box saves into. Only matching items show.'));
    if (p.searchVar) out.push(F('Search only in these fields (optional)', inText(P(n.id, 'searchFields'), { ph: 'e.g. title, city  (empty = all)' })));
    out.push(F('Only show items where…', ruleEditor(n.id, (x, c) => { if (c) x.props.where = x.props.where || {}; return x.props.where; }, 'where', { itemFields: fields, pick: 'item', allowNone: true })));
    out.push(el('div', { class: 'f-two' },
      F('Sort by', inSelect(P(n.id, 'sortBy'), [['', '— as is —']].concat(fields.map(x => [x, x])))),
      F('Order', inSeg(P(n.id, 'sortDir'), [['asc', 'A→Z / 1→9'], ['desc', 'Z→A / 9→1']], { def: 'asc' }))));
    out.push(el('div', { class: 'f-two' }, F('Show at most', inNum(P(n.id, 'limit'), { ph: 'all' })), el('div', { style: { paddingTop: '22px' } }, inToggle(P(n.id, 'more'), '“Show more” button', { def: true }))));
    out.push(F('Message when nothing is found', inText(P(n.id, 'emptyText'), { data: n.id, ph: 'Nothing to show yet.' })));
    if (n.type === 'list') {
      out.push(el('div', { class: 'note note-info' }, 'The blocks inside this list repeat once for every item. Inside them, ⚡ shows fields like ', el('span', { class: 'mono' }, '{{item.title}}'), '.'));
      out.push(el('button', { class: 'btn btn-block', onclick: () => { const it = firstItem(n); if (!isObj(it)) { toast('Test the data source first so I can see its fields.', 'bad'); return; } commit(() => { const g = find(n.id); g.node.children = [designCard(it)]; }); toast('✨ Cards designed from your data', 'ok'); } }, '✨ Design the cards for me'));
    }
    return out;
  }
  function columnsSection(n) {
    const cols = n.props.columns || [];
    const fields = itemFieldOptions(n);
    const out = [];
    if (!cols.length) {
      out.push(el('p', { class: 'f-h' }, 'Showing the first fields automatically.'));
      out.push(el('button', { class: 'btn btn-block', onclick: () => commit(() => { const g = find(n.id); g.node.props.columns = fields.slice(0, 5).map(x => ({ field: x, label: x.replace(/[_.-]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, c => c.toUpperCase()) })); }) }, 'Choose the columns myself'));
      return out;
    }
    const cb = (i, k) => objBind(n.id, x => x.props.columns[i], k, 'col' + i);
    cols.forEach((c, i) => {
      out.push(el('div', { class: 'card-box', style: { padding: '8px' } },
        el('div', { class: 'col-row' }, inSelect(cb(i, 'field'), (fields.includes(c.field) ? [] : [[c.field, c.field]]).concat(fields.map(x => [x, x]))), inText(cb(i, 'label'), { ph: 'Title' }),
          el('button', { class: 'x', title: 'Remove', onclick: () => commit(() => { find(n.id).node.props.columns.splice(i, 1); }) }, '✕')),
        inSelect(cb(i, 'format'), [['', 'Show as it is'], ['money', 'Money'], ['date', 'Date'], ['number', 'Number'], ['upper', 'UPPERCASE'], ['image', 'Picture'], ['badge', 'Badge'], ['truncate:60', 'Shortened']])));
    });
    out.push(el('div', { class: 'btn-row' },
      el('button', { class: 'btn btn-sm', onclick: () => commit(() => { const g = find(n.id); const used = g.node.props.columns.map(c => c.field); const f2 = fields.find(x => !used.includes(x)) || fields[0] || 'field'; g.node.props.columns.push({ field: f2, label: f2 }); }) }, '＋ Add column'),
      el('button', { class: 'btn btn-sm btn-ghost', onclick: () => commit(() => { find(n.id).node.props.columns = []; }) }, 'Back to automatic')));
    return out;
  }

  /* ---------- conditions ---------- */
  const OPS = [['equals', 'is'], ['notEquals', 'is not'], ['contains', 'contains'], ['notContains', 'does not contain'], ['greater', 'is more than'], ['less', 'is less than'], ['isEmpty', 'is empty'], ['notEmpty', 'is not empty'], ['isTrue', 'is yes / true'], ['isFalse', 'is no / false']];
  const UNARY = ['isEmpty', 'notEmpty', 'isTrue', 'isFalse'];
  function ruleEditor(id, pick, tag, o) {
    o = o || {};
    const f = find(id);
    const rule = (f && pick(f.node, false)) || {};
    const b = k => objBind(id, pick, k, tag);
    const box = el('div', { class: 'card-box', style: { padding: '10px', marginBottom: 0 } });
    if (o.itemFields && o.itemFields.length) {
      const m = String(rule.left || '').match(/^\{\{item\.([^}|]+)\}\}$/);
      box.append(F('Field', inSelect({ get: () => m ? m[1] : (rule.left ? '__custom' : ''), set: v => { if (v === '__custom') return; commit(() => { const g = find(id); const o = g && pick(g.node, true); if (!o) return; if (v) { o.left = '{{item.' + v + '}}'; if (!o.op) o.op = 'equals'; } else { delete o.left; delete o.op; delete o.right; } }); } }, [['', o.allowNone ? '— no filter —' : '— choose —']].concat(o.itemFields.map(x => [x, x])).concat(rule.left && !m ? [['__custom', 'Custom value']] : []))));
      if (rule.left && !m) box.append(F('', inText(b('left'), { data: id, pick: o.pick })));
    } else box.append(F('Value', inText(b('left'), { data: id, ph: 'pick with ⚡ e.g. {{state.tab}}' })));
    if (o.allowNone && !rule.left) return box;
    box.append(F('', inSelect(b('op'), OPS, { def: 'equals' })));
    if (!UNARY.includes(rule.op)) box.append(F('', inText(b('right'), { data: id, ph: 'a value, or ⚡ e.g. {{params.id}}' })));
    return box;
  }
  function showSection(n) {
    const s = n.show || {};
    const b = k => objBind(n.id, (x, c) => { if (c) x.show = x.show || {}; return x.show; }, k, 'show');
    const out = [F('Show this block', inSelect(b('when'), [['always', '🌍 Always'], ['loggedIn', '🔒 Only when logged in'], ['loggedOut', '👋 Only when NOT logged in'], ['rule', '🧩 Only when a condition is true']], { def: 'always' }))];
    if (s.when === 'rule') out.push(ruleEditor(n.id, (x, c) => { if (c) x.show = x.show || {}; return x.show; }, 'show', listNodeFor(n.id) ? { itemFields: itemFieldOptions(listNodeFor(n.id)), pick: 'item' } : {}));
    if (s.when && s.when !== 'always') out.push(el('p', { class: 'f-h', style: { marginTop: '8px' } }, 'In the editor, hidden blocks look faded. Use ▶ Preview to see the real behavior.'));
    return out;
  }

  /* ---------- steps (actions) ---------- */
  const STEP_TYPES = [
    ['go', '➡️ Go to a page'], ['api', '🔌 Send data to an API'], ['email', '📧 Email me the answers'], ['refresh', '🔄 Reload a data source'], ['setVar', '🧠 Set a memory value'],
    ['toast', '💬 Show a message'], ['confirm', '❓ Ask “Are you sure?”'], ['login', '🔐 Log in (with the form)'], ['signup', '📝 Sign up (with the form)'],
    ['logout', '🚪 Log out'], ['url', '🌐 Open a website link'], ['back', '↩️ Go back'], ['scrollTop', '⬆️ Scroll to the top']
  ];
  function defaultStep(type, n) {
    const inList = !!listNodeFor(n.id, true);
    switch (type) {
      case 'go': { const target = S.project.pages.find(p => /:/.test(p.path) && inList) || S.project.pages[0]; return { type, page: target.id, param: /:/.test(target.path) ? '{{item.id}}' : '' }; }
      case 'api': return { type, api: (S.project.apis.find(a => a.method && a.method !== 'GET') || S.project.apis[0] || {}).id || '', message: n.type === 'form' ? '' : 'Saved!' };
      case 'email': return { type, key: '', subject: '' };
      case 'refresh': return { type, api: (S.project.apis[0] || {}).id || '' };
      case 'setVar': return { type, name: (S.project.variables[0] || {}).name || '', mode: 'set', value: '' };
      case 'toast': return { type, text: 'Done!', kind: 'success' };
      case 'confirm': return { type, text: 'Are you sure?' };
      case 'url': return { type, url: 'https://', newTab: true };
      default: return { type };
    }
  }
  function actionsSection(n) {
    const steps = n.actions || [];
    const out = [];
    if (n.type === 'form') out.push(el('p', { class: 'f-h', style: { margin: '0 0 10px' } }, 'These steps run when every field is valid. The form’s fields are sent automatically.'));
    const sends = steps.filter(s => ['api', 'email', 'login', 'signup'].includes(s.type));
    if (n.type === 'form' && sends.length && sends.every(s => (s.type === 'api' && !apiById(s.api)) || (s.type === 'email' && !String(s.key || '').trim()))) {
      out.push(el('div', { class: 'note note-warn' }, el('b', {}, '⚠️ Not sent anywhere yet. '), sends.some(s => s.type === 'email') ? 'Paste your access key in the “Email me the answers” step below.' : 'Pick the API that receives the answers in the step below, or connect a new one.'));
    }
    if (n.type === 'form' && !sends.length) {
      out.push(el('div', { class: 'note note-warn' },
        el('b', {}, '⚠️ What people type here is not sent anywhere yet. '),
        'Visitors will see your thank-you message, but you will not receive their answers. Choose where they go:',
        el('div', { style: { marginTop: '8px', display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          el('button', { class: 'btn btn-sm', onclick: () => commit(() => { const g = find(n.id); g.node.actions = g.node.actions || []; g.node.actions.push(defaultStep('email', n)); }) }, '📧 Email them to me'),
          el('button', { class: 'btn btn-sm', onclick: () => commit(() => { const g = find(n.id); g.node.actions = g.node.actions || []; g.node.actions.push(defaultStep('api', n)); }) }, '🔌 Send to my API'))));
    }
    if (n.type === 'button' && insideForm(n.id) && !steps.length) out.push(el('div', { class: 'note note-info' }, 'This button is inside a form, so it sends the form. Add steps only if it should do something else.'));
    if (n.type === 'input') out.push(el('p', { class: 'f-h', style: { margin: '0 0 10px' } }, 'For dropdowns and checkboxes: runs when the choice changes.'));
    steps.forEach((st, i) => out.push(stepCard(n, st, i)));
    if (!steps.length && !(n.type === 'button' && insideForm(n.id))) out.push(el('p', { class: 'f-h', style: { margin: '0 0 8px' } }, 'Nothing happens yet. Add a step:'));
    const add = el('select', { class: 'f-in' }, el('option', { value: '' }, '＋ Add a step…'), STEP_TYPES.filter(([v]) => v !== 'email' || n.type === 'form').map(([v, l]) => el('option', { value: v }, l)));
    add.addEventListener('change', () => { if (!add.value) return; const st = defaultStep(add.value, n); commit(() => { const g = find(n.id); g.node.actions = g.node.actions || []; g.node.actions.push(st); }); });
    out.push(add);
    return out;
  }
  async function sendTestEmail(n, st, out) {
    if (!String(st.key || '').trim()) { out.replaceChildren(el('div', { class: 'note note-bad' }, 'Paste your access key first.')); return; }
    const vals = {}, secret = [];
    walk(n.children, c => {
      if (c.type !== 'input') return;
      const p = c.props || {}, name = p.name || c.id;
      if (p.kind === 'password') { secret.push(name); return; }
      if (p.match || p.exclude) return;
      vals[name] = p.kind === 'email' ? 'test@example.com' : p.kind === 'number' ? 1 : p.kind === 'checkbox' ? true : 'Test ' + (p.label || name).toLowerCase();
    });
    out.replaceChildren(el('div', { class: 'note note-info' }, '⏳ Sending a test email…'));
    try {
      await NC.headless(S.project).sendEmail(st, vals, { form: vals, app: { name: S.project.name } }, secret);
      out.replaceChildren(el('div', { class: 'note note-ok' }, '✅ Sent! Check your inbox in a minute (and the spam folder the first time).'));
    } catch (e) {
      out.replaceChildren(el('div', { class: 'note note-bad' }, '❌ ' + (e.message || 'The test email could not be sent.')));
    }
  }
  function stepCard(n, st, i) {
    const b = k => objBind(n.id, x => x.actions && x.actions[i], k, 'step' + i);
    const label = (STEP_TYPES.find(x => x[0] === st.type) || [0, st.type])[1];
    const body = [];
    const apiOpts = [['', '— choose —']].concat(S.project.apis.map(a => [a.id, a.name + (a.kind === 'url' ? ' (' + (a.method || 'GET') + ')' : '')]));
    switch (st.type) {
      case 'go': {
        const pg = pageById(st.page);
        body.push(F('Page', inSelect(b('page'), S.project.pages.map(p => [p.id, p.name + '  ' + p.path]))));
        if (pg && /:/.test(pg.path)) body.push(F('Value for ' + pg.path.match(/:\w+/)[0], inText(b('param'), { data: n.id, ph: '{{item.id}}' }), 'Usually the id of the clicked item.'));
        break;
      }
      case 'api': {
        const a = apiById(st.api);
        body.push(F('Data source', inSelect(b('api'), apiOpts)));
        if (!a) body.push(el('button', { class: 'btn btn-sm', onclick: () => openApiEditor(null, { method: 'POST', forStep: { node: n.id, index: i } }) }, S.project.apis.length ? '＋ Connect a new API' : '＋ Connect an API'));
        if (a && a.kind === 'url' && (a.method || 'GET') === 'GET') body.push(el('div', { class: 'f-h' }, 'Tip: to save data, the data source usually uses POST, PUT or DELETE.'));
        body.push(F('Message when it works', inText(b('message'), { data: n.id, ph: 'Saved!' })));
        body.push(F('Then reload', inSelect(b('reload'), [['', '— nothing —']].concat(S.project.apis.map(x => [x.id, x.name])))));
        body.push(F('Keep the answer in memory', inSelect(b('saveTo'), [['', '— no —']].concat(S.project.variables.map(v => [v.name, '🧠 ' + v.name])))));
        break;
      }
      case 'email': {
        body.push(el('div', { class: 'note note-info' },
          el('b', {}, 'Free — no server needed. '), 'Answers are emailed to you by the free service Web3Forms:',
          el('ol', { class: 'steps-ol' },
            el('li', {}, 'Open ', el('a', { href: 'https://web3forms.com', target: '_blank', rel: 'noopener' }, 'web3forms.com'), '.'),
            el('li', {}, 'Type the email address where you want the answers, then press “Create Access Key”.'),
            el('li', {}, 'They email you a key. Paste it below.'))));
        const hint = el('div');
        const check = v => {
          v = String(v || '').trim();
          hint.replaceChildren(
            !v ? el('div', { class: 'f-h' }, 'Safe to put in your website: this key can only send emails to you, and keeps your address hidden.')
              : /@/.test(v) ? el('div', { class: 'note note-bad' }, 'That is an email address. Paste the access key from Web3Forms’ email instead (it looks like 1a2b3c4d-5e6f-…).')
              : !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? el('div', { class: 'note note-warn' }, 'This does not look like a Web3Forms key. It should look like 1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d.')
              : el('div', { class: 'f-h' }, '✓ Looks right. Press “Send a test email” to be sure.'));
        };
        const keyIn = inText(b('key'), { mono: true, ph: 'Paste your access key here' });
        keyIn.addEventListener('input', () => check(keyIn.value));
        check(st.key);
        body.push(F('Access key', keyIn), hint);
        body.push(F('Email subject', inText(b('subject'), { data: n.id, ph: 'New message from ' + ((S.project.theme || {}).title || S.project.name || 'your website') }), 'Optional. Use ⚡ to add what they typed, e.g. {{form.name}}.'));
        const out = el('div');
        body.push(el('button', { class: 'btn btn-sm btn-go', onclick: () => { const g = find(n.id); const live = g && g.node.actions && g.node.actions[i]; sendTestEmail(g ? g.node : n, live || st, out); } }, '▶ Send a test email'), out);
        break;
      }
      case 'refresh': body.push(F('Data source', inSelect(b('api'), apiOpts))); break;
      case 'setVar':
        body.push(F('Memory', inSelect(b('name'), [['', '— choose —']].concat(S.project.variables.map(v => [v.name, '🧠 ' + v.name])))));
        body.push(F('How', inSeg(b('mode'), [['set', 'Set to'], ['toggle', 'Flip yes/no'], ['clear', 'Clear']], { def: 'set' })));
        if (!st.mode || st.mode === 'set') body.push(F('Value', inText(b('value'), { data: n.id })));
        break;
      case 'toast':
        body.push(F('Message', inText(b('text'), { data: n.id })));
        body.push(F('', inSeg(b('kind'), [['success', '✅ Good'], ['info', 'ℹ Info'], ['error', '⛔ Problem']], { def: 'success' })));
        break;
      case 'confirm': body.push(F('Question', inText(b('text'), { data: n.id })), el('div', { class: 'f-h' }, 'If they press Cancel, the next steps do not run.')); break;
      case 'url': body.push(F('Link', inText(b('url'), { data: n.id })), inToggle(b('newTab'), 'Open in a new tab')); break;
      case 'login': body.push(el('div', { class: 'f-h' }, 'Sends this form’s fields to your login address (🔐 Login tab), saves the token and opens the “after login” page.')); if (!S.project.auth.enabled) body.push(el('div', { class: 'note note-warn' }, 'Login is turned off — turn it on in 🔐 Login.')); break;
      case 'signup': body.push(el('div', { class: 'f-h' }, 'Creates the account with this form’s fields, then logs the person in (or sends them to the login page).')); if (!S.project.auth.enabled) body.push(el('div', { class: 'note note-warn' }, 'Login is turned off — turn it on in 🔐 Login.')); break;
      case 'logout': body.push(el('div', { class: 'f-h' }, 'Removes the token and opens the “after logout” page.')); break;
      default: break;
    }
    const move = d => commit(() => { const g = find(n.id); const a = g.node.actions; const j = i + d; if (j < 0 || j >= a.length) return; const [x] = a.splice(i, 1); a.splice(j, 0, x); });
    return el('div', { class: 'step' },
      el('div', { class: 'step-h' }, el('span', { class: 'num' }, i + 1), el('span', { class: 'nm' }, label),
        el('button', { title: 'Earlier', onclick: () => move(-1) }, '↑'), el('button', { title: 'Later', onclick: () => move(1) }, '↓'),
        el('button', { title: 'Remove', onclick: () => commit(() => { find(n.id).node.actions.splice(i, 1); }) }, '✕')),
      body.length ? el('div', { class: 'step-b' }, body) : null);
  }

  /* ---------- style ---------- */
  function styleSection(n) {
    const id = n.id;
    return [
      F('Text color', inColor(ST(id, 'color'))),
      F('Background', inColor(ST(id, 'bg'))),
      F('Background image link', inText(ST(id, 'bgImage'), { data: id, ph: 'https://…' })),
      n.style && n.style.bgImage ? inToggle(ST(id, 'overlay'), 'Darken the image (for readable text)') : null,
      el('div', { class: 'f-two' }, F('Text size (px)', inNum(ST(id, 'fontSize'), { ph: 'auto' })), F('Weight', inSelect(ST(id, 'weight'), [['', 'Normal'], ['500', 'Medium'], ['600', 'Semi-bold'], ['800', 'Bold']]))),
      F('Text align', inSeg(ST(id, 'align'), [['', 'Auto'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']])),
      F('Inner space (padding)', inSize(ST(id, 'padding'))),
      el('div', { class: 'f-two' }, F('Space above', inNum(ST(id, 'mt'), { ph: '0' })), F('Space below', inNum(ST(id, 'mb'), { ph: '0' }))),
      F('Rounded corners', inSize(ST(id, 'radius'), [['', '–'], [0, '0'], [8, 'S'], [14, 'M'], [24, 'L'], [999, '◯']])),
      F('Shadow', inSeg(ST(id, 'shadow'), [['', 'None'], ['s', 'Soft'], ['m', 'Medium'], ['l', 'Strong']])),
      inToggle(ST(id, 'border'), 'Border line'),
      el('div', { class: 'f-two' }, F('Width', inText(ST(id, 'width'), { ph: 'auto, full, 50%, 300' })), F('Max width (px)', inNum(ST(id, 'maxWidth'), { ph: 'none' }))),
      inToggle(ST(id, 'center'), 'Center it horizontally'),
      F('Min. height (px)', inNum(ST(id, 'minHeight'), { ph: 'auto' })),
      el('div', { class: 'p-group' }, 'Phones & computers'),
      inToggle(ST(id, 'hideMobile'), '📱 Hide on phones'),
      inToggle(ST(id, 'hideDesktop'), '🖥 Hide on computers'),
      F('Custom CSS (advanced)', inText(ST(id, 'css'), { mono: true, ph: 'e.g. letter-spacing: 2px' })),
      el('button', { class: 'btn btn-sm btn-ghost', onclick: () => commit(() => { const g = find(id); if (g) g.node.style = {}; }) }, '↺ Reset style')
    ];
  }

  /* ================= API editor ================= */
  function trimSample(v, d) {
    d = d || 0;
    if (d > 7) return null;
    if (Array.isArray(v)) return v.slice(0, 8).map(x => trimSample(x, d + 1));
    if (isObj(v)) { const o = {}; let i = 0; for (const k in v) { if (i++ > 60) break; o[k] = trimSample(v[k], d + 1); } return o; }
    if (typeof v === 'string' && v.length > 500) return v.slice(0, 500) + '…';
    return v;
  }
  function countOf(data) { const arr = NC.findArrays(data).find(x => x.objects); return arr ? arr.length : null; }
  function tokensOf(a) {
    const set = new Set();
    String((a.url || '') + ' ' + (a.body || '') + ' ' + (a.headers || []).map(h => h.value).join(' ')).replace(/\{\{\s*([\s\S]+?)\s*\}\}/g, (m, e) => { set.add(e.split('|')[0].trim()); return m; });
    return Array.from(set).filter(t => !/^(item|form|result)\b/.test(t));
  }
  async function testApi(a, extraBody) {
    const proj = Object.assign({}, deep(S.project), {});
    proj.apis = proj.apis.filter(x => x.id !== a.id).concat([deep(a)]);
    const app = NC.headless(proj);
    const scope = app.scope();
    for (const [k, v] of Object.entries(a.testValues || {})) {
      const parts = k.split('.'); let o = scope;
      for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] = isObj(o[parts[i]]) ? Object.assign({}, o[parts[i]]) : {}; o = o[parts[i]]; }
      o[parts[parts.length - 1]] = v;
    }
    const t0 = performance.now();
    try {
      const data = await app.request(proj.apis[proj.apis.length - 1], scope, extraBody);
      return { ok: true, data, ms: Math.round(performance.now() - t0) };
    } catch (e) { return { ok: false, error: e.message, status: e.status, data: e.data, ms: Math.round(performance.now() - t0) }; }
  }
  async function refreshMissingSamples() {
    for (const a of S.project.apis) {
      if (a.kind !== 'url' || a.sample !== undefined || (a.method || 'GET') !== 'GET' || !a.url) continue;
      const r = await testApi(a);
      if (r.ok && S.project.apis.includes(a)) { a.sample = trimSample(r.data); a.sampleCount = countOf(r.data); a.sampleAt = Date.now(); saveNow(); renderCanvas(); if (S.sel) renderRight(true); if (S.tab === 'data') renderLeft(); }
    }
  }
  function openModal(title, body, footer, o) {
    o = o || {};
    const bg = el('div', { class: 'modal-bg' });
    const close = () => { bg.remove(); document.removeEventListener('keydown', esc); if (o.onClose) o.onClose(); };
    const esc = e => { if (e.key === 'Escape' && o.closable !== false) close(); };
    const m = el('div', { class: 'modal' + (o.wide ? ' wide' : '') },
      el('div', { class: 'modal-h' }, el('h3', {}, title), o.closable !== false ? el('button', { class: 'btn btn-ghost btn-icon', onclick: close }, '✕') : null),
      el('div', { class: 'modal-b' }, body), footer ? el('div', { class: 'modal-f' }, typeof footer === 'function' ? footer(close) : footer) : null);
    bg.append(m);
    bg.addEventListener('mousedown', e => { if (e.target === bg && o.closable !== false) close(); });
    document.addEventListener('keydown', esc);
    document.body.append(bg);
    return close;
  }
  function openApiEditor(apiId, opts) {
    opts = opts || {};
    const existing = apiId && apiById(apiId);
    const d = existing ? deep(existing) : newApi({ method: opts.method || 'GET' });
    d.testValues = d.testValues || {};
    d.headers = d.headers || [];
    const body = el('div');
    const res = el('div', { class: 'test-res' });
    let lastData = existing ? existing.sample : undefined;
    let closeFn = null;
    const v = (k, o) => inText({ get: () => d[k], set: x => { d[k] = x; if (k === 'url' || k === 'body') drawTokens(); } }, o);
    const tokBox = el('div');
    const drawTokens = () => {
      const toks = tokensOf(d);
      tokBox.replaceChildren();
      if (!toks.length || d.kind === 'static') return;
      tokBox.append(el('div', { class: 'p-group' }, 'Example values for testing'), el('div', { class: 'f-h', style: { marginBottom: '6px' } }, 'Your address uses live values. Type examples so the test can run:'));
      toks.forEach(t => tokBox.append(F(t, inText({ get: () => d.testValues[t], set: x => { d.testValues[t] = x; } }, { ph: t.startsWith('params.') ? 'e.g. 1' : 'leave empty or type a value' }))));
    };
    const draw = () => {
      body.replaceChildren(
        F('Name', v('name', { ph: 'e.g. Products, Jobs, Users' })),
        F('Where does the data come from?', inSeg({ get: () => d.kind, set: x => { d.kind = x; draw(); } }, [['url', '🔌 An API address'], ['static', '📋 Sample data I type in']], { def: 'url' })));
      if (d.kind === 'static') {
        if (!d.staticData) d.staticData = JSON.stringify([{ id: 1, title: 'First item', description: 'Hello' }, { id: 2, title: 'Second item', description: 'World' }], null, 2);
        body.append(F('Sample data (JSON)', v('staticData', { multi: true, rows: 12, mono: true }), 'A list of items in [ ] — great for building before your real API is ready.'));
      } else {
        body.append(el('div', { style: { display: 'grid', gridTemplateColumns: '110px 1fr', gap: '8px' } },
          F('Method', inSelect({ get: () => d.method, set: x => { d.method = x; draw(); } }, [['GET', 'GET (read)'], ['POST', 'POST (create)'], ['PUT', 'PUT (update)'], ['PATCH', 'PATCH (change)'], ['DELETE', 'DELETE (remove)']])),
          F('Address (URL)', el('div', { class: 'f-withdata' }, (() => { const i = v('url', { mono: true, ph: 'https://api.example.com/items   or   /items' }); return i; })(),
            el('button', { class: 'f-data', type: 'button', title: 'Insert a live value (memory, page address, user)', onclick: e => { openPicker(e.currentTarget, body.querySelector('input.mono'), S.sel); } }, '⚡')))));
        body.append(el('div', { class: 'f-h', style: { marginTop: '-6px', marginBottom: '10px' } }, 'Use live values in the address, e.g. ', el('span', { class: 'mono' }, '/products/{{params.id}}'), ' or ', el('span', { class: 'mono' }, '/search?q={{state.search}}'), '. They update automatically.'));
        if (d.method !== 'GET') body.append(F('Body (JSON, optional)', v('body', { multi: true, rows: 4, mono: true, ph: '{ "title": "{{form.title}}" }' }), 'Leave empty to send the form’s fields automatically.'));
        if (d.method === 'GET') body.append(inToggle({ get: () => d.autoLoad, set: x => { d.autoLoad = x; } }, 'Load automatically when a page uses it', { def: true }));
        else body.append(el('div', { class: 'note note-info' }, 'This one sends data, so it only runs when a button or form step uses it (🔌 Send data to an API) — never by itself when a page opens.'));
        body.append(inToggle({ get: () => d.sendToken, set: x => { d.sendToken = x; } }, 'Send the login token (for logged-in-only APIs)', { def: true }));
        body.append(inToggle({ get: () => d.useKey, set: x => { d.useKey = x; } }, 'Send the backend API key (🔌 Data › Your backend)', { def: true }));
        const hdrs = el('div');
        const drawH = () => {
          hdrs.replaceChildren(...d.headers.map((h, i) => el('div', { class: 'kv-row' }, inText({ get: () => h.key, set: x => { h.key = x; } }, { ph: 'Header name', mono: true }), inText({ get: () => h.value, set: x => { h.value = x; } }, { ph: 'Value', mono: true }), el('button', { class: 'btn btn-sm btn-ghost', onclick: () => { d.headers.splice(i, 1); drawH(); } }, '✕'))),
            el('button', { class: 'btn btn-sm', onclick: () => { d.headers.push({ key: '', value: '' }); drawH(); } }, '＋ Add header'));
        };
        drawH();
        body.append(details('Extra headers (advanced)', [hdrs]));
        body.append(tokBox);
        drawTokens();
      }
      body.append(el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '14px' } }, el('button', { class: 'btn btn-go', onclick: runTest }, '▶ Test now'), el('span', { class: 'f-h' }, d.kind === 'url' && d.method !== 'GET' ? 'Careful: testing sends a real ' + d.method + ' request.' : 'See what your API answers.')), res);
    };
    const runTest = async () => {
      res.replaceChildren(el('div', { class: 'note note-info' }, '⏳ Asking the server…'));
      const r = await testApi(d);
      if (!r.ok) {
        res.replaceChildren(el('div', { class: 'note note-bad' }, '❌ ' + r.error + (r.status ? ' (status ' + r.status + ')' : '')), r.data != null ? el('pre', { class: 'json' }, short(typeof r.data === 'string' ? r.data : JSON.stringify(r.data, null, 2), 3000)) : null);
        return;
      }
      lastData = trimSample(r.data);
      d.sampleCount = countOf(r.data);
      const arrays = NC.findArrays(r.data);
      const arr = arrays.find(x => x.objects);
      const first = arr ? NC.toList(r.data, arr.path)[0] : r.data;
      res.replaceChildren(
        el('div', { class: 'note note-ok' }, '✅ It works! (' + r.ms + ' ms) ', arr ? 'Found a list of ' + arr.length + ' items' + (arr.path ? ' in “' + arr.path + '”' : '') + '.' : 'Got one record.'),
        isObj(first) ? el('div', { class: 'chips', style: { margin: '6px 0' } }, Object.keys(first).slice(0, 24).map(k => el('span', { class: 'chip' }, k))) : null,
        el('pre', { class: 'json' }, short(JSON.stringify(r.data, null, 2), 5000)));
    };
    const save = (thenAdd) => {
      if (!d.name) d.name = d.kind === 'static' ? 'Sample data' : (d.url.replace(/^https?:\/\//, '').split(/[/?]/).filter(Boolean).slice(-1)[0] || 'Data');
      if (d.kind === 'static' && NC.parseStatic(d.staticData).__invalid) { toast('The sample data is not valid JSON. Check the commas and quotes.', 'bad'); return; }
      if (d.kind === 'url' && !d.url) { toast('Please type the API address.', 'bad'); return; }
      if (!d.key) d.key = uniqueKey(d.name, d.id);
      if (lastData !== undefined && d.kind === 'url') { d.sample = lastData; d.sampleAt = Date.now(); }
      if (d.kind === 'static') delete d.sample;
      commit(p => {
        const i = p.apis.findIndex(x => x.id === d.id);
        if (i > -1) p.apis[i] = d; else p.apis.push(d);
        if (opts.bindTo) { const g = find(opts.bindTo); if (g) { g.node.props.source = d.id; const arr = NC.findArrays(apiSample(d)).find(x => x.objects); g.node.props.path = arr ? arr.path : ''; } }
        if (opts.forStep) { const g = find(opts.forStep.node); const st = g && (g.node.actions || [])[opts.forStep.index]; if (st && st.type === 'api' && !apiById(st.api)) st.api = d.id; }
      });
      closeFn();
      if (thenAdd && d.kind === 'url' && d.method !== 'GET') thenAdd = null;
      if (thenAdd) addApiBlock(d.id, thenAdd);
      else if (opts.forStep) toast('✅ Connected. This step now sends to “' + d.name + '”.', 'ok');
      else toast('✅ Saved “' + d.name + '”.' + (d.kind === 'url' && d.method !== 'GET' ? ' To use it, add the step “🔌 Send data to an API” to a button or form.' : ' Drag it from 🔌 Data onto the page.'), 'ok');
      if (S.tab !== 'data' && !opts.bindTo && !opts.forStep && !thenAdd) setTab('data');
      if (d.kind === 'url' && d.sample === undefined && d.method === 'GET') refreshMissingSamples();
    };
    draw();
    closeFn = openModal(existing ? 'Data source: ' + existing.name : 'Connect an API', body, close => [
      existing ? el('button', { class: 'btn btn-danger left', onclick: () => { if (!confirm('Delete the data source “' + existing.name + '”? Lists using it will be empty. (Ctrl+Z can undo.)')) return; commit(p => { p.apis = p.apis.filter(x => x.id !== existing.id); }); close(); } }, '🗑 Delete') : null,
      el('button', { class: 'btn', onclick: close }, 'Cancel'),
      !opts.bindTo && !opts.forStep ? el('button', { class: 'btn', onclick: () => save('table') }, 'Save + add table') : null,
      !opts.bindTo && !opts.forStep ? el('button', { class: 'btn', onclick: () => save('cards') }, 'Save + add cards') : null,
      el('button', { class: 'btn btn-primary', onclick: () => save() }, 'Save')
    ], { wide: true });
  }

  /* ================= preview & publish ================= */
  function setMode(m) {
    if (m === S.mode) return;
    closePicker();
    S.mode = m;
    document.body.classList.toggle('previewing', m === 'preview');
    if (m === 'preview') {
      if (editApp) { editApp.destroy(); editApp = null; }
      $('#overlay').replaceChildren();
      const pg = currentPage();
      const startPath = /:/.test(pg.path) ? '/' : pg.path;
      liveApp = NC.mount($('#canvasRoot'), deep(S.project), { mode: 'live', router: 'memory', startPath, scrollEl: $('#canvasScroll'), onNavigate: path => { const a = $('#canvasBar input'); if (a) a.value = path; }, onRender: app => { requestAnimationFrame(fitFrame); const a = $('#canvasBar input'); if (a && document.activeElement !== a) a.value = app.currentPath(); } });
    } else {
      if (liveApp) { liveApp.destroy(); liveApp = null; }
      document.querySelectorAll('.nb-toasts').forEach(t => t.remove());
      renderCanvas();
    }
    renderAll(true);
  }
  function exportProject() {
    const p = deep(S.project);
    (p.apis || []).forEach(a => { delete a.sample; delete a.sampleAt; delete a.sampleCount; delete a.testValues; });
    if (p.auth) delete p.auth.sampleUser;
    return p;
  }
  function escHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function buildSite() {
    const p = exportProject();
    const t = p.theme || {};
    const json = JSON.stringify(p).replace(/</g, '\\u003c');
    const fav = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">' + (t.favicon || '🌐') + '</text></svg>');
    const runtime = createNoCodeRuntime.toString();
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + escHtml(t.title || p.name) + '</title>\n<meta name="description" content="' + escHtml(t.title || p.name) + '">\n<meta name="generator" content="NoCode Studio">\n<link rel="icon" href="' + fav + '">\n<style>html,body{margin:0;min-height:100%;background:' + escHtml(t.bg || '#fff') + '}#app{min-height:100vh;display:flex;flex-direction:column}#app>.nb-app{flex:1}</style>\n</head>\n<body>\n<div id="app"></div>\n<noscript>Please turn on JavaScript to use this website.</noscript>\n<script>\nvar NoCode = (' + runtime + ')();\nNoCode.mount(document.getElementById("app"), ' + json + ', { mode: "live" });\n</' + 'script>\n</body>\n</html>\n';
  }
  function download(name, text, type) {
    const blob = new Blob([text], { type: type || 'text/html' });
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function openInTab() {
    const url = URL.createObjectURL(new Blob([buildSite()], { type: 'text/html' }));
    window.open(url, '_blank');
  }
  function publish() {
    const p = S.project;
    const warns = [];
    if (p.auth.enabled && p.auth.mode !== 'api') warns.push(['warn', '🧪 Login is in demo mode: accounts are stored only in each visitor’s browser. Connect your server in 🔐 Login before real people sign up.']);
    if (p.backend.apiKey) warns.push(['warn', '🔑 Your API key is inside the website and visitors can see it. Make sure it is a public (browser) key.']);
    if (p.apis.some(a => a.kind === 'static')) warns.push(['info', '📋 Some data is sample data you typed in. Replace it with your real API when it is ready.']);
    if (p.pages.some(pg => pg.access === 'loggedIn') && !p.auth.enabled) warns.push(['warn', '🔒 Some pages are for logged-in visitors, but login is turned off.']);
    const file = (slugify(p.name) || 'website') + '.html';
    openModal('🚀 Publish your website', el('div', {},
      el('p', { style: { marginTop: 0 } }, 'Your whole website — every page, the data connections and the login system — is packed into ', el('b', {}, 'one file'), '. No installs, no build step.'),
      el('div', { class: 'card-box' }, el('ol', { class: 'steps-list', style: { margin: 0 } },
        el('li', {}, el('b', {}, 'Download'), ' the file below.'),
        el('li', {}, 'Rename it to ', el('span', { class: 'mono' }, 'index.html'), ' and upload it to any web host — for example a free static host like Netlify Drop or GitHub Pages, or the ', el('span', { class: 'mono' }, 'public_html'), ' folder of your hosting.'),
        el('li', {}, 'Share your link. Done!'))),
      warns.map(([k, w]) => el('div', { class: 'note note-' + k }, w)),
      el('div', { class: 'f-h' }, p.pages.length + ' pages · ' + p.apis.length + ' data sources · login ' + (p.auth.enabled ? 'on (' + (p.auth.mode === 'api' ? 'your server' : 'demo') + ')' : 'off'))
    ), close => [
      el('button', { class: 'btn left', onclick: () => download((slugify(p.name) || 'website') + '.nocode.json', JSON.stringify(S.project, null, 1), 'application/json') }, '💾 Backup project file'),
      el('button', { class: 'btn', onclick: openInTab }, '↗ Open in a new tab'),
      el('button', { class: 'btn btn-primary', onclick: () => { download(file, buildSite()); toast('⬇ Downloaded ' + file, 'ok'); close(); } }, '⬇ Download website')
    ]);
  }
  function importProject() {
    const inp = el('input', { type: 'file', accept: '.json,application/json' });
    inp.addEventListener('change', () => {
      const f = inp.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const p = JSON.parse(r.result);
          if (!p || !Array.isArray(p.pages)) throw new Error('not a project');
          p.id = 'p' + Date.now().toString(36);
          p.name = (p.name || 'Imported website');
          openProject(p);
          document.querySelectorAll('.modal-bg').forEach(m => m.remove());
          toast('✅ Opened “' + p.name + '”', 'ok');
        } catch (e) { toast('That file is not a NoCode Studio project.', 'bad'); }
      };
      r.readAsText(f);
    });
    inp.click();
  }

  /* ================= welcome screen & menu ================= */
  function welcome(firstRun) {
    const recent = listProjects();
    let closeFn;
    const body = el('div', {},
      el('div', { class: 'welcome-hero' }, el('div', { style: { fontSize: '38px' } }, '◆'), el('h2', {}, firstRun ? 'Build a real website — no coding' : 'What do you want to build?'),
        el('p', {}, 'Pages, live data from your APIs, login and sign-up — all by clicking and dragging.')),
      el('div', { class: 'p-group' }, 'Start from a template'),
      el('div', { class: 'tpl-grid' }, TEMPLATES.map(t => el('button', { class: 'tpl', onclick: () => { openProject(t.make()); closeFn(); toast('✨ “' + t.name + '” is ready. Click anything to change it.', 'ok'); } }, el('div', { class: 'em' }, t.icon), el('b', {}, t.name), el('small', {}, t.desc)))),
      recent.length ? el('div', { class: 'p-group' }, 'Your websites') : null,
      recent.map(r => el('div', { class: 'recent' }, el('span', {}, '🌐'), el('b', {}, r.name), el('span', { class: 'f-h' }, new Date(r.updated).toLocaleString()),
        el('button', { class: 'btn btn-sm', onclick: () => { const p = LS.get(PKEY(r.id)); if (p) { openProject(p); closeFn(); } else toast('Could not open that website.', 'bad'); } }, 'Open'),
        el('button', { class: 'btn btn-sm btn-ghost btn-danger', title: 'Delete', onclick: () => {
          if (!confirm('Delete “' + r.name + '” forever? This cannot be undone. (Tip: download a backup first from ⋯ › Download project file.)')) return;
          LS.del(PKEY(r.id)); LS.set('ncs_index', (LS.get('ncs_index') || []).filter(x => x.id !== r.id));
          closeFn(); if (S.project && S.project.id === r.id) { S.project = null; openProject(TEMPLATES[3].make()); } welcome();
        } }, '🗑'))));
    closeFn = openModal(firstRun ? 'Welcome to NoCode Studio' : 'Your websites', body, close => [el('button', { class: 'btn left', onclick: importProject }, '📂 Open a project file…'), S.project ? el('button', { class: 'btn', onclick: close }, 'Close') : null], { wide: true, closable: !!S.project });
  }
  function showMenu(anchor) {
    document.querySelectorAll('.menu').forEach(m => m.remove());
    const item = (icon, label, fn) => el('button', { onclick: () => { m.remove(); fn(); } }, el('span', {}, icon), label);
    const m = el('div', { class: 'menu' },
      item('🗂', 'My websites & templates', () => welcome()),
      item('💾', 'Download project file (backup)', () => download((slugify(S.project.name) || 'website') + '.nocode.json', JSON.stringify(S.project, null, 1), 'application/json')),
      item('📂', 'Open a project file…', importProject),
      el('hr'),
      item('↗', 'Open the website in a new tab', openInTab),
      item('🚀', 'Publish…', publish),
      el('hr'),
      item('?', 'How it works', () => setTab('help')));
    document.body.append(m);
    const r = anchor.getBoundingClientRect();
    Object.assign(m.style, { top: (r.bottom + 6) + 'px', left: Math.max(8, r.right - 230) + 'px' });
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!e.target.closest('.menu')) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
  }

  /* ================= keyboard ================= */
  function onKey(e) {
    if (!S.project) return;
    const a = document.activeElement;
    const typing = a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName));
    const mod = e.ctrlKey || e.metaKey;
    if (document.querySelector('.modal-bg')) return;
    if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return; }
    if (typing || S.mode !== 'edit') return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); removeNode(S.sel); }
    else if (mod && e.key.toLowerCase() === 'd' && S.sel) { e.preventDefault(); duplicate(S.sel); }
    else if (mod && e.key.toLowerCase() === 'c' && S.sel) { const f = find(S.sel); if (f) { S.clip = deep(f.node); toast('Copied'); } }
    else if (mod && e.key.toLowerCase() === 'v' && S.clip) { e.preventDefault(); pasteNode(); }
    else if (e.key === 'Escape') select(null);
  }

  /* ================= start ================= */
  function init() {
    bindCanvas();
    document.addEventListener('keydown', onKey);
    $('#rail').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); });
    $('#devices').addEventListener('click', e => { const b = e.target.closest('button[data-dev]'); if (!b) return; S.device = b.dataset.dev; fitFrame(); updateTop(); renderCanvasBar(); requestAnimationFrame(drawOverlay); });
    $('#undoBtn').addEventListener('click', undo);
    $('#redoBtn').addEventListener('click', redo);
    $('#previewBtn').addEventListener('click', () => setMode(S.mode === 'preview' ? 'edit' : 'preview'));
    $('#publishBtn').addEventListener('click', publish);
    $('#menuBtn').addEventListener('click', e => showMenu(e.currentTarget));
    $('#logoBtn').addEventListener('click', () => welcome());
    $('#pageSwitch').addEventListener('change', e => openPage(e.target.value));
    $('#projName').addEventListener('input', e => commit(p => { p.name = e.target.value; }, 'projname'));
    $('#canvasScroll').addEventListener('click', e => { if (S.mode === 'edit' && (e.target.id === 'canvasScroll')) select(null); });
    window.addEventListener('beforeunload', saveNow);
    const last = LS.get('ncs_last');
    const p = last && LS.get(PKEY(last));
    if (p) openProject(p);
    else { openProject(TEMPLATES.find(t => t.key === 'blank').make()); welcome(true); }
  }
  init();
  window.NoCodeStudio = { S, find, commit, buildSite, setMode, openProject, TEMPLATES };
})();
