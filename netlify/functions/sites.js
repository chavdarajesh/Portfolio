'use strict';
/**
 * GET /.netlify/functions/sites          -> every site in your Netlify account (JSON)
 * GET /.netlify/functions/sites?check=1  -> setup diagnostics (token found? API reachable?)
 *
 * The token lives ONLY in Netlify: Site configuration -> Environment variables.
 *   NETLIFY_TOKEN        (required) Personal access token (scopes: Builds + Functions + Runtime)
 *   NETLIFY_EXCLUDE      (optional) comma list of site names / hostnames to hide
 *   NETLIFY_ENRICH       (optional) "false" to skip visiting each site for title/description/tech
 *   NETLIFY_HIDE_REPOS   (optional) "true" to never publish repository links
 */
const { buildPayload, getToken, checkSetup } = require('../../lib/netlify-sites.js');

const json = (status, body, headers) => ({
  statusCode: status,
  headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}),
  body: JSON.stringify(body)
});

exports.handler = async (event) => {
  const started = Date.now();
  const qs = (event && event.queryStringParameters) || {};
  if (qs.check) {
    const result = await checkSetup(process.env);
    return json(result.ok ? 200 : 503, result, { 'Cache-Control': 'no-store' });
  }
  const token = getToken(process.env);
  if (!token) {
    return json(503, { error: 'missing_token' }, { 'Cache-Control': 'no-store' });
  }
  try {
    const payload = await buildPayload({
      token,
      exclude: process.env.NETLIFY_EXCLUDE,
      enrich: process.env.NETLIFY_ENRICH !== 'false',
      hideRepos: process.env.NETLIFY_HIDE_REPOS === 'true',
      timeoutMs: 3500,
      concurrency: 12,
      deadline: started + 6500 // stay under the default 10s function limit
    });
    return json(200, payload, {
      'Cache-Control': 'public, max-age=300',
      // Edge cache: first visitor pays the cost, everyone else gets it instantly
      'Netlify-CDN-Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=86400'
    });
  } catch (err) {
    // Never echo error details (could leak token info)
    return json(err && err.status === 401 ? 401 : 502,
      { error: 'netlify_api_error', status: (err && err.status) || null },
      { 'Cache-Control': 'no-store' });
  }
};
