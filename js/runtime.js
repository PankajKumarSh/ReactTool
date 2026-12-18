/* NoCode Studio — runtime engine.
 *
 * Turns a project (pages, blocks, data sources, login settings) into a working website.
 * The same engine draws the editor canvas, runs the preview, and powers exported sites.
 *
 * Everything lives inside ONE factory function with no outside references, so the
 * exporter can copy it into a published file with createNoCodeRuntime.toString().
 * Rule for this file: never write the closing script tag sequence anywhere in it.
 */
function createNoCodeRuntime() {
  'use strict';

  /* ================= small helpers ================= */
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const px = v => (v === '' || v == null) ? '' : (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v)) ? v + 'px' : String(v));
  const slug = s => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const truthy = v => !(v === false || v == null || v === '' || v === 0 || v === 'false' || v === '0');
  const strOf = v => v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));

  function h(tag, cls, attrs) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    return el;
  }
  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function getPath(obj, path) {
    if (path == null || path === '') return obj;
    const parts = String(path).replace(/\[(\w+)\]/g, '.$1').split('.').filter(Boolean);
    let cur = obj;
    for (const p of parts) { if (cur == null) return undefined; cur = cur[p]; }
    return cur;
  }
  function toDate(v) {
    if (v == null || v === '') return null;
    const d = new Date(typeof v === 'number' && v < 1e11 ? v * 1000 : v);
    return isNaN(d) ? null : d;
  }
  function cmp(a, b) {
    const na = +a, nb = +b;
    if (a !== '' && b !== '' && !isNaN(na) && !isNaN(nb)) return na - nb;
    return strOf(a).localeCompare(strOf(b), undefined, { numeric: true, sensitivity: 'base' });
  }
  function hashish(s) { // demo-mode only, NOT real security
    let x = 5381; s = String(s || '');
    for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0;
    return 'h' + (x >>> 0).toString(36) + s.length;
  }

  /* storage that never throws (file:// pages and sandboxed frames may refuse it) */
  const store = (() => {
    const mem = {};
    function pick(kind) { try { const s = window[kind]; s.setItem('__nc', '1'); s.removeItem('__nc'); return s; } catch (e) { return null; } }
    const wrap = s => ({
      get(k) { try { const v = s ? s.getItem(k) : mem[k]; return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
      set(k, v) { const t = JSON.stringify(v); try { if (s) s.setItem(k, t); else mem[k] = t; } catch (e) { mem[k] = t; } },
      del(k) { try { if (s) s.removeItem(k); else delete mem[k]; } catch (e) { /* ignore */ } }
    });
    return { local: wrap(pick('localStorage')), session: wrap(pick('sessionStorage')) };
  })();

  /* ================= {{ placeholders }} ================= */
  const FILTERS = {
    upper: v => strOf(v).toUpperCase(),
    lower: v => strOf(v).toLowerCase(),
    capitalize: v => strOf(v).replace(/\b\w/g, c => c.toUpperCase()),
    number: v => (v === '' || v == null || isNaN(+v)) ? v : (+v).toLocaleString(),
    money: (v, a, ctx) => {
      const n = +v;
      if (v === '' || v == null || isNaN(n)) return v;
      try { return n.toLocaleString(undefined, { style: 'currency', currency: a || ctx.currency || 'INR', maximumFractionDigits: 2 }); }
      catch (e) { return n.toFixed(2); }
    },
    date: v => { const d = toDate(v); return d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : v; },
    datetime: v => { const d = toDate(v); return d ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : v; },
    count: v => Array.isArray(v) ? v.length : (isObj(v) ? Object.keys(v).length : (v ? strOf(v).length : 0)),
    truncate: (v, a) => { const s = strOf(v); const n = +a || 80; return s.length > n ? s.slice(0, n).trimEnd() + '…' : s; },
    default: (v, a) => (v == null || v === '') ? a : v,
    json: v => JSON.stringify(v, null, 2),
    first: v => Array.isArray(v) ? v[0] : v,
    join: (v, a) => Array.isArray(v) ? v.join(a == null ? ', ' : a) : v,
    round: (v, a) => isNaN(+v) ? v : (+v).toFixed(+a || 0)
  };
  function literal(s) {
    if (/^(['"]).*\1$/.test(s)) return { ok: true, v: s.slice(1, -1) };
    if (/^-?\d+(\.\d+)?$/.test(s)) return { ok: true, v: +s };
    if (s === 'true' || s === 'false') return { ok: true, v: s === 'true' };
    return { ok: false };
  }
  function evalExpr(expr, scope, ctx) {
    const parts = String(expr).split(/(?<!\|)\|(?!\|)/);
    const head = parts.shift().trim();
    let val;
    for (const alt of head.split('||')) {
      const a = alt.trim();
      const lit = literal(a);
      val = lit.ok ? lit.v : getPath(scope, a);
      if (val != null && val !== '') break;
    }
    for (const f of parts) {
      const m = f.trim().match(/^(\w+)(?:\s*:\s*([\s\S]*))?$/);
      if (!m || !FILTERS[m[1]]) continue;
      let arg = m[2];
      if (arg != null) { const lit = literal(arg.trim()); arg = lit.ok ? lit.v : arg.trim(); }
      val = FILTERS[m[1]](val, arg, ctx || {});
    }
    return val;
  }
  const TOKEN = /\{\{\s*([\s\S]+?)\s*\}\}/g;
  const hasTokens = s => typeof s === 'string' && s.indexOf('{{') !== -1;
  function fill(str, scope, ctx) {
    if (!hasTokens(str)) return str == null ? '' : String(str);
    return String(str).replace(TOKEN, (m, expr) => {
      const v = evalExpr(expr, scope, ctx);
      if (v == null || v === '') return ctx && ctx.placeholders ? '‹' + expr.split('|')[0].trim().split('.').pop() + '›' : '';
      return strOf(v);
    });
  }
  function fillHtml(str, scope, ctx) {
    if (!hasTokens(str)) return str == null ? '' : String(str);
    return String(str).replace(TOKEN, (m, expr) => escHtml(strOf(evalExpr(expr, scope, ctx))));
  }
  /* like fill(), but "{{x}}" alone keeps the raw value (list, object, number) */
  function value(str, scope, ctx) {
    if (typeof str !== 'string') return str;
    const m = str.match(/^\s*\{\{\s*([\s\S]+?)\s*\}\}\s*$/);
    if (m) return evalExpr(m[1], scope, ctx);
    return fill(str, scope, ctx);
  }
  function fillJson(text, scope, ctx) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) {
      const t = fill(text, scope, ctx);
      try { return JSON.parse(t); } catch (e2) { return t; }
    }
    const walk = v => Array.isArray(v) ? v.map(walk) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : (typeof v === 'string' ? value(v, scope, ctx) : v);
    return walk(parsed);
  }

  /* ================= conditions ================= */
  const EMPTY = v => v == null || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
  function test(rule, scope, ctx) {
    if (!rule || (!rule.op && !rule.left)) return true;
    const L = value(rule.left == null ? '' : rule.left, scope, ctx);
    const R = value(rule.right == null ? '' : rule.right, scope, ctx);
    const ls = strOf(L).toLowerCase(), rs = strOf(R).toLowerCase();
    switch (rule.op || 'equals') {
      case 'equals': return ls === rs;
      case 'notEquals': return ls !== rs;
      case 'contains': return ls.includes(rs);
      case 'notContains': return !ls.includes(rs);
      case 'greater': return cmp(L, R) > 0;
      case 'less': return cmp(L, R) < 0;
      case 'isEmpty': return EMPTY(L);
      case 'notEmpty': return !EMPTY(L);
      case 'isTrue': return truthy(L);
      case 'isFalse': return !truthy(L);
      default: return true;
    }
  }

  /* ================= data helpers ================= */
  function firstArray(o, depth) {
    let fallback = null;
    for (const k in o) if (Array.isArray(o[k])) { if (isObj(o[k][0])) return o[k]; fallback = fallback || o[k]; }
    if (depth > 1) for (const k in o) if (isObj(o[k])) { const r = firstArray(o[k], depth - 1); if (r) return r; }
    return fallback;
  }
  function toList(raw, path) {
    const v = path ? getPath(raw, path) : raw;
    if (Array.isArray(v)) return v;
    if (!path && isObj(v)) { const arr = firstArray(v, 2); return arr || [v]; }
    return isObj(v) ? [v] : [];
  }
  function findArrays(data, prefix, depth, out) {
    out = out || []; prefix = prefix || ''; depth = depth == null ? 3 : depth;
    if (Array.isArray(data)) { out.push({ path: prefix, length: data.length, objects: isObj(data[0]) }); return out; }
    if (isObj(data) && depth > 0) for (const k in data) findArrays(data[k], prefix ? prefix + '.' + k : k, depth - 1, out);
    return out;
  }
  const TOKEN_KEYS = ['token', 'accessToken', 'access_token', 'jwt', 'idToken', 'id_token', 'authToken', 'auth_token', 'bearerToken'];
  const REFRESH_KEYS = ['refreshToken', 'refresh_token'];
  function findDeep(obj, keys, depth) {
    depth = depth == null ? 3 : depth;
    if (!isObj(obj)) return undefined;
    for (const k of keys) if (typeof obj[k] === 'string' && obj[k]) return obj[k];
    if (depth > 0) for (const k in obj) if (isObj(obj[k])) { const r = findDeep(obj[k], keys, depth - 1); if (r) return r; }
    return undefined;
  }
  function stripTokens(o) {
    if (!isObj(o)) return {};
    const c = {};
    for (const k in o) if (!TOKEN_KEYS.includes(k) && !REFRESH_KEYS.includes(k) && !/expire|token_type/i.test(k)) c[k] = o[k];
    return c;
  }
  function findUser(raw) {
    if (!isObj(raw)) return {};
    for (const p of ['user', 'data.user', 'profile', 'account', 'data.profile', 'result.user']) {
      const v = getPath(raw, p); if (isObj(v)) return v;
    }
    if (isObj(raw.data) && !Array.isArray(raw.data)) { const d = stripTokens(raw.data); if (Object.keys(d).length) return d; }
    return stripTokens(raw);
  }
  function niceUser(u) {
    u = isObj(u) ? Object.assign({}, u) : {};
    if (!u.name) u.name = [u.firstName || u.first_name, u.lastName || u.last_name].filter(Boolean).join(' ') || u.fullName || u.username || (u.email ? String(u.email).split('@')[0] : '') || 'there';
    return u;
  }
  const EMAIL_URL = 'https://api.web3forms.com/submit';
  function jwtExp(token) {
    try {
      const part = String(token).split('.')[1];
      if (!part) return null;
      const json = JSON.parse(decodeURIComponent(escape(atob(part.replace(/-/g, '+').replace(/_/g, '/')))));
      return typeof json.exp === 'number' ? json.exp : null;
    } catch (e) { return null; }
  }
  function errorText(data) {
    if (typeof data === 'string') return data.length < 220 && !/^\s*</.test(data) ? data : '';
    if (!isObj(data)) return '';
    const pick = v => typeof v === 'string' ? v : (isObj(v) && typeof v.message === 'string' ? v.message : '');
    if (pick(data.message)) return pick(data.message);
    if (isObj(data.body) && pick(data.body.message)) return pick(data.body.message);
    if (pick(data.error)) return pick(data.error);
    if (Array.isArray(data.errors) && data.errors.length) return pick(data.errors[0]) || strOf(data.errors[0]);
    if (isObj(data.errors)) { const f = Object.values(data.errors)[0]; return Array.isArray(f) ? strOf(f[0]) : strOf(f); }
    return pick(data.detail) || pick(data.msg) || pick(data.title) || '';
  }
  const jsonCache = new Map();
  function parseStatic(text) {
    if (jsonCache.has(text)) return jsonCache.get(text);
    let v;
    try { v = JSON.parse(text || 'null'); } catch (e) { v = { __invalid: true }; }
    if (jsonCache.size > 50) jsonCache.clear();
    jsonCache.set(text, v);
    return v;
  }

  /* ================= toasts ================= */
  function toast(msg, kind) {
    if (!msg) return;
    let c = document.querySelector('.nb-toasts');
    if (!c) { c = h('div', 'nb-toasts'); document.body.appendChild(c); }
    const t = h('div', 'nb-toast nb-toast-' + (kind || 'info'), { text: msg, role: 'status' });
    c.appendChild(t);
    setTimeout(() => { t.classList.add('nb-out'); setTimeout(() => t.remove(), 300); }, kind === 'error' ? 5000 : 3200);
  }

  /* ================= fonts ================= */
  const FONTS = {
    system: { stack: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif' },
    inter: { g: 'Inter:wght@400;500;600;700;800', stack: '"Inter",system-ui,sans-serif' },
    poppins: { g: 'Poppins:wght@400;500;600;700', stack: '"Poppins",system-ui,sans-serif' },
    roboto: { g: 'Roboto:wght@400;500;700', stack: '"Roboto",system-ui,sans-serif' },
    noto: { g: 'Noto+Sans:wght@400;500;700&family=Noto+Sans+Devanagari:wght@400;500;700', stack: '"Noto Sans","Noto Sans Devanagari",system-ui,sans-serif' },
    merriweather: { g: 'Merriweather:wght@400;700', stack: '"Merriweather",Georgia,serif' },
    playfair: { g: 'Playfair+Display:wght@500;700&family=Inter:wght@400;600', stack: '"Inter",system-ui,sans-serif', heading: '"Playfair Display",Georgia,serif' }
  };
  function loadFont(key) {
    const f = FONTS[key];
    if (!f || !f.g || document.getElementById('nb-font-' + key)) return;
    const l = h('link', '', { id: 'nb-font-' + key, rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=' + f.g + '&display=swap' });
    document.head.appendChild(l);
  }

  /* ================= components ================= */
  function youtubeId(u) { const m = String(u || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/); return m ? m[1] : null; }
  function parseOptions(text) {
    return String(text || '').split('\n').map(s => s.trim()).filter(Boolean).map(line => {
      const i = line.indexOf('|');
      return i > -1 ? { value: line.slice(0, i).trim(), label: line.slice(i + 1).trim() } : { value: line, label: line };
    });
  }
  function fieldName(p, node) { return p.name || slug(p.label) || node.id; }
  function validate(p, v, values, labels) {
    const label = p.label || p.name || 'This field';
    const empty = v == null || v === '' || v === false;
    if (p.required && empty) return p.kind === 'checkbox' ? 'Please tick this box' : label + ' is required';
    if (empty) return null;
    const s = String(v);
    if (p.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return 'Enter a valid email address';
    if (p.kind === 'tel' && !/^\+?[\d\s\-()]{7,16}$/.test(s)) return 'Enter a valid phone number';
    if (p.kind === 'number' && isNaN(+s)) return 'Enter a number';
    if (p.kind === 'url' && !/^https?:\/\/\S+\.\S+/.test(s)) return 'Enter a valid web address (https://…)';
    if (p.minLength && s.length < +p.minLength) return label + ' needs at least ' + p.minLength + ' characters';
    if (p.maxLength && s.length > +p.maxLength) return label + ' can have at most ' + p.maxLength + ' characters';
    if (p.kind === 'number' && p.min !== '' && p.min != null && +s < +p.min) return 'Must be at least ' + p.min;
    if (p.kind === 'number' && p.max !== '' && p.max != null && +s > +p.max) return 'Must be at most ' + p.max;
    if (p.strong && !(s.length >= 8 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s))) return 'Use 8+ characters with a capital letter, a small letter and a number';
    if (p.match && s !== strOf(values[p.match])) return 'Does not match ' + (labels[p.match] || p.match);
    if (p.pattern) { try { if (!new RegExp(p.pattern).test(s)) return p.patternMsg || 'Please check this value'; } catch (e) { /* bad pattern: ignore */ } }
    return null;
  }

  const C = {};

  C.box = {
    container: true,
    render(node, scope, app) {
      const p = node.props || {};
      const layout = p.layout || 'stack';
      const el = h(p.tag === 'section' ? 'section' : 'div', 'nb-box nb-l-' + layout);
      el.classList.add('nb-al-' + (p.align || (layout === 'row' ? 'center' : 'stretch')));
      if (p.justify) el.classList.add('nb-js-' + p.justify);
      if (layout === 'grid') { const c = +p.columns || 3; el.style.setProperty('--cols', c); el.classList.add('nb-cols-' + Math.min(c, 6)); }
      if (layout === 'row' && p.stack !== false) el.classList.add('nb-mstack');
      if (p.boxed) el.classList.add('nb-boxed');
      if (p.gap != null && p.gap !== '') el.style.setProperty('--gap', px(p.gap));
      app.renderList(node.children, scope, el);
      return el;
    }
  };

  /* a reusable block: drawn from project.blocks, so editing it once changes every copy */
  C.use = {
    render(node, scope, app) {
      const b = app.blockById((node.props || {}).block);
      if (!b) return app.edit ? h('div', 'nb-alert nb-alert-warning', { text: 'This reusable block was deleted.' }) : null;
      const depth = (scope.__useDepth || 0) + 1;
      if (depth > 6) return app.edit ? h('div', 'nb-alert nb-alert-error', { text: 'A reusable block cannot contain itself.' }) : null;
      const inner = Object.assign({}, scope, { __useDepth: depth, __inUse: true });
      const kids = b.children || [];
      if (kids.length === 1) return app.renderNode(kids[0], inner) || h('div', 'nb-use-empty');
      const wrap = h('div', 'nb-box nb-l-stack nb-al-stretch');
      app.renderList(kids, inner, wrap);
      return wrap;
    }
  };

  C.heading = {
    render(node, scope, app) {
      const p = node.props || {};
      const lv = Math.min(Math.max(+p.level || 2, 1), 4);
      return h('h' + lv, 'nb-h nb-h' + lv, { text: fill(p.text, scope, app.ctx) });
    }
  };

  C.text = {
    render(node, scope, app) {
      const p = node.props || {};
      return h('p', 'nb-text' + (p.muted ? ' nb-muted' : ''), { text: fill(p.text, scope, app.ctx) });
    }
  };

  C.button = {
    render(node, scope, app) {
      const p = node.props || {};
      const b = h('button', 'nb-btn nb-btn-' + (p.variant || 'primary') + ' nb-btn-' + (p.size || 'm'), { type: 'button' });
      b.textContent = fill(p.text, scope, app.ctx) || 'Button';
      if (p.full) b.classList.add('nb-btn-full');
      const form = scope.__form;
      if (form && !(node.actions && node.actions.length)) {
        if (!app.edit) b.type = 'submit';
        if (form.f.busy) { b.disabled = true; b.classList.add('nb-busy'); b.textContent = p.busyText || 'Please wait…'; }
      }
      return b;
    }
  };

  C.image = {
    render(node, scope, app) {
      const p = node.props || {};
      const src = fill(p.src, scope, app.ctxRaw);
      if (!src) {
        const ph = h('div', 'nb-img-ph', { text: app.edit ? (hasTokens(p.src) ? '🖼 ' + p.src : '🖼 Add an image link on the right') : '' });
        if (p.height) ph.style.height = px(p.height);
        return ph;
      }
      const img = h('img', 'nb-img', { src, alt: fill(p.alt, scope, app.ctxRaw), loading: 'lazy' });
      if (p.height) img.style.height = px(p.height);
      img.style.objectFit = p.fit || 'cover';
      img.addEventListener('error', () => img.classList.add('nb-img-broken'));
      return img;
    }
  };

  C.badge = {
    render(node, scope, app) {
      const p = node.props || {};
      return h('span', 'nb-badge nb-badge-' + (p.color || 'primary'), { text: fill(p.text, scope, app.ctx) });
    }
  };

  C.alert = {
    render(node, scope, app) {
      const p = node.props || {};
      return h('div', 'nb-alert nb-alert-' + (p.kind || 'info'), { text: fill(p.text, scope, app.ctx) });
    }
  };

  C.divider = { render() { return h('hr', 'nb-divider'); } };
  C.spacer = {
    render(node) { const el = h('div', 'nb-spacer'); el.style.height = px((node.props && node.props.height) || 32); return el; }
  };

  C.video = {
    render(node, scope, app) {
      const p = node.props || {};
      const url = fill(p.url, scope, app.ctxRaw);
      const wrap = h('div', 'nb-video');
      const id = youtubeId(url);
      if (id) wrap.appendChild(h('iframe', '', { src: 'https://www.youtube.com/embed/' + id, allow: 'accelerometer; encrypted-media; picture-in-picture', allowfullscreen: true, title: 'Video', loading: 'lazy' }));
      else if (url) wrap.appendChild(h('video', '', { src: url, controls: true }));
      else wrap.appendChild(h('div', 'nb-img-ph', { text: '▶ Paste a YouTube or video link on the right' }));
      return wrap;
    }
  };

  C.html = {
    render(node, scope, app) {
      const el = h('div', 'nb-html');
      el.innerHTML = fillHtml((node.props && node.props.html) || '', scope, app.ctxRaw) || (app.edit ? '<div class="nb-img-ph">&lt;/&gt; Custom HTML</div>' : '');
      return el;
    }
  };

  C.navbar = {
    render(node, scope, app) {
      const p = node.props || {};
      const au = app.p.auth || {};
      const logged = scope.app.loggedIn;
      const nav = h('nav', 'nb-nav' + (p.sticky ? ' nb-sticky' : ''));
      const brand = h('a', 'nb-brand', { href: app.hrefFor(app.p.pages[0]) });
      if (p.logo) brand.appendChild(h('img', '', { src: fill(p.logo, scope, app.ctxRaw), alt: '' }));
      brand.appendChild(h('span', '', { text: fill(p.brand, scope, app.ctx) || app.p.name || 'My Site' }));
      app.link(brand, app.p.pages[0]);
      nav.appendChild(brand);
      const burger = h('button', 'nb-burger', { type: 'button', 'aria-label': 'Menu', text: '☰' });
      burger.addEventListener('click', e => { e.preventDefault(); if (!app.edit) nav.classList.toggle('open'); });
      nav.appendChild(burger);
      const links = h('div', 'nb-links');
      const authPages = [au.loginPage, au.signupPage];
      for (const pg of app.p.pages) {
        if (pg.inMenu === false || /:/.test(pg.path || '')) continue;
        if (au.enabled && p.showAuth !== false && authPages.includes(pg.id)) continue;
        if (au.enabled && ((pg.access === 'loggedIn' && !logged) || (pg.access === 'loggedOut' && logged) || (pg.access === 'role' && !app.hasRole(pg.roles)))) continue;
        const a = h('a', 'nb-link' + (app.page && app.page.id === pg.id ? ' active' : ''), { href: app.hrefFor(pg), text: pg.name });
        app.link(a, pg);
        links.appendChild(a);
      }
      if (au.enabled && p.showAuth !== false) {
        const box = h('div', 'nb-authbox');
        if (logged) {
          box.appendChild(h('span', 'nb-hi', { text: 'Hi, ' + ((scope.user && scope.user.name) || 'there') }));
          const out = h('button', 'nb-btn nb-btn-outline nb-btn-s', { type: 'button', text: 'Log out' });
          if (!app.edit) out.addEventListener('click', () => app.run([{ type: 'logout' }], scope));
          box.appendChild(out);
        } else {
          const lp = app.pageById(au.loginPage), sp = app.pageById(au.signupPage);
          if (lp) { const b = h('a', 'nb-btn nb-btn-ghost nb-btn-s', { href: app.hrefFor(lp), text: 'Log in' }); app.link(b, lp); box.appendChild(b); }
          if (sp) { const b = h('a', 'nb-btn nb-btn-primary nb-btn-s', { href: app.hrefFor(sp), text: 'Sign up' }); app.link(b, sp); box.appendChild(b); }
        }
        links.appendChild(box);
      }
      nav.appendChild(links);
      return nav;
    }
  };

  function loadingBox(n) {
    const wrap = h('div', 'nb-skels');
    for (let i = 0; i < (n || 3); i++) wrap.appendChild(h('div', 'nb-skel'));
    return wrap;
  }
  function errorBox(app, msg, apiId) {
    const el = h('div', 'nb-alert nb-alert-error nb-span');
    el.appendChild(h('div', '', { text: '⚠ Could not load data. ' + (msg || '') }));
    if (!app.edit && apiId) {
      const b = h('button', 'nb-btn nb-btn-outline nb-btn-s', { type: 'button', text: 'Try again' });
      b.style.marginTop = '8px';
      b.addEventListener('click', () => app.reload(apiId));
      el.appendChild(b);
    }
    return el;
  }

  C.list = {
    container: true,
    ownActions: true,
    render(node, scope, app) {
      const p = node.props || {};
      const el = h('div', 'nb-list nb-list-' + (p.layout || 'grid'));
      if ((p.layout || 'grid') === 'grid') { el.style.setProperty('--cols', +p.columns || 3); el.classList.add('nb-cols-' + Math.min(+p.columns || 3, 6)); }
      if (p.gap != null && p.gap !== '') el.style.gap = px(p.gap);
      const res = app.itemsFor(node, scope);
      if (res.status === 'loading' && !res.items.length) { el.appendChild(loadingBox(Math.min(+p.columns || 3, 4))); return el; }
      if (res.status === 'error') { el.appendChild(errorBox(app, res.error, p.source)); return el; }
      let items = res.items;
      if (!items.length) {
        if (!app.edit) { el.appendChild(h('div', 'nb-empty', { text: fill(p.emptyText, scope, app.ctx) || 'Nothing to show yet.' })); return el; }
        items = [{}];
        if (res.status === 'none') el.appendChild(h('div', 'nb-hint nb-span', { text: '🔌 Choose a data source on the right — this list repeats for every item.' }));
      }
      if (res.status === 'loading') el.classList.add('nb-dim');
      items.forEach((item, i) => {
        const ghost = app.edit && i > 0;
        const s = Object.assign({}, scope, { item, index: i, __ghost: ghost || scope.__ghost });
        const cell = h('div', 'nb-item' + (ghost ? ' nb-ghost' : ''));
        app.renderList(node.children, s, cell);
        if (!app.edit && node.actions && node.actions.length) {
          cell.classList.add('nb-clickable');
          cell.addEventListener('click', e => {
            const inner = e.target.closest('.nb-clickable, a, button, input, select, textarea');
            if (inner && inner !== cell) return;
            app.run(node.actions, s);
          });
        }
        el.appendChild(cell);
      });
      if (res.more) {
        const b = h('button', 'nb-btn nb-btn-outline nb-btn-m nb-more', { type: 'button', text: p.moreText || 'Show more' });
        b.addEventListener('click', () => { app.ui.more[node.id] = res.items.length + (+p.limit || 12); app.render(); });
        el.appendChild(b);
      }
      return el;
    }
  };

  function autoColumns(items) {
    const first = items.find(isObj);
    if (!first) return [];
    return Object.keys(first).filter(k => first[k] == null || typeof first[k] !== 'object').slice(0, 6).map(k => ({ field: k, label: k.replace(/[_-]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, c => c.toUpperCase()) }));
  }
  const IMG_RE = /^https?:\/\/\S+\.(png|jpe?g|webp|gif|svg|avif)(\?\S*)?$/i;

  C.table = {
    ownActions: true,
    render(node, scope, app) {
      const p = node.props || {};
      const wrap = h('div', 'nb-table-wrap');
      const res = app.itemsFor(node, scope);
      if (res.status === 'loading' && !res.items.length) { wrap.appendChild(loadingBox(1)); return wrap; }
      if (res.status === 'error') { wrap.appendChild(errorBox(app, res.error, p.source)); return wrap; }
      let items = res.items;
      const cols = (p.columns && p.columns.length) ? p.columns : autoColumns(items);
      const table = h('table', 'nb-table');
      const thead = h('thead'); const trh = h('tr');
      if (!cols.length) trh.appendChild(h('th', '', { text: app.edit ? 'Columns appear when a data source is connected' : '' }));
      cols.forEach(c => trh.appendChild(h('th', '', { text: c.label || c.field })));
      thead.appendChild(trh); table.appendChild(thead);
      const tb = h('tbody');
      if (!items.length) {
        const tr = h('tr'); const td = h('td', 'nb-empty-cell', { colspan: Math.max(cols.length, 1), text: fill(p.emptyText, scope, app.ctx) || 'Nothing to show yet.' });
        tr.appendChild(td); tb.appendChild(tr);
      }
      items.forEach((item, i) => {
        const s = Object.assign({}, scope, { item, index: i });
        const tr = h('tr');
        cols.forEach(c => {
          const td = h('td');
          const raw = getPath(item, c.field);
          if (c.format === 'image' || (!c.format && typeof raw === 'string' && IMG_RE.test(raw))) td.appendChild(h('img', '', { src: raw, alt: '', loading: 'lazy' }));
          else if (c.format === 'badge') td.appendChild(h('span', 'nb-badge nb-badge-primary', { text: strOf(raw) }));
          else td.textContent = c.format ? strOf(evalExpr('item.' + c.field + ' | ' + c.format, s, app.ctxRaw)) : strOf(raw);
          tr.appendChild(td);
        });
        if (!app.edit && node.actions && node.actions.length) {
          tr.classList.add('nb-clickable');
          tr.addEventListener('click', () => app.run(node.actions, s));
        }
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      wrap.appendChild(table);
      if (res.more) {
        const b = h('button', 'nb-btn nb-btn-ghost nb-btn-s nb-more', { type: 'button', text: 'Show more' });
        b.addEventListener('click', () => { app.ui.more[node.id] = res.items.length + (+p.limit || 20); app.render(); });
        wrap.appendChild(b);
      }
      return wrap;
    }
  };

  C.form = {
    container: true,
    ownActions: true,
    render(node, scope, app) {
      const p = node.props || {};
      const key = node.id + (scope.index != null ? ':' + scope.index : '');
      const f = app.formState(key);
      const el = h('form', 'nb-form', { novalidate: true });
      if (f.message) el.appendChild(h('div', 'nb-alert nb-alert-' + (f.ok ? 'success' : 'error'), { text: f.message }));
      const s = Object.assign({}, scope, { __form: { key, node, f } });
      app.renderList(node.children, s, el);
      if (!app.edit) el.addEventListener('submit', e => { e.preventDefault(); app.submitForm(node, key, el, scope); });
      return el;
    }
  };

  C.input = {
    render(node, scope, app) {
      const p = node.props || {};
      const form = scope.__form;
      const name = fieldName(p, node);
      const kind = p.kind || 'text';
      const wrap = h('div', 'nb-field');
      const key = node.id + ':' + (scope.index == null ? '' : scope.index);
      let ctl;
      if (kind === 'textarea') ctl = h('textarea', 'nb-input', { rows: p.rows || 4 });
      else if (kind === 'select') {
        ctl = h('select', 'nb-input');
        ctl.appendChild(h('option', '', { value: '', text: p.placeholder || 'Choose…' }));
        let opts = parseOptions(p.options);
        if (p.optionsSource) {
          const a = app.apiById(p.optionsSource);
          const raw = a ? app.apiData(a) : null;
          const list = toList(raw, p.optionsPath);
          if (list.length) opts = list.map(it => isObj(it) ? { value: strOf(getPath(it, p.valueField || 'id')), label: strOf(getPath(it, p.labelField || 'name')) } : { value: strOf(it), label: strOf(it) });
        }
        opts.forEach(o => ctl.appendChild(h('option', '', { value: o.value, text: o.label })));
      } else {
        const types = { text: 'text', email: 'email', password: 'password', number: 'number', tel: 'tel', date: 'date', url: 'url', checkbox: 'checkbox', time: 'time' };
        ctl = h('input', kind === 'checkbox' ? 'nb-checkbox' : 'nb-input', { type: types[kind] || 'text' });
        if (kind === 'password') ctl.setAttribute('autocomplete', /confirm|repeat/i.test(name) || p.match ? 'new-password' : 'current-password');
        if (kind === 'email') ctl.setAttribute('autocomplete', 'email');
      }
      if (p.placeholder && kind !== 'select') ctl.setAttribute('placeholder', fill(p.placeholder, scope, app.ctxRaw));
      ctl.setAttribute('data-key', key);
      ctl.setAttribute('data-fname', name);
      ctl.setAttribute('name', name);
      let cur = form ? form.f.values[name] : undefined;
      if (cur === undefined && p.saveTo) cur = app.state[p.saveTo];
      if (cur === undefined && p.value) cur = value(p.value, scope, app.ctxRaw);
      if (kind === 'checkbox') ctl.checked = truthy(cur); else if (cur != null) ctl.value = strOf(cur);
      if (app.edit) ctl.tabIndex = -1;
      const labelText = fill(p.label, scope, app.ctx);
      if (kind === 'checkbox') {
        const lab = h('label', 'nb-check');
        lab.appendChild(ctl);
        lab.appendChild(h('span', '', { text: labelText + (p.required ? ' *' : '') }));
        wrap.appendChild(lab);
      } else {
        if (labelText) wrap.appendChild(h('label', 'nb-label', { text: labelText + (p.required ? ' *' : '') }));
        if (kind === 'password' && !app.edit) {
          const pw = h('div', 'nb-pass');
          pw.appendChild(ctl);
          const eye = h('button', 'nb-eye', { type: 'button', text: 'Show', tabindex: '-1' });
          eye.addEventListener('click', () => { const show = ctl.type === 'password'; ctl.type = show ? 'text' : 'password'; eye.textContent = show ? 'Hide' : 'Show'; });
          pw.appendChild(eye);
          wrap.appendChild(pw);
        } else wrap.appendChild(ctl);
      }
      if (p.help) wrap.appendChild(h('div', 'nb-help', { text: fill(p.help, scope, app.ctx) }));
      const err = form && form.f.errors[name];
      if (err) { wrap.classList.add('nb-invalid'); wrap.appendChild(h('div', 'nb-error', { text: err })); }
      if (!app.edit) {
        const read = () => kind === 'checkbox' ? ctl.checked : ctl.value;
        const onChange = () => {
          const v = read();
          if (form) {
            form.f.values[name] = v;
            if (form.f.errors[name]) {
              const all = app.readForm(ctl.closest('form'));
              const e2 = validate(p, v, all.values, all.labels);
              form.f.errors[name] = e2;
              wrap.classList.toggle('nb-invalid', !!e2);
              const old = wrap.querySelector('.nb-error');
              if (e2) { if (old) old.textContent = e2; else wrap.appendChild(h('div', 'nb-error', { text: e2 })); } else if (old) old.remove();
            }
          }
          if (p.saveTo) app.setState({ [p.saveTo]: kind === 'number' && v !== '' ? +v : v });
          if (node.actions && node.actions.length && (kind === 'select' || kind === 'checkbox')) app.run(node.actions, Object.assign({}, scope, { value: v }));
        };
        ctl.addEventListener(kind === 'checkbox' || kind === 'select' ? 'change' : 'input', onChange);
      }
      return wrap;
    }
  };

  /* ================= the app ================= */
  class App {
    constructor(root, project, opts) {
      this.root = root;
      this.opts = Object.assign({ mode: 'live', router: 'hash' }, opts || {});
      this.edit = this.opts.mode === 'edit';
      this.p = project;
      this.data = {};
      this.forms = {};
      this.ui = { more: {} };
      this.timers = {};
      const pid = project.id || 'site';
      this.keys = { auth: 'nc_auth_' + pid, state: 'nc_state_' + pid, users: 'nc_demo_users_' + pid, sel: 'nc_sel_' + pid };
      this.state = this.initialState();
      this.auth = this.edit ? null : store.local.get(this.keys.auth);
      this.memPath = this.opts.startPath || '/';
      this.memHistory = [];
      this.pending = false;
      this.lastKey = null;
      this.setCtx();
      if (!this.edit && root) {
        this.onHash = () => this.render();
        if (this.opts.router === 'hash') window.addEventListener('hashchange', this.onHash);
        this.checkExpiry(true);
        this.expiryTimer = setInterval(() => this.checkExpiry(false), 30000);
      }
      if (root) this.render();
    }

    setCtx() {
      const cur = (this.p.theme && this.p.theme.currency) || 'INR';
      this.ctx = { currency: cur, placeholders: this.edit };
      this.ctxRaw = { currency: cur };
    }
    update(project, opts) {
      this.p = project;
      if (opts) Object.assign(this.opts, opts);
      this.setCtx();
      this.render();
    }
    destroy() {
      if (this.onHash) window.removeEventListener('hashchange', this.onHash);
      clearInterval(this.expiryTimer);
      Object.values(this.timers).forEach(clearTimeout);
      this.dead = true;
      if (this.root) this.root.replaceChildren();
    }

    /* ---------- state (like a tiny Redux store) ---------- */
    initialState() {
      const st = {};
      const saved = this.edit ? {} : (store.local.get(this.keys.state) || {});
      for (const v of this.p.variables || []) {
        if (!v.name) continue;
        let init = v.initial == null ? '' : v.initial;
        if (typeof init === 'string' && /^(\[|\{|true$|false$|-?\d+(\.\d+)?$)/.test(init.trim())) { try { init = JSON.parse(init); } catch (e) { /* keep text */ } }
        st[v.name] = v.remember && saved[v.name] !== undefined ? saved[v.name] : init;
      }
      if (!this.edit) { const sel = store.session.get(this.keys.sel); if (sel) st.selected = sel; }
      return st;
    }
    setState(patch) {
      Object.assign(this.state, patch);
      const keep = {};
      let any = false;
      for (const v of this.p.variables || []) if (v.remember && v.name in this.state) { keep[v.name] = this.state[v.name]; any = true; }
      if (any) store.local.set(this.keys.state, keep);
      if ('selected' in patch) store.session.set(this.keys.sel, patch.selected);
      this.scheduleRender();
    }
    scheduleRender() {
      if (this.pending || this.dead) return;
      this.pending = true;
      queueMicrotask(() => { if (this.pending) this.render(); });
    }
    formState(key) {
      return this.forms[key] || (this.forms[key] = { values: {}, errors: {}, busy: false, message: '', ok: false });
    }

    /* ---------- lookups ---------- */
    apiById(id) { return (this.p.apis || []).find(a => a.id === id); }
    pageById(id) { return this.p.pages.find(p => p.id === id); }
    staticData(a) { return parseStatic(a.staticData); }
    apiData(a) {
      if (a.kind === 'static') { const d = this.staticData(a); return d && d.__invalid ? undefined : d; }
      if (this.edit) return a.sample;
      return this.data[a.id] ? this.data[a.id].data : undefined;
    }
    loggedIn() { return !!(this.auth && this.auth.token); }
    scope() {
      const api = {};
      for (const a of this.p.apis || []) api[a.key || a.id] = this.apiData(a);
      const logged = this.edit ? this.opts.editLoggedIn !== false : this.loggedIn();
      let user = null;
      if (this.edit) user = logged ? niceUser((this.p.auth && this.p.auth.sampleUser) || { name: 'Demo User', email: 'demo@example.com', id: 1 }) : null;
      else if (this.auth) user = this.auth.user || {};
      return { state: this.state, user, params: this.params || {}, api, app: { name: this.p.name, loggedIn: logged }, now: new Date().toISOString() };
    }

    /* ---------- routing ---------- */
    currentPath() {
      if (this.opts.router === 'memory') return this.memPath;
      const hsh = decodeURI(location.hash.replace(/^#/, ''));
      return hsh || '/';
    }
    matchPath(pattern, path) {
      const clean = s => String(s || '/').split('?')[0].replace(/\/+$/, '') || '/';
      const a = clean(pattern).split('/'), b = clean(path).split('/');
      if (a.length !== b.length) return null;
      const params = {};
      for (let i = 0; i < a.length; i++) {
        if (a[i].startsWith(':')) { if (!b[i]) return null; params[a[i].slice(1)] = decodeURIComponent(b[i]); }
        else if (a[i].toLowerCase() !== b[i].toLowerCase()) return null;
      }
      return params;
    }
    pathFor(page, param) {
      let used = false;
      return (page.path || '/').replace(/:\w+/g, () => { const v = used ? '' : encodeURIComponent(strOf(param)); used = true; return v || 'item'; });
    }
    hrefFor(page) { return page && this.opts.router === 'hash' && !this.edit ? '#' + this.pathFor(page) : '#'; }
    link(a, page) {
      a.addEventListener('click', e => { e.preventDefault(); if (!this.edit && page) this.go(page.id); });
    }
    navigate(path, replace) {
      if (this.opts.router === 'memory') {
        if (!replace) this.memHistory.push(this.memPath);
        this.memPath = path;
        this.render();
      } else if (replace) {
        try { history.replaceState(null, '', '#' + path); }
        catch (e) { this.root.replaceChildren(); location.hash = path; return; } /* some embedded pages refuse replaceState */
        this.render();
      } else if (location.hash === '#' + path) this.render();
      else location.hash = path;
    }
    go(pageId, param, replace) {
      const pg = this.pageById(pageId);
      if (!pg) { toast('That page no longer exists.', 'error'); return false; }
      this.navigate(this.pathFor(pg, param), replace);
    }
    back() {
      if (this.opts.router === 'memory') { if (this.memHistory.length) { this.memPath = this.memHistory.pop(); this.render(); } }
      else history.back();
    }
    hasRole(roles) {
      if (!this.loggedIn()) return false;
      if (this.edit) return true; /* the editor shows every page while "Logged in" is chosen */
      const want = String(roles || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
      if (!want.length) return true;
      const v = getPath((this.auth && this.auth.user) || {}, (this.p.auth && this.p.auth.rolePath) || 'role');
      const have = (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map(x => String(isObj(x) ? (x.name || x.role || '') : x).trim().toLowerCase());
      return want.some(w => have.includes(w));
    }
    blockById(id) { return (this.p.blocks || []).find(b => b.id === id); }
    homePage() { return this.p.pages.find(p => (p.path || '/') === '/') || this.p.pages[0]; }

    /* ---------- render ---------- */
    render() {
      this.pending = false;
      if (this.dead || !this.root) return;
      let page, params = {};
      if (this.edit) {
        const blk = this.opts.blockId && this.blockById(this.opts.blockId);
        page = blk ? { id: blk.id, name: blk.name, children: blk.children || (blk.children = []), __block: true } : (this.pageById(this.opts.pageId) || this.p.pages[0]);
        params = this.opts.sampleParams || {};
      } else {
        const path = this.currentPath();
        for (const pg of this.p.pages) { const m = this.matchPath(pg.path || '/', path); if (m) { page = pg; params = m; break; } }
        const au = this.p.auth || {};
        if (page && au.enabled) {
          const logged = this.loggedIn();
          if (page.access === 'role' && logged && !this.hasRole(page.roles)) {
            const t = [this.pageById(au.afterLogin), this.homePage()].find(x => x && x !== page && x.access !== 'role');
            toast('Sorry — you do not have access to that page.', 'error');
            if (t) return this.go(t.id, null, true);
            page = null;
          }
          if (page && (page.access === 'loggedIn' || page.access === 'role') && !logged) {
            this.afterLoginPath = path;
            const lp = this.pageById(au.loginPage);
            if (lp && lp !== page) { toast('Please log in to continue.', 'info'); return this.go(lp.id, null, true); }
            const home = this.homePage();
            if (home && home !== page) return this.go(home.id, null, true);
          }
          if (page && page.access === 'loggedOut' && logged) {
            const t = this.pageById(au.afterLogin) || this.homePage();
            if (t && t !== page) return this.go(t.id, null, true);
          }
        }
      }
      this.page = page; this.params = params;
      const scope = this.scope();
      const focus = this.captureFocus();
      const appEl = h('div', 'nb-app' + (this.edit ? ' nb-edit' : ''));
      this.applyTheme(appEl);
      const zones = [['header', (this.p.layout && this.p.layout.header) || [], 'header'], ['page', page ? page.children : [], 'main'], ['footer', (this.p.layout && this.p.layout.footer) || [], 'footer']];
      const empty = {
        header: 'HEADER — blocks here show on every page (for example a Menu bar)',
        page: 'Drag blocks here from the left panel — or just click a block to add it',
        footer: 'FOOTER — blocks here show on every page'
      };
      for (const [zone, nodes, tag] of zones) {
        if (page && page.__block && zone !== 'page') continue;
        const off = page && page.hideLayout && zone !== 'page';
        if (off && !this.edit) continue;
        const z = h(tag, 'nb-zone nb-zone-' + zone, { 'data-zone': zone });
        if (this.edit) { z.setAttribute('data-empty', empty[zone]); if (off) z.classList.add('nb-zone-off'); }
        if (zone === 'page' && !page) z.appendChild(this.notFound());
        else this.renderList(nodes, scope, z);
        appEl.appendChild(z);
      }
      this.root.replaceChildren(appEl);
      this.restoreFocus(focus);
      if (!this.edit) {
        const k = page ? page.id + JSON.stringify(params) : '404';
        if (k !== this.lastKey) {
          if (this.lastKey !== null) { const se = this.opts.scrollEl; if (se) se.scrollTop = 0; else window.scrollTo(0, 0); }
          this.lastKey = k;
          if (this.opts.router === 'hash') document.title = (page ? page.name + ' · ' : '') + ((this.p.theme && this.p.theme.title) || this.p.name || '');
        }
        const cp = this.currentPath();
        if (cp !== this.lastPath) { this.lastPath = cp; if (this.opts.onNavigate) this.opts.onNavigate(cp, page); }
        this.loadData(page, scope);
      }
      if (this.opts.onRender) this.opts.onRender(this);
    }
    notFound() {
      const box = h('div', 'nb-404');
      box.appendChild(h('h2', '', { text: 'Page not found' }));
      box.appendChild(h('p', 'nb-muted', { text: 'The page you are looking for does not exist.' }));
      const b = h('button', 'nb-btn nb-btn-primary nb-btn-m', { type: 'button', text: 'Go to home page' });
      b.addEventListener('click', () => { const hp = this.homePage(); if (hp) this.go(hp.id); });
      box.appendChild(b);
      return box;
    }
    applyTheme(el) {
      const t = this.p.theme || {};
      const s = el.style;
      const f = FONTS[t.font] || FONTS.system;
      loadFont(t.font);
      s.setProperty('--nb-primary', t.primary || '#4f46e5');
      s.setProperty('--nb-bg', t.bg || '#ffffff');
      s.setProperty('--nb-surface', t.surface || '#ffffff');
      s.setProperty('--nb-text', t.text || '#0f172a');
      s.setProperty('--nb-muted', t.muted || '#64748b');
      s.setProperty('--nb-border', t.border || '#e2e8f0');
      s.setProperty('--nb-radius', (t.radius == null ? 12 : t.radius) + 'px');
      s.setProperty('--nb-font', f.stack);
      s.setProperty('--nb-hfont', f.heading || f.stack);
    }
    renderList(nodes, scope, parent) {
      for (const n of nodes || []) { const el = this.renderNode(n, scope); if (el) parent.appendChild(el); }
    }
    isShown(node, scope) {
      const s = node.show;
      if (!s || !s.when || s.when === 'always') return true;
      if (s.when === 'loggedIn') return scope.app.loggedIn;
      if (s.when === 'loggedOut') return !scope.app.loggedIn;
      if (s.when === 'rule') return test(s, scope, this.ctxRaw);
      return true;
    }
    renderNode(node, scope) {
      const def = C[node.type];
      if (!def) return null;
      let hidden = false;
      if (!this.isShown(node, scope)) { if (!this.edit) return null; hidden = true; }
      let el;
      try { el = def.render(node, scope, this); }
      catch (e) { console.error(e); el = h('div', 'nb-alert nb-alert-error', { text: 'This block could not be shown: ' + e.message }); }
      if (!el) return null;
      if (!scope.__ghost && !scope.__inUse) el.setAttribute('data-nid', node.id);
      this.applyStyle(el, node, scope);
      if (hidden) el.classList.add('nb-cond');
      if (!this.edit && !def.ownActions && node.type !== 'input' && node.actions && node.actions.length) {
        el.classList.add('nb-clickable');
        el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); this.run(node.actions, scope); });
      }
      return el;
    }
    applyStyle(el, node, scope) {
      const s = node.style || {};
      const st = el.style;
      if (s.color) st.color = s.color;
      if (s.bg) st.background = s.bg;
      if (s.bgImage) {
        const u = fill(s.bgImage, scope, this.ctxRaw);
        if (u) {
          st.backgroundImage = (s.overlay ? 'linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,.35)),' : '') + 'url("' + u.replace(/"/g, '%22') + '")';
          st.backgroundSize = 'cover'; st.backgroundPosition = 'center';
        }
      }
      if (s.fontSize) st.fontSize = px(s.fontSize);
      if (s.weight) st.fontWeight = s.weight;
      if (s.align) st.textAlign = s.align;
      if (s.padding !== '' && s.padding != null) {
        if (el.classList.contains('nb-boxed') || el.classList.contains('nb-nav')) { st.paddingTop = px(s.padding); st.paddingBottom = px(s.padding); }
        else st.padding = px(s.padding);
      }
      if (s.mt !== '' && s.mt != null) st.marginTop = px(s.mt);
      if (s.mb !== '' && s.mb != null) st.marginBottom = px(s.mb);
      if (s.radius !== '' && s.radius != null) { st.borderRadius = px(s.radius); if (!el.matches('img,button,input')) st.overflow = 'hidden'; }
      if (s.border) st.border = '1px solid ' + (s.borderColor || 'var(--nb-border)');
      if (s.shadow) el.classList.add('nb-shadow-' + s.shadow);
      if (s.width) { st.width = s.width === 'full' ? '100%' : px(s.width); if (s.width !== 'full') st.flex = '0 0 auto'; }
      if (s.maxWidth) st.maxWidth = px(s.maxWidth);
      if (s.center) { st.marginLeft = 'auto'; st.marginRight = 'auto'; }
      if (s.minHeight) st.minHeight = px(s.minHeight);
      if (s.hideMobile) el.classList.add('nb-hide-m');
      if (s.hideDesktop) el.classList.add('nb-hide-d');
      if (s.css) st.cssText += ';' + s.css;
    }
    captureFocus() {
      const a = document.activeElement;
      if (!a || !this.root.contains(a) || !a.getAttribute('data-key')) return null;
      let s = null, e = null;
      try { s = a.selectionStart; e = a.selectionEnd; } catch (x) { /* not a text field */ }
      return { key: a.getAttribute('data-key'), s, e };
    }
    restoreFocus(f) {
      if (!f) return;
      const el = Array.from(this.root.querySelectorAll('[data-key]')).find(x => x.getAttribute('data-key') === f.key);
      if (!el) return;
      el.focus({ preventScroll: true });
      try { if (f.s != null) el.setSelectionRange(f.s, f.e); } catch (x) { /* ignore */ }
    }

    /* ---------- lists ---------- */
    itemsFor(node, scope) {
      const p = node.props || {};
      const a = this.apiById(p.source);
      if (!a) return { status: 'none', items: [], total: 0 };
      let status = 'ok', error = null, raw;
      if (a.kind === 'static') {
        raw = this.staticData(a);
        if (raw && raw.__invalid) return { status: 'error', error: 'The sample data is not valid JSON — open the data source to fix it.', items: [] };
      } else if (this.edit) raw = a.sample;
      else {
        const d = this.data[a.id];
        if (!d || d.status === 'loading' || d.status === 'idle') status = 'loading';
        else if (d.status === 'error') { status = 'error'; error = d.error; }
        raw = d && d.data;
      }
      let items = toList(raw, p.path);
      if (!this.edit && p.searchVar) {
        const q = strOf(this.state[p.searchVar]).trim().toLowerCase();
        if (q) {
          const fields = String(p.searchFields || '').split(',').map(x => x.trim()).filter(Boolean);
          items = items.filter(it => (fields.length ? fields.map(f => getPath(it, f)) : Object.values(isObj(it) ? it : { v: it }))
            .some(v => v != null && typeof v !== 'object' && String(v).toLowerCase().includes(q)));
        }
      }
      if (p.where && p.where.left) {
        const f = items.filter(it => test(p.where, Object.assign({}, scope, { item: it }), this.ctxRaw));
        items = this.edit && !f.length ? items : f;
      }
      if (p.sortBy) {
        const dir = p.sortDir === 'desc' ? -1 : 1;
        items = items.slice().sort((x, y) => cmp(getPath(x, p.sortBy), getPath(y, p.sortBy)) * dir);
      }
      const total = items.length;
      let limit = +p.limit || 0;
      if (this.edit) limit = Math.min(limit || 6, node.type === 'table' ? 5 : 6);
      else if (limit && this.ui.more[node.id]) limit = this.ui.more[node.id];
      if (limit) items = items.slice(0, limit);
      return { status, error, items, total, more: !this.edit && p.more !== false && total > items.length };
    }

    /* ---------- data loading ---------- */
    usedApis(page) {
      const ids = new Set(), keys = new Set();
      const scan = s => { String(s).replace(/api\.([\w$]+)/g, (m, k) => { keys.add(k); return m; }); };
      const seen = new Set();
      const visit = nodes => (nodes || []).forEach(n => {
        const p = n.props || {};
        if (n.type === 'use' && p.block && !seen.has(p.block)) { seen.add(p.block); const b = this.blockById(p.block); if (b) visit(b.children); }
        if (p.source) ids.add(p.source);
        if (p.optionsSource) ids.add(p.optionsSource);
        scan(JSON.stringify(p) + JSON.stringify(n.show || '') + JSON.stringify(n.style || ''));
        visit(n.children);
      });
      if (page) visit(page.children);
      if (!page || !page.hideLayout) { visit(this.p.layout && this.p.layout.header); visit(this.p.layout && this.p.layout.footer); }
      return (this.p.apis || []).filter(a => ids.has(a.id) || keys.has(a.key));
    }
    requestKey(a, scope) {
      return (a.method || 'GET') + ' ' + this.resolveUrl(a.url, scope, a.useKey !== false) + ' ' + (a.body || '') + ' ' + (this.loggedIn() ? 1 : 0);
    }
    loadData(page, scope) {
      for (const a of this.usedApis(page)) {
        if (a.kind === 'static' || a.autoLoad === false || (a.method || 'GET').toUpperCase() !== 'GET') continue;
        const key = this.requestKey(a, scope);
        const d = this.data[a.id];
        if (d && d.key === key && d.status !== 'idle') continue;
        if (this.timers[a.id] && this.timers[a.id].key === key) continue;
        clearTimeout(this.timers[a.id]);
        const run = () => { delete this.timers[a.id]; this.fetchInto(a); };
        if (d && d.status !== 'idle') { const t = setTimeout(run, 300); t.key = key; this.timers[a.id] = t; }
        else run();
      }
    }
    async fetchInto(a) {
      const scope = this.scope();
      const key = this.requestKey(a, scope);
      const prev = this.data[a.id];
      this.data[a.id] = { status: 'loading', key, data: prev && prev.data };
      this.scheduleRender();
      try {
        const data = await this.request(a, scope);
        if (!this.data[a.id] || this.data[a.id].key !== key) return;
        this.data[a.id] = { status: 'ok', key, data };
      } catch (e) {
        if (!this.data[a.id] || this.data[a.id].key !== key) return;
        this.data[a.id] = { status: 'error', key, error: e.message };
      }
      this.scheduleRender();
    }
    reload(apiId) { delete this.data[apiId]; this.scheduleRender(); }

    /* ---------- HTTP ---------- */
    resolveUrl(raw, scope, useKey) {
      let url = String(raw || '').trim().replace(TOKEN, (m, e) => encodeURIComponent(strOf(evalExpr(e, scope || {}, this.ctxRaw))));
      const be = this.p.backend || {};
      if (!/^https?:\/\//i.test(url) && be.baseUrl) url = be.baseUrl.trim().replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
      if (useKey && be.apiKey && be.keyIn === 'query') url += (url.includes('?') ? '&' : '?') + encodeURIComponent(be.keyName || 'api_key') + '=' + encodeURIComponent(be.apiKey);
      return url;
    }
    async http(url, o) {
      o = Object.assign({ method: 'GET', headers: {}, token: false, useKey: true, retry: true }, o);
      const be = this.p.backend || {};
      const H = Object.assign({ Accept: 'application/json' }, o.headers);
      if (o.body !== undefined) H['Content-Type'] = 'application/json';
      if (o.useKey && be.apiKey) {
        if (be.keyIn === 'bearer') H.Authorization = 'Bearer ' + be.apiKey;
        else if (be.keyIn !== 'query') H[be.keyName || 'x-api-key'] = be.apiKey;
      }
      if (o.token && this.auth && this.auth.token) {
        const au = this.p.auth || {};
        H[au.headerName || 'Authorization'] = (au.headerPrefix == null ? 'Bearer ' : au.headerPrefix) + this.auth.token;
      }
      if (!/^https?:\/\//i.test(url)) throw new Error('The address "' + url + '" is not a full web address. Add the Base address in Data › Backend, or start it with https://');
      let res;
      try {
        res = await fetch(url, { method: o.method, headers: H, body: o.body === undefined ? undefined : (typeof o.body === 'string' ? o.body : JSON.stringify(o.body)) });
      } catch (e) {
        throw new Error(navigator.onLine === false ? 'You are offline. Check your internet connection.' : 'Could not reach the server. Check the address — or the server may block requests from this website (CORS must allow it).');
      }
      const text = await res.text();
      let data = text;
      try { data = text ? JSON.parse(text) : null; } catch (e) { /* plain text answer */ }
      if (res.status === 401 && o.token && this.auth && o.retry) {
        if (await this.refreshToken()) return this.http(url, Object.assign({}, o, { retry: false }));
        this.logout(true);
        throw new Error('Your session has expired. Please log in again.');
      }
      if (!res.ok) {
        const said = errorText(data), st = res.status;
        const bare = !said || /^(not found|internal server error|server error|bad gateway|service unavailable|gateway timeout|method not allowed|bad request|error|forbidden|too many requests)\.?$/i.test(said.trim());
        const plain = st >= 500 ? 'The server had a problem (' + st + '). Please try again in a moment.'
          : st === 404 || st === 405 ? 'The server does not know this address (' + st + '). The website owner needs to check the API address.'
          : st === 429 ? 'Too many tries. Please wait a moment and try again.'
          : st === 403 ? 'You are not allowed to do this (' + st + ').'
          : 'The server answered with an error (' + st + ').';
        const err = new Error(bare ? plain : said);
        err.status = res.status; err.data = data;
        throw err;
      }
      return data;
    }
    async request(a, scope, formValues) {
      if (a.kind === 'static') return this.staticData(a);
      const method = (a.method || 'GET').toUpperCase();
      let body;
      if (method !== 'GET' && method !== 'HEAD') {
        const hasTpl = a.body && a.body.trim();
        const tpl = hasTpl ? fillJson(a.body, scope, this.ctxRaw) : {};
        if (isObj(tpl)) body = Object.assign({}, formValues || {}, tpl);
        else body = hasTpl ? tpl : (formValues || {});
        if (method === 'DELETE' && !hasTpl && !formValues) body = undefined;
      }
      const headers = {};
      (a.headers || []).forEach(x => { if (x.key) headers[x.key] = fill(x.value, scope, this.ctxRaw); });
      return this.http(this.resolveUrl(a.url, scope, a.useKey !== false), { method, body, headers, token: a.sendToken !== false, useKey: a.useKey !== false });
    }

    /* ---------- login, sign-up, tokens ---------- */
    saveAuth(v) { this.auth = v; if (v) store.local.set(this.keys.auth, v); else store.local.del(this.keys.auth); }
    acceptLogin(raw) {
      const au = this.p.auth || {};
      const token = au.tokenPath ? getPath(raw, au.tokenPath) : findDeep(raw, TOKEN_KEYS);
      if (!token || typeof token !== 'string') return null;
      const refresh = au.refreshPath ? getPath(raw, au.refreshPath) : findDeep(raw, REFRESH_KEYS);
      const user = niceUser(au.userPath ? getPath(raw, au.userPath) : findUser(raw));
      const auth = { token, refresh: refresh || null, user, exp: jwtExp(token), at: Date.now() };
      this.saveAuth(auth);
      return auth;
    }
    async loadProfile() {
      const au = this.p.auth || {};
      if (au.mode !== 'api' || !au.meUrl || !this.auth) return;
      try {
        const me = await this.http(this.resolveUrl(au.meUrl, this.scope(), true), { token: true });
        if (isObj(me)) { this.auth.user = niceUser(isObj(me.user) ? me.user : isObj(me.data) ? me.data : me); this.saveAuth(this.auth); }
      } catch (e) { /* profile is optional */ }
    }
    async login(values) {
      const au = this.p.auth || {};
      values = values || {};
      if (au.mode !== 'api') {
        const users = store.local.get(this.keys.users) || [];
        const id = strOf(values.email || values.username || values.phone).trim().toLowerCase();
        if (!id || !values.password) throw new Error('Please enter your email and password.');
        const u = users.find(x => x.email === id);
        if (!u || u.pass !== hashish(values.password)) throw new Error('Wrong email or password.');
        const user = Object.assign({}, u); delete user.pass;
        this.saveAuth({ token: 'demo.' + hashish(id + Date.now()), refresh: null, user: niceUser(user), exp: null, at: Date.now() });
      } else {
        if (!au.loginUrl) throw new Error('The login address is not set yet (Login tab).');
        const raw = await this.http(this.resolveUrl(au.loginUrl, this.scope(), true), { method: 'POST', body: values });
        if (!this.acceptLogin(raw)) throw new Error('Logged in, but no token was found in the answer. Set “Where is the token?” in the Login tab.');
        await this.loadProfile();
      }
      this.data = {};
      return this.auth;
    }
    async signup(values) {
      const au = this.p.auth || {};
      values = values || {};
      if (au.mode !== 'api') {
        const users = store.local.get(this.keys.users) || [];
        const email = strOf(values.email || values.username || values.phone).trim().toLowerCase();
        if (!email) throw new Error('Please enter your email.');
        if (!values.password) throw new Error('Please choose a password.');
        if (users.some(u => u.email === email)) throw new Error('An account with this email already exists. Please log in.');
        const rec = Object.assign({}, values, { email, id: Date.now(), pass: hashish(values.password), joined: new Date().toISOString(), role: users.length ? 'user' : 'admin' });
        delete rec.password;
        users.push(rec);
        store.local.set(this.keys.users, users);
        await this.login({ email, password: values.password });
        return { loggedIn: true };
      }
      if (!au.signupUrl) throw new Error('The sign-up address is not set yet (Login tab).');
      const raw = await this.http(this.resolveUrl(au.signupUrl, this.scope(), true), { method: 'POST', body: values });
      if (this.acceptLogin(raw)) { await this.loadProfile(); this.data = {}; return { loggedIn: true }; }
      return { loggedIn: false };
    }
    async refreshToken() {
      const au = this.p.auth || {};
      if (!au.refreshUrl || !this.auth || !this.auth.refresh) return false;
      if (this.refreshing) return this.refreshing;
      this.refreshing = (async () => {
        try {
          const raw = await this.http(this.resolveUrl(au.refreshUrl, this.scope(), true), { method: 'POST', body: { refreshToken: this.auth.refresh, refresh_token: this.auth.refresh }, retry: false });
          const token = au.tokenPath ? getPath(raw, au.tokenPath) : findDeep(raw, TOKEN_KEYS);
          if (!token) return false;
          this.auth.token = token;
          this.auth.exp = jwtExp(token);
          this.auth.refresh = findDeep(raw, REFRESH_KEYS) || this.auth.refresh;
          this.saveAuth(this.auth);
          return true;
        } catch (e) { return false; } finally { setTimeout(() => { this.refreshing = null; }, 0); }
      })();
      return this.refreshing;
    }
    async checkExpiry(silent) {
      if (!this.auth || !this.auth.exp || Date.now() < this.auth.exp * 1000 - 10000) return;
      if (await this.refreshToken()) return;
      this.saveAuth(null);
      this.data = {};
      if (!silent) { toast('Your session has expired. Please log in again.', 'info'); this.render(); }
    }
    logout(expired) {
      this.saveAuth(null);
      this.data = {}; this.forms = {};
      store.session.del(this.keys.sel);
      if (expired) toast('Your session has expired. Please log in again.', 'info');
      const au = this.p.auth || {};
      const to = this.pageById(au.afterLogout) || (expired && this.pageById(au.loginPage)) || this.homePage();
      if (to) this.go(to.id); else this.render();
    }

    /* ---------- forms ---------- */
    readForm(formEl) {
      const values = {}, payload = {}, labels = {};
      if (!formEl) return { values, payload, labels };
      formEl.querySelectorAll('[data-fname]').forEach(c => {
        const n = c.getAttribute('data-fname');
        values[n] = c.type === 'checkbox' ? c.checked : (c.type === 'number' && c.value !== '' ? +c.value : c.value);
      });
      return { values, payload, labels };
    }
    fieldsOf(node, out) {
      out = out || [];
      for (const c of node.children || []) {
        if (c.type === 'input') out.push(c);
        else if (c.type !== 'form' && c.type !== 'list') this.fieldsOf(c, out);
      }
      return out;
    }
    async submitForm(node, key, formEl, scope) {
      const f = this.formState(key);
      if (f.busy) return;
      const fields = this.fieldsOf(node);
      const { values } = this.readForm(formEl);
      const labels = {};
      fields.forEach(n => { labels[fieldName(n.props || {}, n)] = (n.props && n.props.label) || fieldName(n.props || {}, n); });
      f.values = Object.assign({}, values);
      f.errors = {};
      let first = null;
      const visible = new Set(Array.from(formEl.querySelectorAll('[data-fname]')).map(c => c.getAttribute('data-fname')));
      for (const n of fields) {
        const p = n.props || {};
        const name = fieldName(p, n);
        if (!visible.has(name)) continue;
        const err = validate(p, values[name], values, labels);
        if (err) { f.errors[name] = err; if (!first) first = name; }
      }
      f.message = '';
      if (first) {
        this.render();
        const c = this.root.querySelector('[data-fname="' + first + '"]');
        if (c) c.focus();
        return;
      }
      const payload = {};
      for (const n of fields) {
        const p = n.props || {};
        const name = fieldName(p, n);
        if (p.match || p.exclude || !(name in values)) continue;
        payload[name] = values[name];
      }
      if (!node.actions || !node.actions.length) {
        f.ok = true; f.message = fill((node.props || {}).successText, Object.assign({}, scope, { form: payload }), this.ctxRaw) || 'Thank you! Your form was sent.';
        if ((node.props || {}).reset !== false) f.values = {};
        this.render();
        return;
      }
      f.busy = true;
      this.render();
      let failed = null;
      const secret = fields.filter(n => (n.props || {}).kind === 'password').map(n => fieldName(n.props || {}, n));
      const ok = await this.run(node.actions, Object.assign({}, scope, { form: payload }), { values: payload, secret, onError: e => { failed = e; } });
      f.busy = false;
      if (ok) {
        f.ok = true;
        const msg = (node.props || {}).successText;
        f.message = msg ? fill(msg, Object.assign({}, scope, { form: payload }), this.ctxRaw) : '';
        if ((node.props || {}).reset !== false) f.values = {};
      } else if (failed) { f.ok = false; f.message = failed.message || 'Something went wrong. Please try again.'; }
      if (this.forms[key] === f) this.render();
    }

    /* ---------- "Email me the answers" (Web3Forms, free, no server needed) ---------- */
    async sendEmail(st, values, scope, secret) {
      const key = fill(st.key || '', scope || {}, this.ctxRaw).trim();
      if (!key) throw new Error('This form is not finished yet: the email step has no access key.');
      const answers = {};
      Object.keys(values || {}).forEach(k => { if (!(secret || []).includes(k) && !/password/i.test(k)) answers[k] = values[k]; });
      const site = (this.p.theme && this.p.theme.title) || this.p.name || 'your website';
      const subject = (st.subject && fill(st.subject, scope || {}, this.ctxRaw)) || strOf(answers.subject) || ('New message from ' + site);
      const data = await this.http(EMAIL_URL, { method: 'POST', body: Object.assign({}, answers, { subject, from_name: site, access_key: key }), useKey: false, token: false });
      if (isObj(data) && (data.success === false || data.success === 'false')) throw new Error(errorText(data) || 'The email could not be sent. Please try again.');
      return data;
    }

    /* ---------- actions (what happens on click / submit) ---------- */
    async run(steps, scope, extra) {
      if (this.edit || !steps) return false;
      extra = extra || {};
      for (let i = 0; i < steps.length; i++) {
        try {
          const r = await this.step(steps[i], scope, extra, steps, i);
          if (r === false) return false;
        } catch (e) {
          if (extra.onError) extra.onError(e); else toast(e.message || 'Something went wrong.', 'error');
          return false;
        }
      }
      return true;
    }
    async step(st, scope, extra, steps, i) {
      const S = Object.assign({}, scope, { form: extra.values || scope.form, result: extra.result });
      const later = type => steps.slice(i + 1).some(x => x.type === type);
      const au = this.p.auth || {};
      switch (st.type) {
        case 'go': {
          if (scope.item) this.setState({ selected: scope.item });
          if (this.go(st.page, value(st.param || '', S, this.ctxRaw)) === false) return false;
          return;
        }
        case 'back': this.back(); return;
        case 'url': { const u = fill(st.url, S, this.ctxRaw); if (u) window.open(u, st.newTab ? '_blank' : '_self', 'noopener'); return; }
        case 'setVar': {
          if (!st.name) return;
          let v;
          if (st.mode === 'toggle') v = !truthy(this.state[st.name]);
          else if (st.mode === 'clear') v = '';
          else v = value(st.value == null ? '' : st.value, S, this.ctxRaw);
          this.setState({ [st.name]: v });
          return;
        }
        case 'api': {
          const a = this.apiById(st.api);
          if (!a) throw new Error('This step uses a data source that was deleted.');
          const res = await this.request(a, S, extra.values);
          extra.result = res;
          this.data[a.id] = { status: 'ok', key: this.requestKey(a, S), data: res };
          if (st.saveTo) this.setState({ [st.saveTo]: res });
          if (st.message) toast(fill(st.message, Object.assign({}, S, { result: res }), this.ctxRaw), 'success');
          if (st.reload) this.reload(st.reload); else this.scheduleRender();
          return;
        }
        case 'email': {
          const res = await this.sendEmail(st, extra.values || {}, S, extra.secret);
          extra.result = res;
          if (st.message) toast(fill(st.message, S, this.ctxRaw), 'success');
          return;
        }
        case 'refresh': if (st.api) this.reload(st.api); return;
        case 'toast': toast(fill(st.text, S, this.ctxRaw), st.kind || 'success'); return;
        case 'confirm': if (!window.confirm(fill(st.text, S, this.ctxRaw) || 'Are you sure?')) return false; return;
        case 'scrollTop': { const se = this.opts.scrollEl; if (se) se.scrollTo({ top: 0, behavior: 'smooth' }); else window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        case 'login': {
          await this.login(extra.values || {});
          toast(st.message || ('Welcome, ' + ((this.auth.user && this.auth.user.name) || 'back') + '!'), 'success');
          if (!later('go')) {
            const target = this.afterLoginPath;
            this.afterLoginPath = null;
            if (target) this.navigate(target); else { const pg = this.pageById(au.afterLogin) || this.homePage(); this.go(pg.id); }
          } else this.render();
          return;
        }
        case 'signup': {
          const r = await this.signup(extra.values || {});
          if (r.loggedIn) {
            toast(st.message || 'Your account is ready — welcome!', 'success');
            if (!later('go')) { const pg = this.pageById(au.afterLogin) || this.homePage(); this.go(pg.id); }
          } else {
            toast('Account created! Please log in.', 'success');
            if (!later('go')) { const lp = this.pageById(au.loginPage); if (lp) this.go(lp.id); }
          }
          return;
        }
        case 'logout': this.logout(); return;
        default: return;
      }
    }
  }

  /* ================= stylesheet ================= */
  const CSS = `
.nb-app{container-type:inline-size;container-name:nbapp;font-family:var(--nb-font);color:var(--nb-text);background:var(--nb-bg);min-height:100%;line-height:1.55;font-size:16px;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column}
.nb-app *,.nb-app *::before,.nb-app *::after{box-sizing:border-box}
.nb-app .nb-zone-page{flex:1;display:flex;flex-direction:column}
.nb-app img{max-width:100%}
.nb-h{margin:0 0 .35em;line-height:1.2;font-weight:700;letter-spacing:-.015em;font-family:var(--nb-hfont)}
.nb-h1{font-size:clamp(2rem,5.2cqi,3.25rem);letter-spacing:-.025em}.nb-h2{font-size:clamp(1.55rem,3.4cqi,2.2rem)}.nb-h3{font-size:1.3rem}.nb-h4{font-size:1.08rem}
.nb-box>.nb-h,.nb-item>.nb-h{margin-bottom:0}
.nb-text{white-space:pre-line;margin:0;overflow-wrap:anywhere}
.nb-muted{color:var(--nb-muted)}
.nb-box{display:flex;flex-direction:column;gap:var(--gap,16px);min-width:0}
.nb-l-row{flex-direction:row;flex-wrap:wrap}
.nb-l-grid{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr))}
.nb-al-start{align-items:flex-start}.nb-al-center{align-items:center}.nb-al-end{align-items:flex-end}.nb-al-stretch{align-items:stretch}
.nb-l-stack.nb-al-center{text-align:center}.nb-l-stack.nb-al-end{text-align:right}
.nb-js-start{justify-content:flex-start}.nb-js-center{justify-content:center}.nb-js-end{justify-content:flex-end}.nb-js-between{justify-content:space-between}
.nb-l-stack.nb-al-stretch>.nb-btn:not(.nb-btn-full),.nb-l-stack.nb-al-stretch>.nb-badge,.nb-form>.nb-badge{align-self:flex-start}
.nb-l-row>.nb-box,.nb-l-row>.nb-list,.nb-l-row>.nb-form,.nb-l-row>.nb-table-wrap,.nb-l-row>.nb-img,.nb-l-row>.nb-img-ph{flex:1 1 260px}
.nb-boxed{padding-left:max(20px,calc((100% - 1140px) / 2));padding-right:max(20px,calc((100% - 1140px) / 2))}
.nb-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;font:inherit;font-weight:600;border-radius:var(--nb-radius);border:1.5px solid transparent;cursor:pointer;transition:filter .15s,transform .06s,background .15s;text-decoration:none;white-space:nowrap;line-height:1.2;text-align:center}
.nb-btn-s{padding:7px 14px;font-size:.875rem}.nb-btn-m{padding:11px 20px}.nb-btn-l{padding:15px 30px;font-size:1.07rem}
.nb-btn-primary{background:var(--nb-primary);color:#fff}
.nb-btn-secondary{background:color-mix(in srgb,var(--nb-primary) 13%,transparent);color:var(--nb-primary)}
.nb-btn-outline{border-color:currentColor;color:var(--nb-primary);background:transparent}
.nb-btn-white{background:#fff;color:#0f172a}
.nb-btn-ghost{background:transparent;color:inherit}
.nb-btn-ghost:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
.nb-btn-danger{background:#dc2626;color:#fff}
.nb-btn-link{background:none;padding:0;color:var(--nb-primary);text-decoration:underline;border:0;border-radius:0}
.nb-btn:hover{filter:brightness(.94)}.nb-btn:active{transform:translateY(1px)}
.nb-btn:disabled{opacity:.7;cursor:progress}
.nb-btn-full{width:100%}
.nb-busy::before{content:"";width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:nb-spin .7s linear infinite}
@keyframes nb-spin{to{transform:rotate(360deg)}}
.nb-img{display:block;width:100%;object-fit:cover;border-radius:inherit}
.nb-img-broken{min-height:120px;background:#f1f5f9}
.nb-img-ph{display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;background:color-mix(in srgb,var(--nb-text) 5%,transparent);color:var(--nb-muted);min-height:140px;border-radius:calc(var(--nb-radius) * .8);font-size:.9rem;width:100%}
.nb-badge{display:inline-flex;align-items:center;width:max-content;max-width:100%;padding:3px 10px;border-radius:999px;font-size:.78rem;font-weight:600;line-height:1.5;background:color-mix(in srgb,var(--nb-primary) 13%,transparent);color:var(--nb-primary)}
.nb-badge-green{background:#dcfce7;color:#166534}.nb-badge-orange{background:#ffedd5;color:#9a3412}.nb-badge-red{background:#fee2e2;color:#991b1b}.nb-badge-gray{background:#f1f5f9;color:#475569}.nb-badge-blue{background:#dbeafe;color:#1e40af}
.nb-alert{padding:12px 16px;border-radius:calc(var(--nb-radius) * .8);border:1px solid;font-size:.95rem;margin:0}
.nb-form>.nb-alert{margin-bottom:14px}
.nb-alert-info{background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a}.nb-alert-success{background:#f0fdf4;border-color:#bbf7d0;color:#14532d}.nb-alert-warning{background:#fffbeb;border-color:#fde68a;color:#78350f}.nb-alert-error{background:#fef2f2;border-color:#fecaca;color:#7f1d1d}
.nb-divider{border:0;border-top:1px solid var(--nb-border);margin:8px 0;width:100%}
.nb-video{position:relative;width:100%;aspect-ratio:16/9;border-radius:var(--nb-radius);overflow:hidden;background:#000}
.nb-video iframe,.nb-video video{position:absolute;inset:0;width:100%;height:100%;border:0}
.nb-video .nb-img-ph{position:absolute;inset:0;border-radius:0;background:#0f172a;color:#94a3b8}
.nb-shadow-s{box-shadow:0 1px 3px rgba(15,23,42,.08),0 1px 2px rgba(15,23,42,.04)}.nb-shadow-m{box-shadow:0 6px 20px rgba(15,23,42,.09)}.nb-shadow-l{box-shadow:0 18px 50px rgba(15,23,42,.16)}
.nb-nav{display:flex;align-items:center;gap:14px;padding:12px max(20px,calc((100% - 1140px) / 2));background:var(--nb-surface);border-bottom:1px solid var(--nb-border);flex-wrap:wrap;z-index:20}
.nb-sticky{position:sticky;top:0}
.nb-brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:1.15rem;color:inherit;text-decoration:none;margin-right:auto;letter-spacing:-.01em}
.nb-brand img{height:32px;width:auto}
.nb-links{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.nb-link{padding:8px 12px;border-radius:8px;color:inherit;text-decoration:none;font-weight:500;opacity:.78}
.nb-link:hover{opacity:1;background:color-mix(in srgb,var(--nb-text) 6%,transparent)}
.nb-link.active{opacity:1;color:var(--nb-primary);background:color-mix(in srgb,var(--nb-primary) 10%,transparent)}
.nb-authbox{display:flex;align-items:center;gap:8px;margin-left:8px}
.nb-hi{font-size:.9rem;color:var(--nb-muted)}
.nb-burger{display:none;background:none;border:1px solid var(--nb-border);border-radius:8px;font-size:1.2rem;padding:4px 10px;cursor:pointer;color:inherit}
.nb-list{display:grid;gap:20px;min-width:0;align-items:stretch}
.nb-list-grid{grid-template-columns:repeat(var(--cols,3),minmax(0,1fr))}
.nb-list-list{grid-template-columns:minmax(0,1fr)}
.nb-item{min-width:0;display:flex;flex-direction:column;gap:10px}
.nb-item>.nb-box:only-child{flex:1}
.nb-item.nb-clickable>*{transition:transform .15s,box-shadow .15s}
.nb-item.nb-clickable:hover>*{transform:translateY(-3px)}
.nb-clickable{cursor:pointer}
.nb-dim{opacity:.6;transition:opacity .2s}
.nb-span,.nb-empty,.nb-skels,.nb-more{grid-column:1/-1}
.nb-more{justify-self:center;margin-top:6px}
.nb-empty{padding:32px;text-align:center;color:var(--nb-muted);border:1.5px dashed var(--nb-border);border-radius:var(--nb-radius)}
.nb-skels{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:20px}
.nb-skel{height:180px;border-radius:var(--nb-radius);background:linear-gradient(90deg,color-mix(in srgb,var(--nb-text) 6%,transparent) 25%,color-mix(in srgb,var(--nb-text) 11%,transparent) 50%,color-mix(in srgb,var(--nb-text) 6%,transparent) 75%);background-size:200% 100%;animation:nb-shimmer 1.2s infinite}
@keyframes nb-shimmer{to{background-position:-200% 0}}
.nb-table-wrap{overflow-x:auto;border:1px solid var(--nb-border);border-radius:var(--nb-radius);background:var(--nb-surface);width:100%}
.nb-table-wrap>.nb-more{display:flex;margin:8px auto}
.nb-table{width:100%;border-collapse:collapse;font-size:.95rem}
.nb-table th{text-align:left;font-weight:600;padding:12px 14px;white-space:nowrap;font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;color:var(--nb-muted);background:color-mix(in srgb,var(--nb-text) 3%,transparent)}
.nb-table td{padding:12px 14px;border-top:1px solid var(--nb-border);vertical-align:middle}
.nb-table tr.nb-clickable:hover td{background:color-mix(in srgb,var(--nb-primary) 6%,transparent)}
.nb-table img{width:42px;height:42px;object-fit:cover;border-radius:8px;display:block}
.nb-empty-cell{text-align:center;color:var(--nb-muted);padding:28px!important}
.nb-form{display:flex;flex-direction:column;min-width:0;gap:0}
.nb-form>.nb-btn{margin-top:4px}
.nb-field{display:flex;flex-direction:column;gap:6px;margin-bottom:14px;min-width:0;text-align:left}
.nb-label{font-size:.9rem;font-weight:600}
.nb-input{font:inherit;width:100%;padding:11px 14px;border:1.5px solid var(--nb-border);border-radius:calc(var(--nb-radius) * .75);background:var(--nb-surface);color:var(--nb-text);outline:none;transition:border-color .15s,box-shadow .15s}
.nb-input:focus{border-color:var(--nb-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--nb-primary) 22%,transparent)}
textarea.nb-input{resize:vertical}
.nb-invalid .nb-input{border-color:#dc2626}
.nb-invalid .nb-input:focus{box-shadow:0 0 0 3px rgba(220,38,38,.18)}
.nb-error{color:#dc2626;font-size:.84rem}
.nb-help{color:var(--nb-muted);font-size:.84rem}
.nb-check{display:flex;gap:10px;align-items:flex-start;font-size:.95rem;cursor:pointer}
.nb-checkbox{width:18px;height:18px;margin-top:3px;accent-color:var(--nb-primary)}
.nb-pass{position:relative}.nb-pass .nb-input{padding-right:64px}
.nb-eye{position:absolute;right:6px;top:50%;transform:translateY(-50%);background:none;border:0;cursor:pointer;font:600 .78rem/1 system-ui,sans-serif;color:var(--nb-muted);padding:8px}
.nb-404{text-align:center;padding:96px 20px;display:flex;flex-direction:column;align-items:center;gap:8px}
.nb-hint{font-size:.85rem;color:var(--nb-muted);background:color-mix(in srgb,var(--nb-primary) 7%,transparent);border-radius:8px;padding:8px 12px}
.nb-toasts{position:fixed;z-index:2147483000;right:16px;bottom:16px;display:flex;flex-direction:column;gap:8px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:none}
.nb-toast{background:#0f172a;color:#fff;padding:12px 16px;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.25);font-size:.92rem;max-width:360px;border-left:4px solid #60a5fa;animation:nb-in .2s ease-out;transition:opacity .3s,transform .3s}
.nb-toast-success{border-left-color:#22c55e}.nb-toast-error{border-left-color:#ef4444}
.nb-out{opacity:0;transform:translateY(8px)}
@keyframes nb-in{from{opacity:0;transform:translateY(8px)}}
@container nbapp (max-width:760px){
  .nb-l-grid:not(.nb-cols-1),.nb-list-grid:not(.nb-cols-1){grid-template-columns:repeat(2,minmax(0,1fr))}
  .nb-l-row.nb-mstack{flex-direction:column;align-items:stretch}
  .nb-l-row.nb-mstack>*{flex-basis:auto}
  .nb-burger{display:block}
  .nb-links{display:none;width:100%;flex-direction:column;align-items:stretch;padding-top:6px}
  .nb-nav.open .nb-links{display:flex}
  .nb-authbox{margin:6px 0 0}
  .nb-hide-m{display:none!important}
}
@container nbapp (min-width:761px){.nb-hide-d{display:none!important}}
@container nbapp (max-width:520px){
  .nb-l-grid,.nb-list-grid{grid-template-columns:minmax(0,1fr)!important}
  .nb-boxed{padding-left:18px;padding-right:18px}
}
.nb-edit .nb-zone{position:relative;min-height:10px}
.nb-edit .nb-zone:empty::before{content:attr(data-empty);display:flex;align-items:center;justify-content:center;text-align:center;padding:14px;margin:8px;border:2px dashed #cbd5e1;border-radius:10px;color:#94a3b8;font:500 12.5px/1.4 system-ui,sans-serif;background:rgba(248,250,252,.6)}
.nb-edit .nb-zone-page:empty::before{min-height:360px;font-size:14px}
.nb-edit .nb-zone-off{opacity:.3}
.nb-edit .nb-box:empty,.nb-edit .nb-form:empty,.nb-edit .nb-item:empty{min-height:72px;outline:1.5px dashed #cbd5e1;outline-offset:-2px;display:flex;align-items:center;justify-content:center}
.nb-edit .nb-box:empty::after,.nb-edit .nb-form:empty::after{content:"Drop blocks here";color:#94a3b8;font:500 12px system-ui,sans-serif}
.nb-edit .nb-item:empty::after{content:"Drop blocks here — they repeat for every item";color:#94a3b8;font:500 12px system-ui,sans-serif;padding:8px;text-align:center}
.nb-edit .nb-cond{opacity:.42}
.nb-edit .nb-ghost{opacity:.5;pointer-events:none}
.nb-edit .nb-video::after{content:"";position:absolute;inset:0}
.nb-edit a,.nb-edit button,.nb-edit input,.nb-edit select,.nb-edit textarea,.nb-edit label{cursor:default}
.nb-edit [contenteditable="true"],.nb-edit [contenteditable="plaintext-only"]{outline:2px solid #6366f1;outline-offset:2px;cursor:text;user-select:text}
`;

  function injectCss() {
    if (document.getElementById('nb-runtime-css')) return;
    const s = document.createElement('style');
    s.id = 'nb-runtime-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ================= public API ================= */
  return {
    version: '1.0.0',
    css: CSS,
    components: C,
    mount(root, project, opts) { injectCss(); return new App(root, project, opts); },
    /* a hidden engine for testing APIs and logins from the editor */
    headless(project) { return new App(null, project, { mode: 'live', router: 'memory' }); },
    fill, value, evalExpr, getPath, test, toList, findArrays, findDeep, findUser, niceUser, jwtExp, errorText, parseStatic, hasTokens, store, filters: Object.keys(FILTERS)
  };
}
if (typeof window !== 'undefined') window.createNoCodeRuntime = createNoCodeRuntime;
