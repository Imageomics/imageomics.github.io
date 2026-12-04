# Clean URLs

The site remains plain HTML, CSS, and JavaScript. A dependency-free Node 20 build
creates `_site/` for static GitHub Pages hosting. No client router, framework,
server rewrite rules, or DNS changes are needed. Source pages stay in `html/`;
the root home page stays `index.html`.

## Build and preview

```sh
npm run build
npm run test:urls
npm run validate:urls
npm run validate:events
npm run preview
```

Open **http://127.0.0.1:5500/**. `npm run preview` rebuilds before serving `_site/`.
Stop it with Ctrl+C. Rebuild after editing source pages or data. If using VS Code
Go Live instead, this workspace's `.vscode/settings.json` points Live Server at
`/_site` on port 5500. Run `npm run build` first and restart Go Live after changing
its root setting. Use either Go Live or `npm run preview`, since both use port 5500.
The generated home-page logo points to `/`, never `/index.html`.

Do not serve the repository source as the published clean-URL site. Directory
routes and redirects exist in `_site/`, which is ignored by Git and regenerated.

## URL generation

| Source | Generated file | Public link |
| --- | --- | --- |
| `index.html` | `_site/index.html` | `/` |
| `html/news.html` | `_site/news/index.html` | `/news/` |
| `html/about/vision.html` | `_site/about/vision/index.html` | `/about/vision/` |
| `html/news/story.html` | `_site/news/story/index.html` | `/news/story/` |
| `html/events/conference/index.html` | `_site/events/conference/index.html` | `/events/conference/` |

Add pages anywhere beneath `html/`, using existing templates and quoted URL
attributes. They are discovered automatically; no route list is maintained.
Fragments under `html/components/` remain fragments. The build rejects duplicate
routes, generated-file conflicts, redirect cycles, and missing redirect targets.

Existing conference aliases resolve directly to their final destinations.
Every original page under `html/` gets a redirect file at the same path, including
existing directory indexes. Old bookmarks retain query strings and anchors with
JavaScript enabled. Redirects use `location.replace` to keep Back working. Meta
refresh and a visible link provide fallback navigation without JavaScript;
arbitrary query/fragment preservation requires JavaScript. Explicit `index.html`
requests normalize to the containing directory through an early inline script.
GitHub Pages does not offer configurable HTTP 301 rules: legacy redirect files
return HTTP 200, with canonical tags pointing to their final clean destinations.

The build resolves page-relative assets against the original source location,
rewrites internal links and responsive image references, normalizes generated
news/events data, and updates canonical/OG/Twitter URLs and `sitemap.xml`.
CSS/JavaScript/images/documents are copied without changing their bytes. The
search build still indexes only linked content and adds structured news/events
text, but emits clean result URLs. `npm run build:search` remains available for
the existing search-index workflow; the full build writes the index into `_site`
without overwriting a maintainer's local `data/search-index.json` edits.

Author news/events JSON exactly as before, with URLs relative to `html/` and
image paths relative to the listing source. The generated JSON uses root-relative
clean URLs and asset paths. This preserves the existing event validator.

The site assumes hosting at a domain root (`https://imageomics.org/`); project
subdirectory previews need a different path-prefix strategy. External links,
query strings, fragments, and download filenames are preserved.

## Validation

`test:urls` covers future page discovery, URL mapping, legacy alias chains,
conflicts, redirect loops, missing destinations, query/fragment preservation,
and explicit `index.html` bookmarks. `validate:urls` checks generated pages,
local references and anchors, structured links, canonical tags, sitemap entries,
legacy redirects, body content preservation, and byte-identical copied assets.
`validate:events` continues checking source event metadata, pages, and images.
Two historical issues are reported separately: a malformed Zoom registration
link in the February 2024 event, and the old `/allhands` registration link.
They are unchanged by this implementation.

Local acceptance checks passed for 276 generated routes, 275 legacy redirects,
3,742 local references in the clean PR snapshot, and 105 event records. Chrome verified logo and news-card
clicks, header search suggestions, search pagination, active navigation, mobile
navigation, nested refreshes, and legacy news/conference/search/home bookmarks
with queries and fragments. All 552 clean and legacy route requests returned
HTTP 200; the preview's missing-trailing-slash redirect retained its query.
No local HTTP errors or uncaught JavaScript exceptions were observed in those
browser flows. Existing body content and copied assets passed integrity checks.

External links are not exhaustively
availability-checked; many historical third-party resources can change.

## GitHub Pages rollout — requires approval

The local repository currently has search-index and event-validation workflows,
with no checked-in deployment workflow. Repository Pages settings are not tracked
in Git; confirm and record the current publishing source, custom domain,
last successful deployment, and rollback commit before rollout.

`.github/workflows/clean-urls.yml` builds and validates on PRs and main pushes,
and uploads `_site/` as a Pages artifact. It deploys **only** through a manual
workflow dispatch on `main` with the `deploy` input explicitly checked. Normal
pushes, PRs, and default manual runs do not deploy. Existing workflows remain;
the search workflow additionally watches its new shared URL dependencies.

After approval:

1. Record the previous successful deployment and Pages configuration. Protect
   the `github-pages` environment so only main and approved reviewers can deploy.
2. If Pages currently publishes a source branch, switch Settings → Pages → Build
   and deployment → Source to **GitHub Actions** before merging source changes.
   This prevents branch-based publishing from serving unbuilt source files.
   Keep the custom domain and DNS unchanged. The previous deployed site remains
   the live version until a new deployment succeeds.
3. Merge the reviewed change, inspect the passing workflow/artifact, then manually
   run **Clean URLs** on `main` with `deploy` checked. Approve the environment gate.
4. Verify the production logo, clean pages, old bookmarks, search, listings,
   responsive assets, query strings, and anchor links.

When ready for automatic publication of future changes, explicitly approve a
separate workflow change to enable the deploy job on successful main builds.
Until then, publishing content updates also requires the manual deploy action.
Do not merge this implementation into an active branch-based publisher without
first completing the approved publishing-source transition.

## Rollback

Before rollout, retain the old successful artifact or source commit and publishing
configuration. If the generated deployment has a problem, restore the previous
artifact via its deployment workflow, or revert the complete clean-URL change
and restore the previously recorded branch-based publishing source. Revert source
changes before restoring branch publishing so raw clean-URL source is not served.
Keep DNS and the domain unchanged. If clean URLs have already been distributed,
retain compatibility aliases for them when preparing the rollback artifact.

Before deployment, rollback is simply discarding this feature's changes and
returning to the original branch; the existing production deployment is untouched.
