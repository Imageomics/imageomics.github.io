// Runs before meta refresh. Retain query strings/fragments and avoid a Back loop.
(function () {
    'use strict';
    const canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) return;
    const target = new URL(canonical.href);
    const destination = target.pathname + (window.location.search || target.search) + (window.location.hash || target.hash);
    if (destination !== window.location.pathname + window.location.search + window.location.hash) window.location.replace(destination);
})();
