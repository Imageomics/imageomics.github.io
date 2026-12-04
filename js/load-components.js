
(function() {
    'use strict';

    const COMPONENT_CACHE_VERSION = 'clean-urls-2';

    const script = document.querySelector('script[src*="js/load-components.js"]');
    const siteRoot = new URL('../', script?.src || new URL('/js/load-components.js', window.location.href));

    function getCachedComponent(url) {
        try {
            const absoluteUrl = new URL(url, window.location.href).href;
            return window.sessionStorage.getItem(
                `imageomics-component:${COMPONENT_CACHE_VERSION}:${absoluteUrl}`
            );
        } catch (error) {
            return null;
        }
    }

    function cacheComponent(url, html) {
        try {
            const absoluteUrl = new URL(url, window.location.href).href;
            window.sessionStorage.setItem(
                `imageomics-component:${COMPONENT_CACHE_VERSION}:${absoluteUrl}`,
                html
            );
        } catch (error) {
            // Storage may be unavailable in private browsing or restricted contexts.
        }
    }

    function renderComponent(html, targetId) {
        const target = document.getElementById(targetId);
        if (!target) {
            console.error(`Target element #${targetId} not found`);
            return;
        }

        target.innerHTML = html;
        // Source fragments use root-relative authoring paths; generated fragments
        // already have absolute paths. Both must work from nested pages.
        target.querySelectorAll('[href], [src]').forEach((element) => {
            for (const attribute of ['href', 'src']) {
                const value = element.getAttribute(attribute);
                if (!value || /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(value)) continue;
                const url = new URL(value, siteRoot);
                element.setAttribute(attribute, url.pathname + url.search + url.hash);
            }
        });

        if (targetId === 'header-placeholder') {
            if (typeof window.initHamburger === 'function') {
                window.initHamburger();
            }
            if (typeof window.initSearchUI === 'function') {
                window.initSearchUI();
            }
            if (typeof window.initActiveNav === 'function') {
                window.initActiveNav();
            }
        }

        window.requestAnimationFrame(() => {
            target.classList.add('is-ready');
        });
    }

    function loadComponent(url, targetId) {
        const versionedUrl = `${url}?v=${COMPONENT_CACHE_VERSION}`;
        const cachedHtml = getCachedComponent(versionedUrl);
        if (cachedHtml) {
            renderComponent(cachedHtml, targetId);
            return;
        }

        fetch(versionedUrl, { cache: 'no-cache' })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`Failed to load ${url}: ${response.status}`);
                }
                return response.text();
            })
            .then((html) => {
                cacheComponent(versionedUrl, html);
                renderComponent(html, targetId);
            })
            .catch((error) => {
                console.error(`Error loading component from ${url}:`, error);
                const target = document.getElementById(targetId);
                const label = targetId === 'header-placeholder' ? 'Site navigation' : 'Footer';
                window.ImageomicsStates?.render(
                    target,
                    'error',
                    `${label} is temporarily unavailable.`,
                    { className: 'component-load-state' }
                );
                target?.classList.add('is-ready');
            });
    }

    function ensureFavicon() {
        if (document.querySelector('link[rel~="icon"]')) return;

        const favicon = document.createElement('link');
        favicon.rel = 'icon';
        favicon.type = 'image/png';
        favicon.href = new URL('images/Imageomics-logo.png', siteRoot).href;
        document.head.appendChild(favicon);
    }

    function initComponents() {
        const componentsPath = new URL('html/components/', siteRoot).href;

        ensureFavicon();
        loadComponent(`${componentsPath}header.html`, 'header-placeholder');
        loadComponent(`${componentsPath}footer.html`, 'footer-placeholder');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initComponents);
    } else {
        initComponents();
    }
})();
