import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import urls from '../js/site-urls.js';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const origin = 'https://imageomics.org';
export const output = path.join(root, '_site');
export const { cleanPath } = urls;
export const escapeAttribute = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export const decodeAttribute = (value) => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
export async function walk(directory, excluded = new Set()) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || excluded.has(entry.name)) continue;
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await walk(full, excluded));
        else if (entry.isFile()) files.push(full);
    }
    return files.sort();
}
export async function readRoutes(projectRoot = root) {
    const files = [path.join(projectRoot, 'index.html'), ...(await walk(path.join(projectRoot, 'html'))).filter((file) => file.endsWith('.html'))];
    const routes = new Map();
    const occupied = new Map();
    for (const file of files) {
        const source = '/' + path.relative(projectRoot, file).split(path.sep).join('/');
        if (source.startsWith('/html/components/')) continue;
        const html = await readFile(file, 'utf8');
        const url = cleanPath(source);
        if (occupied.has(url)) throw new Error(`URL collision: ${source} and ${occupied.get(url)} both map to ${url}`);
        occupied.set(url, source);
        const refresh = html.match(/<meta\b[^>]*http-equiv=["']refresh["'][^>]*content=["'][^"';]*;\s*url=([^"']+)/i);
        routes.set(source, { source, url, html, alias: refresh ? new URL(decodeAttribute(refresh[1]), origin + source) : null });
    }
    const generatedFiles = new Map();
    for (const route of routes.values()) {
        for (const file of new Set([route.url + 'index.html', route.source])) {
            if (generatedFiles.has(file)) throw new Error(`Output collision at ${file}: ${route.source} and ${generatedFiles.get(file)}`);
            generatedFiles.set(file, route.source);
        }
    }
    const byClean = new Map([...routes.values()].map((route) => [route.url, route]));
    function final(route, visited = new Set()) {
        if (visited.has(route.source)) throw new Error(`Redirect loop at ${route.source}`);
        if (!route.alias) return route.url;
        if (route.alias.origin !== origin) throw new Error(`Review external redirect at ${route.source}: ${route.alias}`);
        visited.add(route.source);
        const next = routes.get(route.alias.pathname) || byClean.get(cleanPath(route.alias.pathname));
        if (!next) throw new Error(`Missing redirect destination: ${route.source} -> ${route.alias.pathname}`);
        return final(next, visited) + route.alias.search + route.alias.hash;
    }
    for (const route of routes.values()) route.target = final(route);
    return routes;
}
export function rewriteUrl(value, source, routes) {
    if (!value || /^(?:#|mailto:|tel:|data:|javascript:)/i.test(value)) return value;
    if (/^https?:\/[^/]/i.test(value)) return value; // Preserve malformed historical external links for content review.
    const decoded = decodeAttribute(value);
    const url = new URL(decoded, origin + source);
    if (url.origin !== origin) return value;
    const pagePath = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
    const route = routes.get(pagePath) || [...routes.values()].find((entry) => entry.url === url.pathname);
    const target = route ? new URL(route.target, origin) : url;
    const rewritten = target.pathname + (url.search || target.search) + (url.hash || target.hash);
    return /^https?:/i.test(value) ? origin + rewritten : rewritten;
}
// HTML is authored with quoted URL attributes. Preserve markup, prose, and inline code.
export function rewriteHtml(html, source, routes) {
    return html.replace(/\b(href|src|action|poster)\s*=\s*(["'])(.*?)\2/gi, (match, name, quote, value) => {
        const rewritten = rewriteUrl(value, source, routes);
        return rewritten === value ? match : `${name}=${quote}${escapeAttribute(rewritten)}${quote}`;
    }).replace(/\bsrcset\s*=\s*(["'])(.*?)\1/gi, (match, quote, value) => {
        if (value.startsWith('data:')) return match;
        const entries = value.split(',').map((entry) => {
            const [url, ...descriptor] = entry.trim().split(/\s+/);
            return [rewriteUrl(url, source, routes), ...descriptor].join(' ');
        });
        return `srcset=${quote}${escapeAttribute(entries.join(', '))}${quote}`;
    }).replace(/url\(\s*(["']?)([^)'"\s]+)\1\s*\)/g, (match, quote, value) => `url(${quote}${rewriteUrl(value, source, routes)}${quote})`);
}
