'use strict';

const CACHE_NAME = 'ts-jiotv-static-v1';
const STATIC_ASSETS = [
    './app/assets/css/app.css',
    './app/assets/css/watch.css',
    './app/assets/css/player.css',
    './app/assets/js/app.js',
    './app/assets/js/banner.js',
    './app/assets/js/catalog.js',
    './app/assets/js/guide.js',
    './app/assets/js/settings.js',
    './app/assets/images/mark.svg',
    './app/assets/vendor/manrope.woff2',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {})),
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
        ),
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;

    // Never cache live streams, manifests, API calls, login, or settings pages.
    if (
        url.pathname.includes('/live') ||
        url.pathname.includes('/stream') ||
        url.pathname.includes('/play') ||
        url.pathname.includes('/catchup') ||
        url.pathname.includes('/login') ||
        url.pathname.includes('/settings') ||
        url.pathname.includes('/preferences') ||
        url.pathname.includes('/playlist') ||
        url.pathname.includes('/epg') ||
        url.pathname.endsWith('.m3u8') ||
        url.pathname.endsWith('.mpd') ||
        url.pathname.endsWith('.ts')
    ) {
        return;
    }

    const isStatic =
        url.pathname.includes('/app/assets/css/') ||
        url.pathname.includes('/app/assets/js/') ||
        url.pathname.includes('/app/assets/vendor/') ||
        url.pathname.includes('/app/assets/images/');

    if (!isStatic) return;

    event.respondWith(
        caches.match(req).then((cached) => {
            const network = fetch(req)
                .then((res) => {
                    if (res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                })
                .catch(() => cached);
            return cached || network;
        }),
    );
});
