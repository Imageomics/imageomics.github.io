import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRoutes, origin as siteOrigin } from './site-routes.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(projectRoot, 'data', 'search-index.json');
const cleanUrls = Boolean(process.argv[2]);
const routes = await readRoutes();
const canonicalSources = new Map([...routes.values()].filter((route) => !route.alias).map((route) => [route.url, route.source.slice(1)]));
const structuredContentPaths = [
    path.join(projectRoot, 'data', 'events.json'),
    path.join(projectRoot, 'data', 'news.json')
];
const excludedPaths = new Set([
    'html/components/conference-registration-popup.html',
    'html/search.html',
    'html/components/footer.html',
    'html/components/header.html'
]);

const namedEntities = new Map([
    ['amp', '&'],
    ['apos', "'"],
    ['copy', '©'],
    ['gt', '>'],
    ['hellip', '…'],
    ['ldquo', '“'],
    ['lsquo', '‘'],
    ['lt', '<'],
    ['mdash', '—'],
    ['nbsp', ' '],
    ['ndash', '–'],
    ['quot', '"'],
    ['rdquo', '”'],
    ['rsquo', '’']
]);

async function findHtmlFiles(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = await Promise.all(entries.map(async (entry) => {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return findHtmlFiles(fullPath);
        return entry.isFile() && entry.name.endsWith('.html') ? [fullPath] : [];
    }));

    return files.flat();
}

function decodeEntities(value) {
    return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code) => {
        if (code[0] === '#') {
            const radix = code[1]?.toLowerCase() === 'x' ? 16 : 10;
            const digits = radix === 16 ? code.slice(2) : code.slice(1);
            const point = Number.parseInt(digits, radix);
            return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
        }

        return namedEntities.get(code.toLowerCase()) ?? entity;
    });
}

function plainText(value) {
    return decodeEntities(value)
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function attributeText(html, attribute) {
    const values = [];
    const expression = new RegExp(`\\s${attribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'gi');
    for (const match of html.matchAll(expression)) {
        const value = plainText(match[1] ?? match[2] ?? '');
        if (value) values.push(value);
    }
    return values.join(' ');
}

function extractDocument(html, relativePath) {
    const titleMarkup = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    const headingMarkup = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
    const title = plainText(titleMarkup || headingMarkup).replace(/\s*\|\s*Imageomics Institute\s*$/i, '');
    const mainMarkup = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? '';
    const searchableMarkup = mainMarkup
        .replace(/<(script|style|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<!--([\s\S]*?)-->/g, ' ');
    const visibleText = plainText(searchableMarkup);
    const descriptionMarkup = html.match(/<meta\b[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/i);
    const description = plainText(descriptionMarkup?.[1] ?? descriptionMarkup?.[2] ?? '');
    const supplementalText = [
        attributeText(searchableMarkup, 'alt'),
        attributeText(searchableMarkup, 'title'),
        description
    ].filter(Boolean).join(' ');
    const text = `${visibleText} ${supplementalText}`.replace(/\s+/g, ' ').trim();

    return {
        title: title || relativePath,
        url: relativePath,
        text
    };
}

const htmlFiles = [
    path.join(projectRoot, 'index.html'),
    ...await findHtmlFiles(path.join(projectRoot, 'html'))
];

const documents = [];
const markupByUrl = new Map();
for (const filePath of htmlFiles.sort()) {
    const relativePath = path.relative(projectRoot, filePath).split(path.sep).join('/');
    const html = await readFile(filePath, 'utf8');
    markupByUrl.set(relativePath, html);
    if (excludedPaths.has(relativePath) || routes.get('/' + relativePath)?.alias) continue;

    documents.push(extractDocument(html, relativePath));
}

function resolvePageUrl(value, sourcePath) {
    try {
        const url = new URL(decodeEntities(value), `${siteOrigin}/${sourcePath}`);
        if (url.origin !== siteOrigin) return null;
        let pagePath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        if (!pagePath || pagePath.endsWith('/')) pagePath += 'index.html';
        const route = routes.get('/' + pagePath);
        const clean = route ? route.target : url.pathname;
        return canonicalSources.get(clean) || (markupByUrl.has(pagePath) ? pagePath : null);
    } catch {
        return null;
    }
}

// Shared navigation uses paths relative to the site root. JSON listings also
// create real links, so their detail pages participate in the same traversal.
const listingLinks = new Map();
const documentsByUrl = new Map(documents.map((document) => [document.url, document]));
for (const contentPath of structuredContentPaths) {
    const records = JSON.parse(await readFile(contentPath, 'utf8'));
    const listingPage = `html/${path.basename(contentPath, '.json')}.html`;
    const links = [];
    listingLinks.set(listingPage, links);
    for (const record of records) {
        if (!record.url) continue;
        const documentUrl = resolvePageUrl(String(record.url), listingPage);
        if (documentUrl) links.push(documentUrl);
        const document = documentsByUrl.get(documentUrl);
        if (!document) continue;

        const structuredText = [
            record.title,
            record.date,
            record.startDate,
            record.endDate,
            record.time,
            record.location,
            record.description,
            record.imageAlt
        ].filter((value) => typeof value === 'string' && value.trim()).join(' ');

        document.text = `${document.text} ${structuredText}`.replace(/\s+/g, ' ').trim();
    }
}

const reachable = new Set();
const pending = ['index.html', 'html/components/header.html', 'html/components/footer.html'];
while (pending.length) {
    const pagePath = pending.pop();
    if (reachable.has(pagePath) || !markupByUrl.has(pagePath)) continue;
    reachable.add(pagePath);
    const html = markupByUrl.get(pagePath)
        .replace(/<!--([\s\S]*?)-->/g, '')
        .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    const sourcePath = pagePath.startsWith('html/components/') ? 'index.html' : pagePath;
    for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
        const target = resolvePageUrl(match[1] ?? match[2] ?? match[3], sourcePath);
        if (target) pending.push(target);
    }
    pending.push(...(listingLinks.get(pagePath) || []));
}

const linkedDocuments = documents.filter((document) => reachable.has(document.url))
    .map((document) => ({ ...document, url: cleanUrls ? routes.get('/' + document.url).target : document.url }));
await writeFile(outputPath, `${JSON.stringify(linkedDocuments, null, 2)}\n`, 'utf8');
console.log(`Indexed ${linkedDocuments.length} linked HTML pages in ${path.relative(projectRoot, outputPath)}; excluded ${documents.length - linkedDocuments.length} unlinked pages.`);
