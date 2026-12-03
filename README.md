# Rajesh Chavda – Portfolio 2.0

`index.html` is the main file. The project list comes **directly from your Netlify account** – no `.env` file, no hard-coded list.

## How it works
1. The browser calls `/.netlify/functions/sites` (a Netlify Function in this repo).
2. The function reads your **token from Netlify's own environment variables**, asks the Netlify API for every site, visits each site to read its title / description / technologies, and returns clean JSON (cached 30 min at the edge).
3. On every deploy, `scripts/build.js` does the same and saves `data/sites.json` as an offline fallback + writes the SEO files.
4. Optional extras per site live in `data/overrides.json`.

The token is never in any file and never sent to the browser.

---

## STEP-BY-STEP: set the token in Netlify

### A. Create the token
1. Log in at https://app.netlify.com
2. Click your **avatar / name** (bottom-left) → **User settings**
3. Left menu → **Applications**
4. Section **Personal access tokens** → **New access token**
5. Description: `portfolio` · choose an expiration (pick the longest, and set a calendar reminder) → **Generate token**
6. **Copy it now** – Netlify shows it only once.

### B. Add it to your portfolio site
1. Open the Netlify site that hosts this portfolio.
2. **Site configuration → Environment variables**
3. **Add a variable → Add a single variable**
4. Key: `NETLIFY_TOKEN` · Value: *(paste token)*
5. Scopes: keep **all** (must include **Functions** and **Builds**). Tick **Contains secret values** (recommended).
6. **Create variable**.

(Accepted names: `NETLIFY_TOKEN`, `NETLIFY_AUTH_TOKEN`, `NETLIFY_API_TOKEN`, `NETLIFY_ACCESS_TOKEN`, `NF_TOKEN`.)

### C. Deploy
Variables are only picked up by a **new deploy**: **Deploys → Trigger deploy → Clear cache and deploy site**.
Deploy from **Git** (GitHub/GitLab/Bitbucket) or with `netlify deploy --prod`. Plain drag-and-drop deploys do not run Functions.

### D. Verify
Open `https://YOUR-SITE.netlify.app/.netlify/functions/sites?check=1`
- `"ok": true, "siteCount": 25` → everything works.
- `"tokenFound": false` → variable missing / wrong scope / not redeployed yet.
- `"apiStatus": 401` → token invalid or expired: create a new one and update the variable.
If you ticked *Contains secret values* and the check says `tokenFound:false`, edit the variable, untick it, and redeploy.

---

## Optional variables (same screen)
| Variable | Effect |
|---|---|
| `NETLIFY_EXCLUDE` | Comma list of site names to hide, e.g. `my-portfolio,private-test` |
| `NETLIFY_ENRICH=false` | Skip visiting sites (faster, but no description / tech detection) |
| `NETLIFY_HIDE_REPOS=true` | Never show repository / commit links |
| `SITE_URL` | Your custom domain, e.g. `https://rajesh.dev` (otherwise Netlify's `URL` is used for SEO tags) |

## What is shown per project (hidden when Netlify has no value)
Name/title · description · technologies · framework + version · live URL · custom domain & aliases · status · created / published / updated dates · repository, branch, commit · build time · HTTPS · build command · publish directory.
Thumbnail = `{site url}/image.png` → local fallback image → generated placeholder (set `useNetlifyScreenshot: true` in `js/portfolio.js` to use Netlify's screenshot before the placeholder).

## data/overrides.json (optional)
Key = Netlify site name. Fields: `title, description, category, client, role, duration, techs[], tags[], image, fallbackImage, featured, order, hidden, url, links[{label,url}]`. Projects not on Netlify go in `"__extra"`.

## Local preview
`netlify link` then `netlify dev` – the CLI injects the variables you set in Netlify (no `.env` needed). Any static server also works (it falls back to `data/sites.json`).
