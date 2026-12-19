// begin code

/**
 * Service worker module for the svision application. It precaches the
 * application assets on install, removes stale caches on activation, and
 * serves GET requests from the cache (with a network fallback) while bypassing
 * dynamic data endpoints. The version and asset list are injected at build
 * time via the PHP placeholders below.
 */

const CACHE_PREFIX = self.registration.scope;
const CACHE_VERSION = CACHE_PREFIX+'v'+'PHP_VERSION_PLACEHOLDER';
// an application of several platforms (R-065) has a cache per platform, so
// that going back to a platform downloads nothing; '' in an ordinary one
const PLATFORM = 'PHP_PLATFORM_PLACEHOLDER';
const CACHE_NAME = PLATFORM ? CACHE_VERSION+'.'+PLATFORM : CACHE_VERSION;
const ASSETS = [/* PHP_ASSETS_PLACEHOLDER */];

/**
 * Install handler: opens the versioned cache and stores each asset listed in
 * ASSETS individually (forcing a fresh network fetch). Caching is resilient —
 * a single failing asset is logged and skipped instead of aborting the whole
 * pre-cache. Intentionally no skipWaiting: the updated worker stays waiting so
 * the running session keeps being served by the old worker's cache; the new
 * version takes over via the in-app upgrade (upgradeApp) or on the next launch
 * after all tabs are closed.
 * @param {ExtendableEvent} event - The service worker install event.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(
        ASSETS.map((url) => precache(cache, url)
          .catch((error) => console.error('[sw] precache failed:', url, error)))
      ))
  );
});

/**
 * Stores one asset in the cache, fetched fresh from the network. The cache of
 * a platform (R-065) outlives the worker that filled it — the worker is
 * replaced when the player switches the platform — so an asset already there
 * is kept: coming back to a platform downloads only what is missing. The
 * application shell is the exception; it says which platform runs.
 * @param {Cache} cache - The cache of this worker.
 * @param {string} url - The asset to store.
 * @returns {Promise} Settles when the asset is in the cache.
 */
function precache(cache, url) {
  const fresh = () => cache.add(new Request(url, { cache: 'reload' }));
  if (!PLATFORM || url === './') {
    return fresh();
  }
  return cache.match(url).then((hit) => hit ? undefined : fresh());
}

/**
 * Activate handler: deletes any previously stored caches that belong to this
 * scope but do not match the current CACHE_NAME (the caches of the other
 * platforms of the same version stay, see PLATFORM). Intentionally no
 * clients.claim: pages loaded under the previous worker keep it until they
 * navigate/reload, so a session never switches caches mid-flight.
 * @param {ExtendableEvent} event - The service worker activate event.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(
      names
        .filter((name) => name.startsWith(CACHE_PREFIX))
        .filter((name) => name !== CACHE_NAME && !(PLATFORM && name.startsWith(CACHE_VERSION+'.')))
        .map((name) => caches.delete(name))
    ))
  );
});

/**
 * Fetch handler: serves cached responses for same-origin GET requests, falling
 * back to the network and, for navigation requests, to the cached root page.
 * On a cache miss the successful network response is also added to the cache
 * (runtime caching) so assets not covered by the pre-cache become available
 * offline after first use. Non-GET requests, cross-origin requests, and dynamic
 * data endpoints (paths containing '/data/' or query strings ending with
 * '.data', '.db', or '.post') are passed through untouched.
 * @param {FetchEvent} event - The service worker fetch event.
 */
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/data/')) return;
  if (url.search.endsWith('.data') || url.search.endsWith('.db') || url.search.endsWith('.post')) return;

  // an application of several platforms answers from the cache of its
  // platform only: the shell './' is in every platform's cache and differs
  const cached = PLATFORM
    ? (request, options) => caches.open(CACHE_NAME).then((cache) => cache.match(request, options))
    : (request, options) => caches.match(request, options);
  event.respondWith(
    cached(event.request, { ignoreSearch: true })
      .then((hit) => hit || fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }))
      .catch(() => event.request.mode === 'navigate' ? cached('./') : undefined)
  );
});
