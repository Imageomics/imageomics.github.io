import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { output } from './site-routes.mjs';
const port = Number(process.env.PORT || 5500);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };
const server = http.createServer(async (request, response) => {
    try {
        const url = new URL(request.url, 'http://localhost');
        let file = path.resolve(output, '.' + decodeURIComponent(url.pathname));
        if (file !== output && !file.startsWith(output + path.sep)) { response.writeHead(403).end(); return; }
        if ((await stat(file)).isDirectory()) {
            if (!url.pathname.endsWith('/')) { response.writeHead(301, { Location: url.pathname + '/' + url.search }).end(); return; }
            file = path.join(file, 'index.html');
        }
        const content = await readFile(file);
        response.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        response.end(request.method === 'HEAD' ? undefined : content);
    } catch { response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); }
});
server.on('error', (error) => { console.error(`${error.message}. Stop the existing Go Live server or choose PORT=5501.`); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log(`Clean URL preview: http://127.0.0.1:${port}/ (serving _site/)`));
