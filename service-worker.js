const CACHE_NAME = 'bunkvibe-app-v2';
const APP_SHELL = [
    '/',
    '/index.html',
    '/manifest.webmanifest',
    '/assets/logo.jpg',
    '/assets/icons/bunkvibe-192.png',
    '/assets/icons/bunkvibe-512.png',
    '/css/styles.css',
    '/js/supabase-client.js',
    '/js/state-auth.js',
    '/js/attendance-engine.js',
    '/js/tab-home-today.js',
    '/js/tab-calendar-subjects.js',
    '/js/tab-smart-recovery.js',
    '/js/tab-routine-setup.js',
    '/js/tab-automatic-routine.js',
    '/js/tab-reports-reminders.js',
    '/js/tab-todo-list.js',
    '/js/app.js',
    '/js/pwa-install.js',
    '/tabs/home-today.html',
    '/tabs/calendar-subjects.html',
    '/tabs/todo-list.html',
    '/tabs/smart-recovery-simulator.html',
    '/tabs/routine-setup.html',
    '/tabs/automatic-routine.html',
    '/tabs/reports-reminders.html',
    '/tabs/buy-me-a-coffee.html',
    '/privacy.html',
    '/terms.html'
];
const APP_SHELL_PATHS = new Set(APP_SHELL.map(path => new URL(path, self.location.origin).pathname));

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(key => key.startsWith('bunkvibe-app-') && key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then(response => {
                    if (!response.ok) return response;
                    return caches.open(CACHE_NAME)
                        .then(cache => cache.put(request, response.clone()))
                        .then(() => response);
                })
                .catch(async () => (await caches.match(request)) || caches.match('/index.html'))
        );
        return;
    }

    if (!APP_SHELL_PATHS.has(url.pathname)) return;

    event.respondWith((async() => {
        try {
            const response = await fetch(request, { cache: 'no-cache' });
            if (response.ok) {
                const cache = await caches.open(CACHE_NAME);
                await cache.put(request, response.clone());
            }
            return response;
        } catch (error) {
            const cached = await caches.match(request);
            if (cached) return cached;
            throw error;
        }
    })());
});
