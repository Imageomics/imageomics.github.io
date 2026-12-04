// Shared by Node build tools and browser code; no runtime dependencies.
(function (root) {
    'use strict';
    function cleanPath(pathname) {
        if (pathname.startsWith('/html/components/')) return pathname;
        const page = pathname.replace(/^\/html\//, '/');
        if (page.endsWith('/index.html')) return page.slice(0, -10);
        if (page.endsWith('.html')) return page.slice(0, -5) + '/';
        return page;
    }
    function page(value) {
        if (!value || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(value)) return value;
        const url = new URL(value, 'https://imageomics.org/html/');
        return cleanPath(url.pathname) + url.search + url.hash;
    }
    function normalizeIndex(location) {
        if (location.pathname.endsWith('/index.html')) {
            location.replace(location.pathname.slice(0, -10) + location.search + location.hash);
        }
    }
    const api = { cleanPath, page, normalizeIndex };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else {
        root.ImageomicsUrls = api;
        normalizeIndex(root.location);
    }
})(typeof window === 'undefined' ? globalThis : window);
