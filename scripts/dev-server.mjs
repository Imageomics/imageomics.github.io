// Local preview with automatic rebuild and browser reload: `npm run dev`.
// Builds _site/, serves it, and rebuilds whenever a source file changes.
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { root, output } from './site-routes.mjs';

const START_PORT = Number(process.env.PORT) || 8080;
// Top-level folders whose changes should not trigger a rebuild.
const IGNORED = new Set(['_site', '.git', 'node_modules', '.github', '.vscode', 'scripts']);
// File extension -> Content-Type header, so browsers handle each file correctly.
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf'
};
// Injected into every HTML page; reloads the page when the server signals a rebuild.
// Clears the header/footer cache (see js/load-components.js) first so component edits show up.
const RELOAD_SCRIPT = `<script>new EventSource('/__dev/events').onmessage = () => {
try { Object.keys(sessionStorage).filter((key) => key.startsWith('imageomics-component:')).forEach((key) => sessionStorage.removeItem(key)); } catch {}
location.reload();
};</script>`;

const clients = new Set();   // Open browser connections waiting for reload signals.
let building = null;   // Promise while a build is running; requests wait for it.
let queued = false;     // True if a change arrived mid-build; triggers one more build.
let buildError = null; // Last build's error message, shown in the browser until fixed.

// Run one build script as a child process; rejects with its output if it fails.
function runStep(script, args = []) {
    return new Promise((resolve, reject) => {
        let log = '';
        const child = spawn(process.execPath, [path.join(root, 'scripts', script), ...args], { cwd: root });
        child.stdout.on('data', (chunk) => { log += chunk; });
        child.stderr.on('data', (chunk) => { log += chunk; });
        child.on('error', reject);
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(log.trim() || `${script} exited with code ${code}`))));
    });
}

// Rebuild the site and search index, then tell open browsers to reload.
// Only one build runs at a time; changes during a build queue a single follow-up build.
function build() {
    if (building) { queued = true; return building; }
    building = (async () => {
        const started = Date.now();
        try {
            await runStep('build-site.mjs');
            await runStep('build-search-index.mjs', [path.join(output, 'data', 'search-index.json')]);
            buildError = null;
            console.log(`✔ Site rebuilt in ${((Date.now() - started) / 1000).toFixed(1)}s`);
        } catch (error) {
            buildError = error.message;
            console.error(`\n✘ The site could not be built. Fix the problem below and save again:\n\n${buildError}\n`);
        }
    })();
    return building.then(() => {
        building = null;
        for (const client of clients) client.write('data: reload\n\n');
        if (queued) { queued = false; return build(); }
    });
}

// HTML page that shows a build error in the browser (and reloads once it's fixed).
function errorPage(message) {
    const escaped = message.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Build error</title></head>
<body style="font-family:system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem">
<h1 style="color:#b00020">The site could not be built</h1>
<p>Fix the problem described below and save the file. This page will reload on its own.</p>
<pre style="white-space:pre-wrap;background:#f6f6f6;padding:1rem;border-radius:6px">${escaped}</pre>
${RELOAD_SCRIPT}</body></html>`;
}

// Handle one HTTP request: serve the reload event stream, a build error, or a file from _site/.
async function handle(request, response) {
    const url = new URL(request.url, 'http://localhost');
    // Long-lived connection the reload script listens on.
    if (url.pathname === '/__dev/events') {
        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        response.write(': connected\n\n');
        clients.add(response);
        request.on('close', () => clients.delete(response));
        return;
    }
    // Wait for any running build (and any follow-up build it queues) so pages are never served partially built.
    while (building) await building;
    if (buildError) {
        response.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        return response.end(errorPage(buildError));
    }

    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { response.writeHead(400); return response.end('Bad request'); }
    let file = path.join(output, pathname);
    // Block paths like /../ that would escape _site/.
    if (file !== output && !file.startsWith(output + path.sep)) { response.writeHead(403); return response.end('Forbidden'); }

    try {
        if ((await stat(file)).isDirectory()) {
            // Match GitHub Pages: /news -> /news/
            if (!pathname.endsWith('/')) {
                response.writeHead(301, { Location: pathname + '/' + url.search });
                return response.end();
            }
            file = path.join(file, 'index.html');
        }
        let body = await readFile(file);
        const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
        // Add the reload script just before the last </body> (or at the end if there isn't one).
        if (file.endsWith('.html')) {
            const html = body.toString('utf8');
            body = html.includes('</body>') ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${RELOAD_SCRIPT}</body>`) : html + RELOAD_SCRIPT;
        }
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        response.end(body);
    } catch {
        response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(`<!DOCTYPE html><meta charset="utf-8"><title>Not found</title><h1>Page not found</h1><p>Nothing exists at <code>${pathname.replace(/</g, '&lt;')}</code>.</p><p><a href="/">Go to the homepage</a></p>${RELOAD_SCRIPT}`);
    }
}

// Start the server, trying the next port (up to 20 more) if this one is taken.
function listen(port) {
    const server = http.createServer((request, response) => {
        handle(request, response).catch((error) => {
            console.error(error);
            if (!response.headersSent) response.writeHead(500);
            response.end('Server error');
        });
    });
    server.once('error', (error) => {
        if (error.code === 'EADDRINUSE' && port < START_PORT + 20) listen(port + 1);
        else { console.error(error.message); process.exit(1); }
    });
    // Print instructions for the user (view and exit)
    server.listen(port, 'localhost', () => {
        console.log(`\n  Preview: http://localhost:${port}/\n`);
        console.log('  Edits are rebuilt and the browser reloads automatically.');
        console.log('  Press Ctrl+C to stop.\n');
    });
}

// Watch the project for edits; skip ignored folders and hidden files, and wait
// 200 ms after the last change so a burst of saves triggers only one rebuild.
let timer;
watch(root, { recursive: true }, (event, filename) => {
    if (!filename) return;
    const parts = filename.split(/[\\/]/);
    if (IGNORED.has(parts[0]) || parts.some((part) => part.startsWith('.'))) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
        console.log(`Change detected: ${parts.join('/')}`);
        build();
    }, 200);
});

// Start watching (above) before the first build so saves made during it still queue a rebuild.
console.log('Building the site…');
await build();

listen(START_PORT);
