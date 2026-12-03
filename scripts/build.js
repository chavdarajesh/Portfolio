#!/usr/bin/env node
'use strict';
/**
 * Build step – runs on every Netlify deploy (see netlify.toml) or manually:
 *
 *   node scripts/build.js        (on Netlify the token comes from your environment variables)
 *   node scripts/build.js --no-fetch           (SEO/URL step only, no network)
 *   node scripts/build.js --site-url=https://yourdomain.com
 *
 * What it does
 *   1. Pulls every site from the Netlify API  ->  data/sites.json   (static fallback snapshot)
 *   2. Writes a crawlable project list + JSON-LD ItemList into index.html (SEO for non-JS crawlers)
 *   3. Replaces the http://rajeshchavda.netlify.app/ placeholder (canonical, og:url, sitemap, robots) with your real URL
 *
 * It NEVER fails the deploy because of the Netlify API: on any problem it keeps the existing data/sites.json.
 */
const fs = require('fs');
const path = require('path');
const { buildPayload, getToken } = require('../lib/netlify-sites.js');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const has = (n) => args.includes('--' + n);
const val = (n) => { const a = args.find((x) => x.startsWith('--' + n + '=')); return a ? a.slice(n.length + 3) : null; };
const file = (...p) => path.join(ROOT, ...p);
const read = (f, fallback) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return fallback; } };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function syncData() {
  const token = getToken(process.env);   // set in Netlify UI -> Environment variables
  if (has('no-fetch')) return console.log('[build] --no-fetch: skipping Netlify sync');
  if (!token) return console.log('[build] NETLIFY_TOKEN not set: keeping existing data/sites.json');
  try {
    const payload = await buildPayload({
      token,
      exclude: process.env.NETLIFY_EXCLUDE,
      enrich: process.env.NETLIFY_ENRICH !== 'false',
      hideRepos: process.env.NETLIFY_HIDE_REPOS === 'true',
      timeoutMs: 8000,
      concurrency: 10
    });
    if (!payload.count) return console.warn('[build] Netlify returned 0 sites: keeping existing data/sites.json');
    fs.mkdirSync(file('data'), { recursive: true });
    fs.writeFileSync(file('data', 'sites.json'), JSON.stringify(payload, null, 1));
    console.log('[build] synced ' + payload.count + ' sites from Netlify -> data/sites.json');
  } catch (err) {
    console.warn('[build] Netlify sync failed (' + (err.status || err.message) + '): keeping existing data/sites.json');
  }
}

/* minimal version of the browser-side merge, just enough for SEO text */
function visibleSites() {
  let sites = []; let ov = {};
  try { sites = JSON.parse(read(file('data', 'sites.json'), '{}')).sites || []; } catch (e) { /* ignore */ }
  try { ov = JSON.parse(read(file('data', 'overrides.json'), '{}')); } catch (e) { /* ignore */ }
  const extras = Array.isArray(ov.__extra) ? ov.__extra : [];
  return sites.concat(extras).map((s) => {
    const o = ov[s.name] || ov[s.slug] || {};
    if (o.hidden || s.hidden) return null;
    const own = (s.siteTitle || '').split(/\s[|\u2013\u2014-]\s/)[0].trim();
    return {
      title: o.title || own || s.title || s.name,
      description: o.description || s.description || '',
      url: o.url || s.url || s.netlifyUrl,
      order: typeof o.order === 'number' ? o.order : 1000
    };
  }).filter((s) => s && /^https?:\/\//.test(s.url || ''))
    .sort((a, b) => a.order - b.order);
}

function injectSeo(list) {
  const f = file('index.html');
  let html = read(f);
  if (!html) return console.warn('[build] index.html not found');

  const items = list.map((s) =>
    '<li><a href="' + esc(s.url) + '" rel="noopener">' + esc(s.title) + '</a>' +
    (s.description ? ' \u2013 ' + esc(s.description) : '') + '</li>').join('');
  html = html.replace(/<!--SEO_PROJECTS_START-->[\s\S]*?<!--SEO_PROJECTS_END-->/,
    () => '<!--SEO_PROJECTS_START--><ul>' + items + '</ul><!--SEO_PROJECTS_END-->');

  const ld = {
    '@context': 'https://schema.org', '@type': 'ItemList', name: 'Projects by Rajesh Chavda',
    numberOfItems: Math.min(list.length, 100),
    itemListElement: list.slice(0, 100).map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.title, url: s.url }))
  };
  const json = JSON.stringify(ld).replace(/</g, '\\u003c');
  html = html.replace(/<!--LD_PROJECTS_START-->[\s\S]*?<!--LD_PROJECTS_END-->/,
    () => '<!--LD_PROJECTS_START--><script type="application/ld+json" id="ld-projects">' + json + '</script><!--LD_PROJECTS_END-->');

  fs.writeFileSync(f, html);
  console.log('[build] SEO project list + JSON-LD written (' + list.length + ' projects)');
}

function applySiteUrl() {
  let url = val('site-url') || process.env.SITE_URL || process.env.URL || '';
  url = url.replace(/\/+$/, '');
  if (!/^https?:\/\//.test(url)) {
    return console.log('[build] No SITE_URL/URL found: placeholders left as http://rajeshchavda.netlify.app/ (the page falls back to the live origin at runtime)');
  }
  const today = new Date().toISOString().slice(0, 10);
  ['index.html', 'robots.txt', 'sitemap.xml'].forEach((name) => {
    const f = file(name); let t = read(f); if (t == null) return;
    t = t.split('http://rajeshchavda.netlify.app/').join(url).replace(/<lastmod>[^<]*<\/lastmod>/g, '<lastmod>' + today + '</lastmod>');
    fs.writeFileSync(f, t);
  });
  console.log('[build] site URL set to ' + url);
}

(async () => {
  await syncData();
  injectSeo(visibleSites());
  applySiteUrl();
})().catch((e) => { console.warn('[build] non-fatal error:', e && e.message); });
