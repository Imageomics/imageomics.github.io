import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { output, root, origin, readRoutes, walk, decodeAttribute, rewriteHtml } from './site-routes.mjs';
const routes = await readRoutes();
const errors = [];
const warnings = new Set();
const ids = new Map();
let references = 0;
async function localFile(value) {
    const file = path.join(output, decodeURIComponent(value));
    return (await stat(file)).isDirectory() ? path.join(file, 'index.html') : file;
}
async function check(value, source, attribute = 'href') {
    if (!value || /^(?:mailto:|tel:|data:|javascript:)/i.test(value)) return;
    // Retain and report these two historical content issues without changing event copy.
    if (value.startsWith('https:/osu.zoom.us/meeting/register/')) { warnings.add('Existing malformed Zoom registration link (February 2024 event).'); return; }
    const url = new URL(decodeAttribute(value), origin + source);
    if (url.origin !== origin) return;
    if (url.pathname === '/allhands') { warnings.add('Existing /allhands registration link has no repository page.'); return; }
    references++;
    let file;
    try { file = await localFile(url.pathname); await stat(file); }
    catch { errors.push(`${source}: missing ${attribute} ${value}`); return; }
    if (attribute === 'href' && routes.has(url.pathname) && url.pathname !== '/index.html') errors.push(`${source}: internal legacy page link ${value}`);
    if (attribute === 'href' && url.hash && file.endsWith('.html')) {
        if (!ids.has(file)) ids.set(file, new Set([...(await readFile(file, 'utf8')).matchAll(/\b(?:id|name)=["']([^"']+)["']/g)].map((match) => match[1])));
        if (!ids.get(file).has(decodeURIComponent(url.hash.slice(1)))) errors.push(`${source}: missing anchor ${value}`);
    }
}
for (const file of await walk(output)) {
    const source = '/' + path.relative(output, file).split(path.sep).join('/');
    if (file.endsWith('.html')) {
        const html = await readFile(file, 'utf8');
        for (const match of html.matchAll(/\b(href|src|action|poster)\s*=\s*(["'])(.*?)\2/gi)) await check(match[3], source, match[1]);
        for (const match of html.matchAll(/\bsrcset\s*=\s*(["'])(.*?)\1/gi)) {
            if (!match[2].startsWith('data:')) for (const entry of match[2].split(',')) await check(entry.trim().split(/\s+/)[0], source, 'srcset');
        }
    } else if (file.endsWith('.css')) {
        for (const match of (await readFile(file, 'utf8')).matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/g)) await check(match[1], source, 'CSS asset');
    }
}
const sitemap = await readFile(path.join(output, 'sitemap.xml'), 'utf8');
for (const route of routes.values()) {
    const html = await readFile(await localFile(route.url), 'utf8');
    const canonicals = [...html.matchAll(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/g)];
    assert.equal(canonicals.length, 1, `Expected one canonical for ${route.url}`);
    assert.equal(decodeAttribute(canonicals[0][1]), origin + route.target);
    if (!route.alias) {
        assert(!/http-equiv="refresh"/.test(html), `Unexpected redirect ${route.url}`);
        const body = (value) => value.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1];
        assert.equal(body(html), body(rewriteHtml(route.html, route.source, routes)), `Content changed for ${route.source}`);
        if (route.url !== '/search/') assert(sitemap.includes(`<loc>${origin}${route.url}</loc>`));
    }
    if (route.source !== '/index.html') {
        const legacy = await readFile(path.join(output, route.source), 'utf8');
        assert(legacy.includes('/js/redirect.js'), `Missing state-preserving redirect ${route.source}`);
        assert(legacy.includes(`href="${origin}${route.target}"`), `Incorrect legacy destination ${route.source}`);
        const target = new URL(route.target, origin);
        assert(!/http-equiv="refresh"/.test(await readFile(await localFile(target.pathname), 'utf8')), `Redirect chain for ${route.source}`);
    }
}
for (const name of ['news', 'events', 'search-index']) {
    const records = JSON.parse(await readFile(path.join(output, `data/${name}.json`), 'utf8'));
    for (const item of records) for (const field of ['url', 'image']) if (item[field]) {
        await check(item[field], '/', field === 'url' ? 'href' : 'src');
        if (field === 'url' && item[field].startsWith('/')) assert(item[field].endsWith('/'), `Unclean ${name} URL: ${item[field]}`);
    }
}
for (const name of ['css', 'js', 'images']) {
    // The build must preserve assets byte-for-byte; JS changes are made in source.
    for (const file of await walk(path.join(root, name))) assert.deepEqual(await readFile(file), await readFile(path.join(output, path.relative(root, file))));
}
const header = await readFile(path.join(output, 'html/components/header.html'), 'utf8');
assert.match(header, /class="logo"[\s\S]*?<a href="\/">/, 'Logo must link to /');
for (const warning of warnings) console.warn(warning);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(`Validated ${routes.size} routes, ${references} local references, redirects, sitemap, anchors, content and unchanged assets.`);
