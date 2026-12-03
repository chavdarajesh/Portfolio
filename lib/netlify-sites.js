'use strict';
/**
 * Shared Netlify helper – used by BOTH:
 *   - netlify/functions/sites.js   (live endpoint:  /.netlify/functions/sites)
 *   - scripts/build.js             (static snapshot: data/sites.json)
 *
 * SECURITY: a raw Netlify site object can contain build environment variables
 * and account details. We therefore WHITELIST fields (see normalizeSite) and
 * never forward the raw object to the browser.
 */

const API = 'https://api.netlify.com/api/v1';
const UA = 'portfolio-netlify-sync/1.0';

/* ---------- labels ---------- */
const FRAMEWORK_LABELS = {
  next: 'Next.js', nextjs: 'Next.js', gatsby: 'Gatsby', gatsbyjs: 'Gatsby', nuxt: 'Nuxt', nuxt3: 'Nuxt',
  vue: 'Vue.js', vuejs: 'Vue.js', vite: 'Vite', 'create-react-app': 'React', react: 'React',
  'react-static': 'React', angular: 'Angular', svelte: 'Svelte', sveltekit: 'SvelteKit', astro: 'Astro',
  hugo: 'Hugo', jekyll: 'Jekyll', eleventy: 'Eleventy', '11ty': 'Eleventy', docusaurus: 'Docusaurus',
  remix: 'Remix', gridsome: 'Gridsome', hexo: 'Hexo', 'solid-js': 'Solid', solid: 'Solid', solidstart: 'SolidStart',
  qwik: 'Qwik', vuepress: 'VuePress', vitepress: 'VitePress', mkdocs: 'MkDocs', ember: 'Ember',
  preact: 'Preact', stencil: 'Stencil', parcel: 'Parcel', webpack: 'Webpack', zola: 'Zola',
  pelican: 'Pelican', sphinx: 'Sphinx', middleman: 'Middleman', metalsmith: 'Metalsmith', hydrogen: 'Hydrogen',
  redwood: 'RedwoodJS', blitz: 'Blitz.js', '#static': null, '#custom': null, '#auto': null, '': null
};

/* Detect technology from the live homepage HTML. Order = display order. */
const TECH_PATTERNS = [
  ['Next.js', /__NEXT_DATA__|\/_next\/static/i],
  ['Nuxt', /__NUXT__|\/_nuxt\//i],
  ['Gatsby', /___gatsby|gatsby-/i],
  ['Astro', /astro-island|data-astro-|\/_astro\//i],
  ['SvelteKit', /\/_app\/immutable\//i],
  ['Angular', /ng-version=|<app-root|ng-app=|angular(\.min)?\.js/i],
  ['Vue.js', /data-v-[0-9a-f]{6,}|vue(\.runtime)?(\.global)?(\.prod)?(\.min)?\.js|cdn\.jsdelivr\.net\/npm\/vue|unpkg\.com\/vue|id="app"[^>]*data-server-rendered/i],
  ['React', /data-reactroot|react(-dom)?(\.production)?(\.min)?\.js|react-dom|unpkg\.com\/react/i],
  ['Svelte', /svelte-[0-9a-z]{4,}|class="svelte-/i],
  ['jQuery', /jquery([.-]\d[\w.]*)?(\.min)?\.js|code\.jquery\.com/i],
  ['Bootstrap', /bootstrap([.-]\d[\w.]*)?(\.bundle)?(\.min)?\.(css|js)|bootstrap@\d|bootstrapcdn/i],
  ['Tailwind CSS', /cdn\.tailwindcss\.com|tailwindcss|tailwind\.min\.css/i],
  ['WordPress', /wp-content|wp-includes/i],
  ['Firebase', /firebase(app)?(-[\w]+)?(\.min)?\.js|firebaseapp\.com|gstatic\.com\/firebasejs/i],
  ['Supabase', /supabase(\.co|\.js)|@supabase/i],
  ['Three.js', /three(\.min|\.module)?\.js|cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js/i],
  ['Chart.js', /[\/@-]chart(\.umd)?(\.min)?\.js|chart\.js@|npm\/chart\.js/i],
  ['GSAP', /gsap(\.min)?\.js|TweenMax/i],
  ['Leaflet', /leaflet(\.min)?\.(js|css)|unpkg\.com\/leaflet/i],
  ['Google Maps', /maps\.googleapis\.com/i],
  ['Font Awesome', /font-?awesome|fontawesome/i],
  ['Alpine.js', /alpinejs|x-data=/i],
  ['PWA', /rel=["']manifest["']/i]
];

/* Meta generator -> label */
const GENERATORS = [
  [/wordpress/i, 'WordPress'], [/hugo/i, 'Hugo'], [/jekyll/i, 'Jekyll'], [/gatsby/i, 'Gatsby'],
  [/docusaurus/i, 'Docusaurus'], [/astro/i, 'Astro'], [/next\.js/i, 'Next.js'], [/nuxt/i, 'Nuxt'],
  [/eleventy/i, 'Eleventy'], [/hexo/i, 'Hexo'], [/vitepress/i, 'VitePress'], [/vuepress/i, 'VuePress'],
  [/webflow/i, 'Webflow'], [/wix/i, 'Wix'], [/squarespace/i, 'Squarespace'], [/shopify/i, 'Shopify']
];

const GENERIC_TITLES = /^(vite( \+ \w+)?( app)?|react app|vue app|document|untitled|index|home|new project|angular|my app|site|website)$/i;

/* ---------- token (set in the Netlify UI, never in a file) ---------- */
const TOKEN_VARS = ['NETLIFY_TOKEN', 'NETLIFY_AUTH_TOKEN', 'NETLIFY_API_TOKEN', 'NETLIFY_ACCESS_TOKEN', 'NF_TOKEN'];
function getToken(env) {
  env = env || process.env;
  for (const k of TOKEN_VARS) if (env[k] && String(env[k]).trim()) return String(env[k]).trim();
  return null;
}

/* ---------- small utils ---------- */
function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'site';
}
function titleCase(s) {
  return String(s || '').replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
function frameworkLabel(fw) {
  if (!fw) return null;
  const key = String(fw).toLowerCase();
  if (Object.prototype.hasOwnProperty.call(FRAMEWORK_LABELS, key)) return FRAMEWORK_LABELS[key];
  if (key.startsWith('#')) return null;
  return titleCase(fw);
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ').trim();
}
function uniq(arr) {
  const seen = new Set(); const out = [];
  for (const v of arr) {
    if (!v) continue;
    const k = String(v).toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(v); }
  }
  return out;
}
function cleanUrl(u) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href.replace(/\/$/, '') : null; } catch (e) { return null; }
}

/* ---------- Netlify API ---------- */
async function api(path, token) {
  const res = await fetch(API + path, {
    headers: { Authorization: 'Bearer ' + token, 'User-Agent': UA, Accept: 'application/json' }
  });
  if (!res.ok) {
    const err = new Error('Netlify API responded ' + res.status);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/** Fetch every site (handles pagination, includes team sites). */
async function fetchAllSites(token) {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const batch = await api('/sites?filter=all&per_page=100&page=' + page, token);
    if (!Array.isArray(batch)) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

/** WHITELIST of fields that are safe to publish. Anything missing is simply omitted. */
function normalizeSite(raw, opts) {
  opts = opts || {};
  const bs = raw.build_settings || {};
  const pd = raw.published_deploy || {};
  const name = raw.name || '';
  const netlifyUrl = cleanUrl(raw.ssl_url || raw.url || (name ? 'https://' + name + '.netlify.app' : ''));
  const customDomain = raw.custom_domain || null;
  const url = customDomain ? cleanUrl('https://' + customDomain) : netlifyUrl;

  const site = {
    slug: slugify(name),
    name,
    title: titleCase(name),
    url,
    netlifyUrl,
    customDomain,
    domainAliases: Array.isArray(raw.domain_aliases) ? raw.domain_aliases.filter(Boolean) : [],
    state: raw.state || null,
    createdAt: raw.created_at || null,
    updatedAt: raw.updated_at || null,
    publishedAt: pd.published_at || null,
    framework: frameworkLabel(pd.framework),
    frameworkVersion: pd.framework_version || null,
    https: raw.ssl === true || /^https:/.test(raw.ssl_url || '') ? true : null,
    branch: bs.repo_branch || pd.branch || null,
    deployTime: typeof pd.deploy_time === 'number' ? pd.deploy_time : null,   // build duration in seconds
    commitRef: pd.commit_ref ? String(pd.commit_ref).slice(0, 7) : null,
    screenshotUrl: cleanUrl(raw.screenshot_url),
    buildCommand: bs.cmd || null,
    publishDir: bs.dir || null,
    techs: [],
    source: 'netlify'
  };
  if (!opts.hideRepos) {
    site.repoUrl = cleanUrl(bs.repo_url);
    site.repoProvider = bs.provider || null;
    site.commitUrl = cleanUrl(pd.commit_url);
  }
  const fw = frameworkLabel(pd.framework);
  if (fw) site.techs.push(fw);
  return site;
}

/* ---------- homepage enrichment ---------- */
function metaContent(html, key) {
  const re = new RegExp('<meta[^>]+(?:name|property)=["\']' + key + '["\'][^>]*>', 'i');
  const tag = (html.match(re) || [])[0];
  if (!tag) return null;
  const c = tag.match(/content=("([^"]*)"|'([^']*)')/i);
  return c ? decodeEntities(c[2] !== undefined ? c[2] : c[3]) : null;
}

function extractMeta(html) {
  const t = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
  const lang = (html.match(/<html[^>]+lang=["']([a-zA-Z-]+)["']/i) || [])[1];
  return {
    title: decodeEntities(t),
    description: metaContent(html, 'description') || metaContent(html, 'og:description'),
    keywords: metaContent(html, 'keywords'),
    generator: metaContent(html, 'generator'),
    lang: lang || null
  };
}

function detectTech(html, meta) {
  const found = [];
  if (meta && meta.generator) {
    for (const [re, label] of GENERATORS) if (re.test(meta.generator)) found.push(label);
  }
  for (const [label, re] of TECH_PATTERNS) if (re.test(html)) found.push(label);
  return found;
}

async function enrichOne(site, timeoutMs) {
  const target = site.url || site.netlifyUrl;
  if (!target) return;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(target, {
      signal: ctl.signal, redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html' }
    });
    site.reachable = res.ok;
    if (!res.ok) return;
    const type = res.headers.get('content-type') || '';
    if (!/html/i.test(type)) return;
    const html = (await res.text()).slice(0, 400000);
    const meta = extractMeta(html);
    if (meta.title && !GENERIC_TITLES.test(meta.title)) site.siteTitle = meta.title.slice(0, 120);
    if (meta.description) site.description = meta.description.slice(0, 300);
    if (meta.keywords) site.keywords = meta.keywords.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12);
    if (meta.lang) site.lang = meta.lang;
    const detected = detectTech(html, meta);
    site.techs = uniq(site.techs.concat(detected));
    site.enriched = true;
  } catch (e) {
    site.reachable = false;
  } finally {
    clearTimeout(timer);
  }
}

/** Visit homepages with limited concurrency, honouring an overall deadline. */
async function enrichAll(sites, opts) {
  opts = opts || {};
  const timeoutMs = opts.timeoutMs || 4000;
  const concurrency = opts.concurrency || 10;
  const deadline = opts.deadline || Infinity; // absolute ms timestamp
  let i = 0;
  async function worker() {
    while (i < sites.length) {
      const site = sites[i++];
      const remaining = deadline - Date.now();
      if (remaining < 400) return;
      await enrichOne(site, Math.min(timeoutMs, remaining));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
}

/* ---------- public entry ---------- */
function parseList(v) {
  return String(v || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

async function buildPayload(options) {
  const o = options || {};
  const raw = await fetchAllSites(o.token);
  const exclude = parseList(o.exclude);
  let sites = raw
    .filter((r) => r && r.name)
    .filter((r) => {
      const host = (r.url || '').replace(/^https?:\/\//, '').toLowerCase();
      return !exclude.includes(String(r.name).toLowerCase()) &&
             !exclude.includes(String(r.id || '').toLowerCase()) &&
             !exclude.includes(host);
    })
    .map((r) => normalizeSite(r, { hideRepos: o.hideRepos }));

  if (o.enrich !== false) {
    await enrichAll(sites, { timeoutMs: o.timeoutMs, concurrency: o.concurrency, deadline: o.deadline });
  }
  sites = sites.map((s) => { s.techs = uniq(s.techs); return s; });
  sites.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  return { generatedAt: new Date().toISOString(), source: 'netlify', count: sites.length, sites };
}

/** Used by /.netlify/functions/sites?check=1 – tells you whether the setup works. Never reveals the token. */
async function checkSetup(env) {
  const token = getToken(env);
  if (!token) {
    return { ok: false, tokenFound: false, hint: 'No token found. In Netlify: Site configuration > Environment variables > add NETLIFY_TOKEN (scopes must include Functions), then redeploy.' };
  }
  try {
    const sites = await fetchAllSites(token);
    return { ok: true, tokenFound: true, siteCount: sites.length, hint: 'Everything works.' };
  } catch (e) {
    return {
      ok: false, tokenFound: true, apiStatus: e.status || null,
      hint: e.status === 401 ? 'Token was rejected (invalid, revoked or expired). Create a new personal access token and update the variable.'
                            : 'Could not reach the Netlify API. Try again in a minute.'
    };
  }
}

module.exports = { getToken, checkSetup, buildPayload, fetchAllSites, normalizeSite, enrichAll, extractMeta, detectTech, slugify, titleCase, uniq };
