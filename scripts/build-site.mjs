import { cp, mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { root, output, origin, walk, readRoutes, rewriteHtml, rewriteUrl, escapeAttribute } from './site-routes.mjs';

const routes = await readRoutes();
// Output is fixed and ignored; never remove or rewrite authoring source files.
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
async function write(relative, content) {
    const file = path.join(output, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
}
// Copy every non-page resource, including future document/asset directories.
const excluded = new Set(['.git', '.github', '.vscode', '_site', 'node_modules', 'scripts', 'package.json', 'package-lock.json', 'README.md', 'LICENSE', 'CITATION.cff']);
for (const file of await walk(root, excluded)) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (relative.split('/').some((part) => part.startsWith('.') || excluded.has(part))) continue;
    if (routes.has('/' + relative)) continue;
    await mkdir(path.dirname(path.join(output, relative)), { recursive: true });
    await cp(file, path.join(output, relative));
}
const redirect = (target) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Page moved | Imageomics Institute</title>
<link rel="canonical" href="${origin}${escapeAttribute(target)}">
<script src="/js/redirect.js"></script>
<meta http-equiv="refresh" content="0; url=${escapeAttribute(target)}">
</head><body><p><a href="${escapeAttribute(target)}">Continue to this page</a>.</p></body></html>
`;
const locations = [];
for (const route of routes.values()) {
    const destination = path.join(route.url, 'index.html');
    // Fail instead of silently replacing an asset with a generated page.
    try { await stat(path.join(output, destination)); throw new Error(`Output collision at ${destination}`); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (route.alias) await write(destination, redirect(route.target));
    else {
        let html = rewriteHtml(route.html, route.source, routes);
        html = html.replace(/\s*<link\b[^>]*rel=["']canonical["'][^>]*>/gi, '');
        html = html.replace(/<meta\b[^>]*>/gi, (tag) => {
            if (!/\b(?:property|name)=["'](?:og:url|twitter:url)["']/i.test(tag)) return tag;
            return tag.replace(/\bcontent=(["'])(.*?)\1/i, `content="${origin}${route.url}"`);
        });
        html = html.replace(/<head\b[^>]*>/i, (head) => `${head}\n    <script src="/js/site-urls.js"></script>\n    <script>if (location.pathname.endsWith('/index.html')) location.replace(location.pathname.slice(0, -10) + location.search + location.hash);</script>`);
        html = html.replace('</head>', `    <link rel="canonical" href="${origin}${route.url}" />\n</head>`);
        await write(destination, html);
        if (route.url !== '/search/') locations.push(origin + route.url);
    }
    if (route.source !== '/index.html') await write(route.source, redirect(route.target));
}
for (const file of await walk(path.join(root, 'html/components'))) {
    if (!file.endsWith('.html')) continue;
    const relative = path.relative(root, file).split(path.sep).join('/');
    // Header/footer URLs are authored relative to the site root; the saved popup is relative to /html/.
    const source = file.endsWith('conference-registration-popup.html') ? '/' + relative : '/index.html';
    await write(relative, rewriteHtml(await readFile(file, 'utf8'), source, routes));
}
for (const name of ['news', 'events']) {
    const records = JSON.parse(await readFile(path.join(root, `data/${name}.json`), 'utf8'));
    for (const record of records) for (const field of ['url', 'image']) {
        if (record[field]) record[field] = rewriteUrl(record[field], `/html/${name}.html`, routes);
    }
    await write(`data/${name}.json`, JSON.stringify(records, null, 2) + '\n');
}
await write('.nojekyll', '');
await write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locations.sort().map((url) => `  <url><loc>${escapeAttribute(url)}</loc></url>`).join('\n')}\n</urlset>\n`);
console.log(`Built ${routes.size} clean routes and ${routes.size - 1} legacy redirects in _site/.`);
