/* =====================================================================
   Portfolio 2.0 – dynamic projects from Netlify
   ---------------------------------------------------------------------
   Data flow (first one that works wins):
     1. /.netlify/functions/sites   live data (token stays on the server)
     2. data/sites.json             static snapshot (built by scripts/build.js)
   Optional extras are merged from data/overrides.json (description,
   category, role, hand-picked tech, local fallback images, hidden...).
   Any field without data is simply not rendered.
   ===================================================================== */
(function () {
  'use strict';

  var d = document;
  var grid = d.getElementById('pf-grid');
  if (!grid) return;

  var CONFIG = {
    liveEndpoint: '/.netlify/functions/sites',
    staticEndpoint: 'data/sites.json',
    overridesUrl: 'data/overrides.json',
    thumbPath: '/image.png',          // thumbnail = {{site url}}/image.png
    useNetlifyScreenshot: false,      // true = use Netlify's own screenshot before the dummy image
    pageSize: 24,
    liveTimeout: 9000,
    newDays: 60,
    cacheKey: 'pf_cache_v2',
    defaultSubtitle: 'Websites and web apps I have designed, built and shipped'
  };

  /* ------------------------------------------------------------------
     tiny helpers
  ------------------------------------------------------------------ */
  function $(sel, ctx) { return (ctx || d).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || d).querySelectorAll(sel)); }

  function h(tag, props, kids) {
    var e = d.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else e.setAttribute(k, v === true ? '' : v);
      });
    }
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === 'string' ? d.createTextNode(c) : c);
    });
    return e;
  }

  function safeUrl(u) {
    if (!u || typeof u !== 'string') return null;
    try { var x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; }   // absolute http(s) only
    catch (e) { return null; }
  }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
  function hash(str) { var n = 0; for (var i = 0; i < str.length; i++) n = (n * 31 + str.charCodeAt(i)) >>> 0; return n; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function store(get, key, val) {
    try { if (get) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { /* storage blocked */ }
    return null;
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var t = Date.parse(iso); if (isNaN(t)) return '';
    try { return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(t)); }
    catch (e) { return new Date(t).toDateString(); }
  }
  function play(fn) { try { if (typeof window[fn] === 'function') window[fn](); } catch (e) { /* audio blocked */ } }

  /* ------------------------------------------------------------------
     state
  ------------------------------------------------------------------ */
  var GROUPS = [
    { key: 'tech',     param: 'tech',   label: 'Technology', get: function (s) { return s.techs; } },
    { key: 'category', param: 'type',   label: 'Type',       get: function (s) { return s.category ? [s.category] : []; } },
    { key: 'year',     param: 'year',   label: 'Year',       get: function (s) { return s.year ? [String(s.year)] : []; }, numericDesc: true },
    { key: 'domain',   param: 'domain', label: 'Domain',     get: function (s) { return s.domainKind ? [s.domainKind] : []; } },
    { key: 'repo',     param: 'repo',   label: 'Source',     get: function (s) { return s.repoKind ? [s.repoKind] : []; } },
    { key: 'status',   param: 'status', label: 'Status',     get: function (s) { return s.statusLabel ? [s.statusLabel] : []; } },
    { key: 'role',     param: 'role',   label: 'My role',    get: function (s) { return s.role ? [s.role] : []; } },
    { key: 'tag',      param: 'tag',    label: 'Tags',       get: function (s) { return s.tags; } }
  ];

  var state = {
    q: '', sort: 'newest', view: store(true, 'pf_view') === 'list' ? 'list' : 'grid',
    techAll: false, limit: CONFIG.pageSize,
    sel: {}, expanded: {}
  };
  GROUPS.forEach(function (g) { state.sel[g.key] = new Set(); });

  var all = [];          // every prepared site
  var shown = [];        // filtered + sorted
  var rawSig = '';       // signature of last data (avoid pointless re-render)
  var bad = Object.create(null);     // image URLs known to fail
  var nav = { open: false, list: [], index: -1 };
  var baseTitle = d.title;
  var loaded = false;

  /* ------------------------------------------------------------------
     data preparation  (raw Netlify record + overrides -> site object)
  ------------------------------------------------------------------ */
  function shortTitle(t) {
    if (!t) return '';
    var first = t.split(/\s[|\u2013\u2014-]\s/)[0].trim();
    if (first.length < 3) first = t;
    return first.length > 60 ? first.slice(0, 57) + '\u2026' : first;
  }

  function uniq(arr) {
    var seen = Object.create(null), out = [];
    (arr || []).forEach(function (v) {
      if (!v) return; var k = String(v).toLowerCase();
      if (!seen[k]) { seen[k] = 1; out.push(String(v)); }
    });
    return out;
  }

  function prepare(rawSites, overrides) {
    overrides = overrides || {};
    var extras = Array.isArray(overrides.__extra) ? overrides.__extra : [];
    var out = [];
    rawSites.concat(extras).forEach(function (r, idx) {
      if (!r || (!r.name && !r.title)) return;
      var s = Object.assign({ techs: [], tags: [], domainAliases: [] }, r);
      var ov = overrides[s.name] || overrides[s.slug];
      if (ov && typeof ov === 'object') {
        ['title', 'description', 'category', 'client', 'role', 'duration', 'url', 'image',
         'fallbackImage', 'fallbackImageLarge', 'featured', 'order', 'hidden'].forEach(function (k) {
          if (ov[k] !== undefined && ov[k] !== null && ov[k] !== '') s[k] = ov[k];
        });
        s.techs = uniq([].concat(ov.techs || [], s.techs || []));
        s.tags = uniq([].concat(ov.tags || [], s.tags || []));
        if (Array.isArray(ov.links)) s.links = ov.links;
      }
      if (s.hidden) return;

      s.name = s.name || s.slug;
      s.slug = (s.slug || s.name).toString().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      // title: override > site's own <title> > prettified Netlify name
      if (!(ov && ov.title)) s.title = shortTitle(s.siteTitle) || s.title || s.name;
      s.url = safeUrl(s.url) || safeUrl(s.netlifyUrl);
      s.repoUrl = safeUrl(s.repoUrl);
      s.host = s.url ? hostOf(s.url) : '';
      s.techs = uniq(s.techs);
      s.tags = uniq(s.tags);
      s.created = Date.parse(s.createdAt) || 0;
      s.updated = Math.max(Date.parse(s.updatedAt) || 0, Date.parse(s.publishedAt) || 0);
      s.year = s.created ? new Date(s.created).getFullYear() : null;
      s.isNew = s.created && (Date.now() - s.created) < CONFIG.newDays * 864e5;
      s.order = typeof s.order === 'number' ? s.order : 1000 + idx;
      s.featured = !!s.featured;
      s.domainKind = s.source === 'netlify' || /\.netlify\.app$/.test(s.host)
        ? (s.customDomain ? 'Custom domain' : 'netlify.app') : (s.url ? 'External host' : null);
      s.repoKind = s.repoUrl ? (cap(s.repoProvider) || hostOf(s.repoUrl)) : (s.source === 'netlify' ? 'No repo linked' : null);
      s.statusLabel = s.reachable === false ? 'Unreachable'
        : (s.state ? (s.state === 'current' ? 'Live' : cap(s.state)) : null);
      s.hay = [s.title, s.name, s.description, s.category, s.client, s.role, s.host, s.techs.join(' '),
               s.tags.join(' '), (s.keywords || []).join(' ')].join(' ').toLowerCase();
      out.push(s);
    });
    return out;
  }

  /* ------------------------------------------------------------------
     images:  {{site url}}/image.png  ->  local fallback  ->  dummy
  ------------------------------------------------------------------ */
  var dummyCache = Object.create(null);
  function dummy(s) {
    if (dummyCache[s.slug]) return dummyCache[s.slug];
    var name = s.title || s.name || 'Site';
    var hue = hash(name) % 360, hue2 = (hue + 42) % 360;
    var ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase() || 'W';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 540">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(' + hue + ',62%,46%)"/>' +
      '<stop offset="1" stop-color="hsl(' + hue2 + ',68%,28%)"/></linearGradient></defs>' +
      '<rect width="540" height="540" fill="url(#g)"/>' +
      '<rect x="90" y="120" width="360" height="270" rx="14" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="4"/>' +
      '<path d="M90 164h360" stroke="#fff" stroke-opacity=".28" stroke-width="4"/>' +
      '<circle cx="118" cy="142" r="7" fill="#fff" fill-opacity=".4"/><circle cx="142" cy="142" r="7" fill="#fff" fill-opacity=".4"/><circle cx="166" cy="142" r="7" fill="#fff" fill-opacity=".4"/>' +
      '<text x="270" y="300" text-anchor="middle" font-family="Outfit,Arial,sans-serif" font-size="112" font-weight="700" fill="#fff">' + esc(ini) + '</text>' +
      (s.host ? '<text x="270" y="440" text-anchor="middle" font-family="Outfit,Arial,sans-serif" font-size="26" fill="#fff" fill-opacity=".75">' + esc(s.host) + '</text>' : '') +
      '</svg>';
    return (dummyCache[s.slug] = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }

  function imageCandidates(s, large) {
    var c = [];
    if (s.image) c.push(s.image);
    if (s.url) c.push(s.url.replace(/\/+$/, '') + CONFIG.thumbPath);
    var fb = large ? (s.fallbackImageLarge || s.fallbackImage) : (s.fallbackImage || s.fallbackImageLarge);
    if (fb) c.push(fb);
    if (CONFIG.useNetlifyScreenshot && s.screenshotUrl) c.push(s.screenshotUrl);
    return c.filter(function (u) { return !bad[u]; });
  }

  function setImage(img, s, large) {
    var list = imageCandidates(s, large), i = 0;
    function next() {
      if (i < list.length) { img.src = list[i++]; }
      else { img.onerror = null; img.src = dummy(s); }
    }
    img.onerror = function () { if (list[i - 1]) bad[list[i - 1]] = 1; next(); };
    next();
  }

  /* ------------------------------------------------------------------
     filtering / sorting
  ------------------------------------------------------------------ */
  function matches(s, except) {
    if (state.q) {
      var tokens = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      for (var t = 0; t < tokens.length; t++) if (s.hay.indexOf(tokens[t]) === -1) return false;
    }
    for (var i = 0; i < GROUPS.length; i++) {
      var g = GROUPS[i];
      if (g.key === except) continue;
      var sel = state.sel[g.key];
      if (!sel.size) continue;
      var vals = g.get(s);
      var ok;
      if (g.key === 'tech' && state.techAll) {
        ok = true; sel.forEach(function (v) { if (vals.indexOf(v) === -1) ok = false; });
      } else {
        ok = vals.some(function (v) { return sel.has(v); });
      }
      if (!ok) return false;
    }
    return true;
  }

  function byOrder(a, b) { return a.order - b.order; }
  function comparator() {
    switch (state.sort) {
      case 'updated': return function (a, b) { return (b.updated || 0) - (a.updated || 0) || byOrder(a, b); };
      case 'oldest':  return function (a, b) { return (a.created || 1e15) - (b.created || 1e15) || byOrder(b, a); };
      case 'name':    return function (a, b) { return a.title.localeCompare(b.title); };
      case 'name-desc': return function (a, b) { return b.title.localeCompare(a.title); };
      default:        return function (a, b) {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return (b.created || 0) - (a.created || 0) || byOrder(a, b);
      };
    }
  }

  var facets = [];   // [{group, values:[{v,total}]}]
  function buildFacets() {
    facets = [];
    GROUPS.forEach(function (g) {
      var totals = Object.create(null);
      all.forEach(function (s) { g.get(s).forEach(function (v) { totals[v] = (totals[v] || 0) + 1; }); });
      var vals = Object.keys(totals);
      if (vals.length < 2) { state.sel[g.key].clear(); return; }       // nothing to filter on -> hide group
      vals.sort(function (a, b) {
        if (g.numericDesc) return +b - +a;
        return totals[b] - totals[a] || a.localeCompare(b);
      });
      // drop selections that don't exist in this dataset
      state.sel[g.key].forEach(function (v) { if (!(v in totals)) state.sel[g.key].delete(v); });
      facets.push({ group: g, values: vals.map(function (v) { return { v: v, total: totals[v] }; }) });
    });
  }

  function selectedCount() {
    var n = 0; GROUPS.forEach(function (g) { n += state.sel[g.key].size; }); return n;
  }

  /* ------------------------------------------------------------------
     rendering – toolbar / chips
  ------------------------------------------------------------------ */
  var elSearch = $('#pf-search'), elClear = $('#pf-search-clear'), elSort = $('#pf-sort');
  var elFilterBtn = $('#pf-filter-toggle'), elFilterCount = $('#pf-filter-count'), elFilters = $('#pf-filters');
  var elGroups = $('#pf-groups'), elActive = $('#pf-active'), elResult = $('#pf-result');
  var elMore = $('#pf-more'), elEmpty = $('#pf-empty'), elViewGrid = $('#pf-view-grid'), elViewList = $('#pf-view-list');
  var elReset = $('#pf-reset'), elSubtitle = $('#pf-subtitle'), elToast = $('#pf-toast');

  function renderGroups() {
    elGroups.textContent = '';
    facets.forEach(function (f) {
      var g = f.group, sel = state.sel[g.key];
      // faceted counts: apply every filter except this group's own
      var counts = Object.create(null);
      all.forEach(function (s) {
        if (!matches(s, g.key)) return;
        g.get(s).forEach(function (v) { counts[v] = (counts[v] || 0) + 1; });
      });
      var LIMIT = 14, open = state.expanded[g.key];
      var vals = f.values.filter(function (o, i) { return open || i < LIMIT || sel.has(o.v); });

      var head = h('div', { class: 'pf-group-head' }, [h('legend', { text: g.label })]);
      if (g.key === 'tech') {
        var cb = h('input', { type: 'checkbox', id: 'pf-tech-all' });
        cb.checked = state.techAll;
        head.appendChild(h('label', { class: 'pf-switch', title: 'Show only projects that use ALL selected technologies' }, [cb, h('span', { text: 'Match all' })]));
      }
      var chips = h('div', { class: 'pf-chips' });
      vals.forEach(function (o) {
        var n = counts[o.v] || 0, on = sel.has(o.v);
        var b = h('button', {
          type: 'button', class: 'pf-chip' + (on ? ' is-on' : ''), 'aria-pressed': on ? 'true' : 'false',
          'data-g': g.key, 'data-v': o.v, disabled: (!on && n === 0) ? true : null
        }, [h('span', { text: o.v }), h('em', { text: String(n) })]);
        chips.appendChild(b);
      });
      var fs = h('fieldset', { class: 'pf-group' }, [head, chips]);
      if (f.values.length > LIMIT) {
        fs.appendChild(h('button', {
          type: 'button', class: 'pf-link', 'data-more': g.key,
          text: open ? 'Show fewer' : 'Show all ' + f.values.length
        }));
      }
      elGroups.appendChild(fs);
    });
    var n = selectedCount();
    elFilterCount.textContent = String(n);
    elFilterCount.hidden = !n;
    elFilterBtn.classList.toggle('has-active', n > 0);
    elFilterBtn.hidden = facets.length === 0;
  }

  function renderActive() {
    elActive.textContent = '';
    function pill(label, onClick) {
      var b = h('button', { type: 'button', class: 'pf-pill', 'aria-label': 'Remove filter ' + label }, [h('span', { text: label }), h('i', { 'aria-hidden': 'true', text: '\u00d7' })]);
      b.addEventListener('click', onClick);
      elActive.appendChild(b);
    }
    if (state.q) pill('\u201c' + state.q + '\u201d', function () { setQuery(''); elSearch.value = ''; });
    facets.forEach(function (f) {
      state.sel[f.group.key].forEach(function (v) {
        pill(f.group.label + ': ' + v, function () { state.sel[f.group.key].delete(v); refresh(); });
      });
    });
    var any = !!state.q || selectedCount() > 0;
    elReset.hidden = !any;
  }

  function renderCount() {
    var total = all.length, n = shown.length;
    if (!total) { elResult.textContent = ''; return; }
    elResult.textContent = (n === total)
      ? total + (total === 1 ? ' project' : ' projects')
      : 'Showing ' + n + ' of ' + total + ' projects';
  }

  /* ------------------------------------------------------------------
     rendering – grid
  ------------------------------------------------------------------ */
  function card(s) {
    var img = h('img', { alt: 'Preview of ' + s.title, loading: 'lazy', decoding: 'async', width: '540', height: '540' });
    setImage(img, s, false);

    var techLine = s.techs.slice(0, 3).join(' \u00b7 ');
    var a = h('a', { class: 'pf-card', href: '#project/' + s.slug, 'data-slug': s.slug,
                     'aria-label': s.title + (s.category ? ' \u2013 ' + s.category : '') }, [
      img,
      h('div', { class: 'pf-cap' }, [h('strong', { text: s.title }), techLine ? h('small', { text: techLine }) : null]),
      s.isNew ? h('span', { class: 'pf-badge', text: 'New' }) : (s.featured ? h('span', { class: 'pf-badge', text: 'Featured' }) : null),
      h('div', { class: 'pf-meta' }, [
        h('h3', { text: s.title }),
        s.description ? h('p', { text: s.description }) : null,
        s.techs.length ? h('div', { class: 'pf-tags' }, s.techs.slice(0, 6).map(function (t) { return h('span', { text: t }); })) : null,
        (s.host || s.year) ? h('small', { text: [s.host, s.year].filter(Boolean).join(' \u00b7 ') }) : null
      ])
    ]);
    var overlay = h('div', { class: 'title' }, [
      h('div', { class: 'pf-ov' }, [h('span', { text: s.title }), s.host ? h('small', { text: s.host }) : null])
    ]);
    return h('li', { class: 'item pf-item' }, [a, overlay]);
  }

  function renderGrid() {
    grid.classList.remove('is-loading');
    grid.textContent = '';
    grid.classList.toggle('is-list', state.view === 'list');
    var frag = d.createDocumentFragment();
    shown.slice(0, state.limit).forEach(function (s) { frag.appendChild(card(s)); });
    grid.appendChild(frag);
    updateMore();
    elEmpty.hidden = shown.length > 0 || !loaded;
  }

  function updateMore() {
    var left = shown.length - grid.children.length;
    elMore.hidden = left <= 0;
    if (left > 0) elMore.textContent = 'Load ' + Math.min(left, CONFIG.pageSize) + ' more (' + left + ' left)';
  }

  function loadMore() {
    var from = grid.children.length;
    var frag = d.createDocumentFragment();
    shown.slice(from, from + CONFIG.pageSize).forEach(function (s) { frag.appendChild(card(s)); });
    grid.appendChild(frag);
    state.limit = grid.children.length;
    updateMore();
  }

  function showSkeleton() {
    grid.textContent = '';
    grid.classList.add('is-loading');
    for (var i = 0; i < 8; i++) grid.appendChild(h('li', { class: 'pf-skel', 'aria-hidden': 'true' }));
  }

  /* ------------------------------------------------------------------
     state <-> URL
  ------------------------------------------------------------------ */
  function readUrl() {
    var p = new URLSearchParams(location.search);
    state.q = (p.get('q') || '').slice(0, 120);
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('view') === 'list' || p.get('view') === 'grid') state.view = p.get('view');
    state.techAll = p.get('all') === '1';
    GROUPS.forEach(function (g) {
      var v = p.get(g.param);
      if (v) v.split('|').filter(Boolean).forEach(function (x) { state.sel[g.key].add(x); });
    });
    elSearch.value = state.q;
    elSort.value = ['newest', 'updated', 'oldest', 'name', 'name-desc'].indexOf(state.sort) > -1 ? state.sort : 'newest';
    state.sort = elSort.value;
  }

  function syncUrl() {
    try {
      var u = new URL(location.href);
      ['q', 'sort', 'view', 'all'].concat(GROUPS.map(function (g) { return g.param; })).forEach(function (k) { u.searchParams.delete(k); });
      if (state.q) u.searchParams.set('q', state.q);
      if (state.sort !== 'newest') u.searchParams.set('sort', state.sort);
      if (state.techAll && state.sel.tech.size > 1) u.searchParams.set('all', '1');
      GROUPS.forEach(function (g) {
        if (state.sel[g.key].size) u.searchParams.set(g.param, Array.from(state.sel[g.key]).join('|'));
      });
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------
     refresh pipeline
  ------------------------------------------------------------------ */
  function compute() {
    shown = all.filter(function (s) { return matches(s); }).sort(comparator());
  }

  function refresh(keepLimit) {
    if (!keepLimit) state.limit = CONFIG.pageSize;
    compute();
    syncUrl();
    renderGroups();
    renderActive();
    renderCount();
    renderGrid();
  }

  var qTimer;
  function setQuery(v) { state.q = v.trim(); elClear.hidden = !v; refresh(); }

  /* ------------------------------------------------------------------
     detail view  (replaces the 12 hard-coded project panels)
  ------------------------------------------------------------------ */
  var panel = $('#pf-detail');
  var gridSection = $('.portfolio-grid');

  function row(label, value) {
    if (value === null || value === undefined || value === '' || value === false) return null;
    return h('li', null, [h('span', { text: label + ' :' }), h('span', null, [typeof value === 'string' ? d.createTextNode(value) : value])]);
  }
  function link(href, text) {
    var u = safeUrl(href); if (!u) return text;
    return h('a', { class: 'accent', href: u, target: '_blank', rel: 'noopener noreferrer', text: text });
  }
  function actionBtn(label, href, isButton) {
    var inner = h('div', null, [h('span', { text: ' ' + label + ' ' }), h('span', { text: ' ' + label + ' ' })]);
    var el = isButton
      ? h('button', { type: 'button', class: 'btn-secondary pf-share' }, [inner])
      : h('a', { class: 'btn-secondary', href: href, target: '_blank', rel: 'noopener noreferrer' }, [inner]);
    el.addEventListener('mouseenter', function () { play('hover2Play'); });
    return el;
  }

  function renderDetail(s) {
    var img = $('#pf-d-img');
    img.alt = 'Screenshot of ' + s.title;
    setImage(img, s, true);
    $('#pf-d-title').textContent = s.title;
    var kind = s.category || s.framework || '';
    var typeEl = $('#pf-d-type'); typeEl.textContent = kind; typeEl.hidden = !kind;

    var body = $('#pf-d-body'); body.textContent = '';
    if (s.description) body.appendChild(h('p', { class: 'pf-d-desc', text: s.description }));
    if (s.techs.length) body.appendChild(h('div', { class: 'pf-tags pf-tags-lg' }, s.techs.map(function (t) { return h('span', { text: t }); })));

    var updatedDiffers = s.updated && s.publishedAt && Math.abs(s.updated - Date.parse(s.publishedAt)) > 864e5;
    var rows = [
      row('Client', s.client && s.client !== s.title ? s.client : null),
      row('Role', s.role),
      row('Duration', s.duration),
      row('Framework', s.framework ? s.framework + (s.frameworkVersion ? ' ' + s.frameworkVersion : '') : null),
      row('Website', s.url ? link(s.url, s.host) : null),
      row('Custom domain', s.customDomain),
      row('Also at', (s.domainAliases || []).length ? s.domainAliases.slice(0, 3).join(', ') : null),
      row('Status', s.statusLabel),
      row('Created', fmtDate(s.createdAt)),
      row('Published', fmtDate(s.publishedAt)),
      row('Updated', updatedDiffers ? fmtDate(s.updatedAt) : null),
      row('Repository', s.repoUrl ? link(s.repoUrl, hostOf(s.repoUrl) + new URL(s.repoUrl).pathname.replace(/\/$/, '')) : null),
      row('Branch', s.branch),
      row('Commit', s.commitRef ? (s.commitUrl ? link(s.commitUrl, s.commitRef) : s.commitRef) : null),
      row('Build time', s.deployTime ? (s.deployTime < 60 ? s.deployTime + 's' : Math.floor(s.deployTime / 60) + 'm ' + (s.deployTime % 60) + 's') : null),
      row('Build', s.buildCommand ? h('code', { text: s.buildCommand }) : null),
      row('Publish dir', s.publishDir ? h('code', { text: s.publishDir }) : null),
      row('HTTPS', s.https ? 'Enabled' : null),
      row('Language', s.lang ? s.lang.toUpperCase() : null)
    ].filter(Boolean);
    if (rows.length) body.appendChild(h('ul', { class: 'pf-d-list' }, rows));

    var acts = h('div', { class: 'pf-actions' });
    if (s.url) acts.appendChild(actionBtn('Visit site', s.url));
    (s.links || []).forEach(function (l) { if (l && l.url && l.label) acts.appendChild(actionBtn(l.label, l.url)); });
    if (s.repoUrl) acts.appendChild(actionBtn('Source code', s.repoUrl));
    var share = actionBtn('Share', null, true);
    share.addEventListener('click', function () { shareProject(s); });
    acts.appendChild(share);
    body.appendChild(acts);

    panel.classList.toggle('no-prev', nav.index <= 0);
    panel.classList.toggle('no-next', nav.index >= nav.list.length - 1);
    d.title = s.title + ' \u2013 Project by Rajesh Chavda';
    var scroller = panel; scroller.scrollTop = 0;
  }

  function toast(msg) {
    if (!elToast) return;
    elToast.textContent = msg; elToast.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(function () { elToast.classList.remove('show'); }, 2200);
  }
  function shareProject(s) {
    var url = location.origin + location.pathname + '#project/' + s.slug;
    if (navigator.share) {
      navigator.share({ title: s.title, text: s.description || ('Check out ' + s.title), url: url }).catch(function () {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () { toast('Link copied'); }, function () { toast(url); });
    } else { toast(url); }
  }

  function layerSwap(opts) {
    // identical layer choreography to the original template
    var inactive = $('.not-active-layer'), active = $('.active-layer');
    if (!inactive || !active) return;
    inactive.classList.remove('not-active-layer'); inactive.classList.add('active-layer');
    active.classList.add('not-active-layer'); active.classList.remove('active-layer');
    if (opts === 'in') { inactive.classList.remove('opacity-0'); active.classList.add('opacity-0'); }
    if (opts === 'out') { inactive.classList.add('opacity-0'); active.classList.remove('opacity-0'); }
  }

  function findIndex(list, slug) {
    for (var i = 0; i < list.length; i++) if (list[i].slug === slug) return i;
    return -1;
  }

  function openDetail(slug, opts) {
    opts = opts || {};
    var list = shown.length ? shown : all;
    var idx = findIndex(list, slug);
    if (idx < 0) { list = all; idx = findIndex(list, slug); }
    if (idx < 0) return;
    nav.list = list.slice(); nav.index = idx; nav.open = true;
    play('clickPlay');
    renderDetail(nav.list[idx]);

    setTimeout(function () { gridSection.classList.add('to-top'); gridSection.classList.remove('active'); }, 200);
    setTimeout(function () { panel.classList.add('active'); }, 250);
    setTimeout(function () { layerSwap('in'); }, 300);
    setTimeout(function () { play('paperPlay'); }, 750);

    if (!opts.noPush) {
      try { history.pushState({ pf: slug }, '', location.pathname + location.search + '#project/' + slug); } catch (e) { /* ignore */ }
    }
  }

  function closeDetail() {
    if (!nav.open) return;
    nav.open = false;
    play('clickPlay');
    setTimeout(function () {
      var inactive = $('.not-active-layer'), active = $('.active-layer');
      if (!inactive || !active) return;
      inactive.classList.remove('not-active-layer'); inactive.classList.add('active-layer'); inactive.classList.add('opacity-0');
      active.classList.add('not-active-layer'); active.classList.remove('active-layer'); active.classList.remove('opacity-0');
    }, 300);
    setTimeout(function () {
      gridSection.classList.add('active'); gridSection.classList.remove('to-top');
      panel.classList.remove('active');
    }, 350);
    setTimeout(function () { play('paperPlay'); }, 750);
    d.title = baseTitle;
  }

  function stepDetail(dir) {
    var next = nav.index + dir;
    if (!nav.open || next < 0 || next >= nav.list.length) return;
    play('clickPlay');
    var details = $('.details', panel);
    setTimeout(function () { layerSwap(dir < 0 ? 'in' : 'out'); details.classList.add('pf-fade'); }, 300);
    setTimeout(function () {
      nav.index = next;
      var s = nav.list[next];
      renderDetail(s);
      details.classList.remove('pf-fade');
      try { history.replaceState({ pf: s.slug }, '', location.pathname + location.search + '#project/' + s.slug); } catch (e) { /* ignore */ }
    }, 350);
    setTimeout(function () { play('paperPlay'); }, 750);
  }

  /* globals referenced by the template's inline onclick attributes */
  window.openItem = function (el) { var a = el && (el.dataset ? el : null); if (a && a.dataset.slug) openDetail(a.dataset.slug); };
  window.TopProject = function () { stepDetail(-1); };
  window.BottomProject = function () { stepDetail(1); };
  window.backToPorfolio = function () {
    if (history.state && history.state.pf) history.back();   // popstate -> closeDetail()
    else {
      closeDetail();
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    }
  };

  function parseHash() {
    var m = /^#project\/([\w-]+)$/.exec(location.hash);
    return m ? m[1] : null;
  }

  function onPop() {
    var slug = parseHash();
    if (slug && loaded) {
      if (!nav.open) openDetail(slug, { noPush: true });
      else if (nav.list[nav.index] && nav.list[nav.index].slug !== slug) {
        var i = findIndex(nav.list, slug);
        if (i > -1) { nav.index = i; renderDetail(nav.list[i]); }
      }
    } else if (nav.open) { closeDetail(); }
  }

  var hashPending = false;
  function openFromHash() {
    var slug = parseHash();
    if (!slug || nav.open || hashPending) return;
    hashPending = true;
    var portfolioVisible = gridSection.classList.contains('active');
    if (!portfolioVisible) { var btn = $('#open-portfolio'); if (btn) btn.click(); }
    setTimeout(function () { hashPending = false; openDetail(slug, { noPush: true }); }, portfolioVisible ? 0 : 1000);
  }

  /* ------------------------------------------------------------------
     hover direction effect (original template effect, now delegated)
  ------------------------------------------------------------------ */
  var DIRS = ['top', 'right', 'bottom', 'left'];
  var DIR_CLASSES = [];
  ['in', 'out'].forEach(function (p) { DIRS.forEach(function (x) { DIR_CLASSES.push(p + '-' + x); }); });
  function direction(ev, li) {
    var r = li.getBoundingClientRect();
    var x = ev.pageX - (r.left + window.pageXOffset) - r.width / 2 * (r.width > r.height ? r.height / r.width : 1);
    var y = ev.pageY - (r.top + window.pageYOffset) - r.height / 2 * (r.height > r.width ? r.width / r.height : 1);
    return Math.round(Math.atan2(y, x) / 1.57079633 + 5) % 4;
  }
  function hoverFx(ev, kind) {
    if (window.innerWidth <= 767 || state.view === 'list') return;
    var li = ev.target.closest && ev.target.closest('.pf-item');
    if (!li || (ev.relatedTarget && li.contains(ev.relatedTarget))) return;
    DIR_CLASSES.forEach(function (c) { li.classList.remove(c); });
    li.classList.add(kind + '-' + DIRS[direction(ev, li)]);
    if (kind === 'in' && window.sound === true && window.mobile === false) {
      try { var a = window.hover3 || (typeof hover3 !== 'undefined' ? hover3 : null); if (a) { a.currentTime = 0; var p = a.play(); if (p && p.catch) p.catch(function () {}); } } catch (e) { /* ignore */ }
    }
  }

  /* ------------------------------------------------------------------
     SEO: keep JSON-LD ItemList in sync with real data
  ------------------------------------------------------------------ */
  function updateJsonLd() {
    var el = d.getElementById('ld-projects');
    if (!el) { el = d.createElement('script'); el.type = 'application/ld+json'; el.id = 'ld-projects'; d.head.appendChild(el); }
    var items = all.filter(function (s) { return s.url; }).slice(0, 100).map(function (s, i) {
      return { '@type': 'ListItem', position: i + 1, name: s.title, url: s.url };
    });
    el.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Projects by Rajesh Chavda', numberOfItems: items.length, itemListElement: items });
  }

  /* ------------------------------------------------------------------
     data loading   (cache -> live function -> static json)
  ------------------------------------------------------------------ */
  function fetchJson(url, timeout, noCache) {
    var ctl = 'AbortController' in window ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeout) : null;
    return fetch(url, { signal: ctl ? ctl.signal : undefined, headers: { Accept: 'application/json' }, cache: noCache ? 'no-cache' : 'default' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }
  function validate(data) {
    if (!data || !Array.isArray(data.sites)) throw new Error('Invalid payload');
    return data;
  }
  function loadSites() {
    var skipLive = false;
    try { skipLive = sessionStorage.getItem('pf_live') === '0'; } catch (e) { /* ignore */ }
    var live = skipLive ? Promise.reject(new Error('skip')) :
      fetchJson(CONFIG.liveEndpoint, CONFIG.liveTimeout).then(validate).catch(function (e) {
        try { sessionStorage.setItem('pf_live', '0'); } catch (x) { /* ignore */ }
        throw e;
      });
    return live.catch(function () {
      if (window.console && console.info) console.info('[portfolio] Live Netlify data unavailable - using data/sites.json. Check setup: /.netlify/functions/sites?check=1');
      return fetchJson(CONFIG.staticEndpoint, 8000, true).then(validate);
    });
  }
  function loadOverrides() {
    return fetchJson(CONFIG.overridesUrl, 6000, true).catch(function () { return {}; });
  }

  function applyData(payload, overrides, fromCache) {
    var sig = (payload.generatedAt || '') + '|' + payload.sites.length + '|' + JSON.stringify(overrides || {}).length;
    if (loaded && sig === rawSig && !fromCache) return;
    rawSig = sig;
    all = prepare(payload.sites, overrides);
    loaded = true;
    buildFacets();

    var n = all.length;
    if (elSubtitle) {
      elSubtitle.textContent = payload.source === 'netlify' && n
        ? n + ' live projects \u2013 synced automatically from Netlify'
        : CONFIG.defaultSubtitle;
    }
    var stat = d.getElementById('total-projects-about');
    if (stat && n) stat.textContent = n + '+';
    refresh(true);
    updateJsonLd();
    if (nav.open && nav.list[nav.index]) {
      var i = findIndex(all, nav.list[nav.index].slug);
      if (i > -1) { nav.list = shown.slice(); nav.index = Math.max(0, findIndex(nav.list, all[i].slug)); }
    }
  }

  function init() {
    readUrl();
    elClear.hidden = !state.q;

    // instant paint from last successful load
    var cached = null;
    try { cached = JSON.parse(store(true, CONFIG.cacheKey) || 'null'); } catch (e) { cached = null; }
    if (cached && cached.payload && Array.isArray(cached.payload.sites)) {
      applyData(cached.payload, cached.overrides, true);
    } else {
      showSkeleton();
    }

    Promise.all([loadSites(), loadOverrides()]).then(function (res) {
      applyData(res[0], res[1], false);
      if (res[0].source === 'netlify') store(false, CONFIG.cacheKey, JSON.stringify({ payload: res[0], overrides: res[1] }));
      openFromHash();
    }).catch(function () {
      if (!loaded) {
        grid.classList.remove('is-loading'); grid.textContent = '';
        elEmpty.hidden = false;
        $('strong', elEmpty).textContent = 'Could not load projects';
        $('span', elEmpty).textContent = 'Please check your connection and try again.';
      }
    });
    if (loaded) openFromHash();
  }

  /* ------------------------------------------------------------------
     events
  ------------------------------------------------------------------ */
  elSearch.addEventListener('input', function () {
    var v = elSearch.value; elClear.hidden = !v;
    clearTimeout(qTimer); qTimer = setTimeout(function () { setQuery(v); }, 140);
  });
  elClear.addEventListener('click', function () { elSearch.value = ''; setQuery(''); elSearch.focus(); });
  elSort.addEventListener('change', function () { state.sort = elSort.value; refresh(); });

  elFilterBtn.addEventListener('click', function () {
    var open = elFilters.hidden;
    elFilters.hidden = !open;
    elFilterBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  elGroups.addEventListener('click', function (e) {
    var chip = e.target.closest('.pf-chip');
    if (chip && !chip.disabled) {
      var set = state.sel[chip.dataset.g], v = chip.dataset.v;
      if (set.has(v)) set.delete(v); else set.add(v);
      refresh(); return;
    }
    var more = e.target.closest('[data-more]');
    if (more) { var k = more.dataset.more; state.expanded[k] = !state.expanded[k]; renderGroups(); }
  });
  elGroups.addEventListener('change', function (e) {
    if (e.target.id === 'pf-tech-all') { state.techAll = e.target.checked; refresh(); }
  });
  elReset.addEventListener('click', function () {
    state.q = ''; elSearch.value = ''; elClear.hidden = true; state.techAll = false;
    GROUPS.forEach(function (g) { state.sel[g.key].clear(); });
    refresh();
  });
  $('#pf-empty-reset').addEventListener('click', function () { elReset.click(); });

  function setView(v) {
    state.view = v; store(false, 'pf_view', v);
    elViewGrid.setAttribute('aria-pressed', v === 'grid'); elViewList.setAttribute('aria-pressed', v === 'list');
    grid.classList.toggle('is-list', v === 'list');
  }
  elViewGrid.addEventListener('click', function () { setView('grid'); });
  elViewList.addEventListener('click', function () { setView('list'); });
  setView(state.view);

  elMore.addEventListener('click', loadMore);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting && !elMore.hidden) loadMore();
    }, { root: gridSection, rootMargin: '400px' }).observe(elMore);
  }

  grid.addEventListener('click', function (e) {
    var a = e.target.closest('a.pf-card');
    if (!a) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;   // let the browser open in a new tab
    e.preventDefault();
    openDetail(a.dataset.slug);
  });
  grid.addEventListener('mouseover', function (e) { hoverFx(e, 'in'); });
  grid.addEventListener('mouseout', function (e) { hoverFx(e, 'out'); });

  window.addEventListener('popstate', onPop);

  d.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === 'Escape') {
      if (nav.open) { window.backToPorfolio(); }
      else if (!elFilters.hidden && gridSection.classList.contains('active')) { elFilterBtn.click(); }
      else if (typing && e.target === elSearch) { elSearch.blur(); }
      return;
    }
    if (typing) return;
    if (e.key === '/' && gridSection.classList.contains('active') && !nav.open) { e.preventDefault(); elSearch.focus(); elSearch.select(); }
    else if (nav.open && (e.key === 'ArrowUp' || e.key === 'ArrowLeft')) { stepDetail(-1); }
    else if (nav.open && (e.key === 'ArrowDown' || e.key === 'ArrowRight')) { stepDetail(1); }
  });

  init();
})();
