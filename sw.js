// Offline copy for the public site. A traveller abroad often has no data connection: without this the page did not
// open at all. Rules:
//   - this site's own files (page, data, images): the network first, so nothing is ever staler than it has to be; the
//     stored copy only when the network fails or takes over 8 seconds. Every good answer replaces the stored copy.
//   - the two libraries and the fonts (other hosts, versioned addresses): the stored copy first.
//   - everything else (USGS and GDACS live checks, tiles, outside links): untouched. A live check must never be
//     answered from a copy.
// Only what the visitor has opened is stored: the map and the files loaded at start are there after one visit, a
// guide or a country file after it has been opened once. The page's own date banners say how old the data is.
const CACHE = "trm-1";
const LIBS = /(^|\.)(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const key = u => u.origin + u.pathname;  // "?v=..." variants share one stored copy

async function networkFirst(req, u) {
  const cache = await caches.open(CACHE);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(req, { signal: ctl.signal });
    if (res.ok) cache.put(key(u), res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(key(u)) || (req.mode === "navigate" ? await cache.match(new URL("./", self.registration.scope).href) : null);
    if (hit) return hit;
    throw err;
  } finally { clearTimeout(timer); }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") cache.put(req.url, res.clone()).catch(() => {});
  return res;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) e.respondWith(networkFirst(req, u));
  else if (LIBS.test(u.hostname)) e.respondWith(cacheFirst(req));
});
