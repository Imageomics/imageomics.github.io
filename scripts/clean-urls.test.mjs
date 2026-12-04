import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { cleanPath, readRoutes, rewriteUrl, root } from './site-routes.mjs';
import urls from '../js/site-urls.js';

async function fixture(t, files) {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'imageomics-route-test-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    for (const [name, value] of Object.entries({ 'index.html': '<title>Home</title>', ...files })) {
        const file = path.join(directory, name);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, value);
    }
    return directory;
}
test('clean paths include future pages, directory indexes, and dotted slugs', () => {
    for (const [source, expected] of [
        ['/index.html', '/'], ['/html/news.html', '/news/'], ['/html/about/vision.html', '/about/vision/'],
        ['/html/future/deep/page.html', '/future/deep/page/'], ['/html/events/conference/index.html', '/events/conference/'],
        ['/html/news/dr.-name..html', '/news/dr.-name./']
    ]) assert.equal(cleanPath(source), expected);
    assert.equal(cleanPath('/html/components/header.html'), '/html/components/header.html');
    assert.equal(urls.page('news/story.html?year=2026#section'), '/news/story/?year=2026#section');
    assert.equal(urls.page('https://example.org/paper.html'), 'https://example.org/paper.html');
});
test('new source files are discovered and existing aliases resolve in one hop', async (t) => {
    const directory = await fixture(t, {
        'html/future/page.html': '<title>New page</title>',
        'html/old.html': '<meta http-equiv="refresh" content="0; url=future/page.html">',
        'html/older.html': '<meta http-equiv="refresh" content="0; url=old.html">'
    });
    const routes = await readRoutes(directory);
    assert.equal(routes.get('/html/future/page.html').url, '/future/page/');
    assert.equal(routes.get('/html/older.html').target, '/future/page/');
    assert.equal(rewriteUrl('older.html?q=ai&amp;page=2#section', '/html/news.html', routes), '/future/page/?q=ai&page=2#section');
    assert.equal(rewriteUrl('/future/page/?q=ai#s', '/index.html', routes), '/future/page/?q=ai#s');
    assert.equal(rewriteUrl('//imageomics.org/html/older.html', '/index.html', routes), '/future/page/');
    assert.equal(rewriteUrl('../images/x.png', '/html/news.html', routes), '/images/x.png');
    assert.equal(rewriteUrl('https://external.org/news.html', '/index.html', routes), 'https://external.org/news.html');
});
test('duplicate routes, redirect loops, and missing destinations fail the build', async (t) => {
    const collision = await fixture(t, { 'html/news.html': 'News', 'html/news/index.html': 'Duplicate' });
    await assert.rejects(readRoutes(collision), /collision/);
    const overlap = await fixture(t, { 'html/html/news.html': 'Nested', 'html/news/index.html': 'Index' });
    await assert.rejects(readRoutes(overlap), /collision/);
    const cycle = await fixture(t, {
        'html/a.html': '<meta http-equiv="refresh" content="0; url=b.html">',
        'html/b.html': '<meta http-equiv="refresh" content="0; url=a.html">'
    });
    await assert.rejects(readRoutes(cycle), /loop/);
    const missing = await fixture(t, { 'html/a.html': '<meta http-equiv="refresh" content="0; url=missing.html">' });
    await assert.rejects(readRoutes(missing), /Missing redirect/);
});
test('legacy redirects preserve queries/fragments and never loop', async () => {
    const code = await readFile(path.join(root, 'js/redirect.js'), 'utf8');
    for (const target of ['/', '/news/', '/events/conference/']) {
        let replacement;
        const location = { pathname: '/html/old.html', search: '?q=ai&page=2', hash: '#section', replace(value) { replacement = value; } };
        const document = { querySelector: () => ({ href: 'https://imageomics.org' + target }) };
        vm.runInNewContext(code, { URL, document, window: { location } });
        assert.equal(replacement, target + '?q=ai&page=2#section');
        location.pathname = target; replacement = undefined;
        vm.runInNewContext(code, { URL, document, window: { location } });
        assert.equal(replacement, undefined);
    }
});
test('explicit index.html bookmarks normalize to directory URLs', async () => {
    for (const pathname of ['/index.html', '/news/index.html', '/about/vision/index.html']) {
        let replacement;
        const location = { pathname, search: '?from=bookmark', hash: '#section', replace(value) { replacement = value; } };
        urls.normalizeIndex(location);
        assert.equal(replacement, pathname.slice(0, -10) + '?from=bookmark#section');
    }
});
test('tracked search index works when publishing the repository root', async () => {
    const pages = JSON.parse(await readFile(path.join(root, 'data/search-index.json'), 'utf8'));
    assert(pages.length > 0);
    for (const page of pages) {
        assert(!page.url.startsWith('/') && page.url.endsWith('.html'), `Source index must use source paths: ${page.url}`);
        await readFile(path.join(root, page.url));
    }
});
