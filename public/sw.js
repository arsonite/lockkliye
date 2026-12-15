// Network first with the cache as fallback: the app opens offline, and an online start never shows an old build
const CACHE = 'lockkliye-shell-v2';

self.addEventListener('install', () => self.skipWaiting());
// Older caches are dropped: they may hold data of the API, which must never be kept where another login could get it
self.addEventListener('activate', (event) =>
    event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))).then(() => self.clients.claim())),
);

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    // The data (and who is logged in) is never served from the cache: it belongs to one user and an old state would look real
    if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/hsdb/') || url.pathname.startsWith('/_homepie/')) {
        return;
    }
    event.respondWith(
        fetch(request)
            .then((response) => {
                if (response.ok) {
                    const copy = response.clone();
                    caches.open(CACHE).then((cache) => cache.put(request, copy));
                }
                return response;
            })
            .catch(() => caches.match(request).then((hit) => hit ?? caches.match(self.registration.scope))),
    );
});
