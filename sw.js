// Offline copy for the public site. A traveller abroad often has no data connection: without this the page did not
// open at all. Rules:
//   - this site's own files (page, data, images): the network first. The stored copy answers only when the network
//     fails, the server answers with an error, or a file that IS stored takes over 8 seconds; the download then goes on
//     in the background and replaces the copy. A file that is not stored is waited for as long as it takes.
//   - an answer taken from the copy carries "x-stored-copy: <date it was stored>"; the page tells the reader.
//   - the two libraries and the fonts (other hosts, versioned addresses): the stored copy first. Only answers known to
//     be good are stored (they are requested with CORS), so an error page of the CDN cannot be kept.
//   - everything else (USGS and GDACS live checks, outside links): untouched. A live check is never answered from a copy.
// The page sends the list of files it has loaded ({keep: [...]}), so a single visit is enough. A guide or a district map
// is stored once it has been opened.
const CACHE = "trm-2", WAIT = 8000;
const LIBS = /(^|\.)(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const own = u => u.origin === self.location.origin;
const key = u => own(u) ? u.origin + u.pathname : u.href;  // "?v=..." variants of our own files share one copy

// the whole body is read first, so a download that breaks off half way is never stored
async function store(u, res) {
  const body = await res.arrayBuffer(), h = new Headers(res.headers);
  h.delete("content-encoding"); h.delete("content-length");
  // the reader's own date (sv-SE prints YYYY-MM-DD); UTC was a day behind until 09:00 in Korea
  h.set("x-stored-copy", new Date().toLocaleDateString("sv-SE"));
  await (await caches.open(CACHE)).put(key(u), new Response(body, { status: 200, headers: h }));
}

async function networkFirst(e, req, u) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key(u)) || (req.mode === "navigate" ? await cache.match(new URL("./", self.registration.scope).href) : undefined);
  const net = fetch(req).then(async res => {
    if (!res.ok) return res;
    if (!hit) { e.waitUntil(store(u, res.clone()).catch(() => {})); return res; }  // nothing to fall back to: stream it
    const copy = res.clone(); await store(u, copy).catch(() => {}); return res;
  });
  if (!hit) return net;
  e.waitUntil(net.catch(() => {}));
  const late = new Promise(ok => setTimeout(ok, WAIT, null));
  const res = await Promise.race([net.catch(() => null), late]);
  return res && res.status < 500 ? res : hit;
}

async function cacheFirst(e, req, u) {
  const hit = await (await caches.open(CACHE)).match(key(u));
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) e.waitUntil(store(u, res.clone()).catch(() => {}));
  return res;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (own(u)) e.respondWith(networkFirst(e, req, u));
  else if (LIBS.test(u.hostname)) e.respondWith(cacheFirst(e, req, u));
});

self.addEventListener("message", e => {
  const list = e.data && Array.isArray(e.data.keep) ? e.data.keep.slice(0, 200) : [];
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const x of new Set(list)) {
      let u; try { u = new URL(x); } catch (err) { continue; }
      if (!own(u) && !LIBS.test(u.hostname)) continue;
      if (await cache.match(key(u))) continue;
      try { const res = await fetch(u.href, own(u) ? {} : { mode: "cors", credentials: "omit" }); if (res.ok) await store(u, res); } catch (err) { /* next visit */ }
    }
  })());
});
