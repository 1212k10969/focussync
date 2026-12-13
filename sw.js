const PREFIX = 'focussync-pwa-';
const CACHE_NAME = PREFIX + 'v9-1.5.0';
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./voice.css",
  "./app.js",
  "./core.js",
  "./voice.js",
  "./sync.js",
  "./icon-192.png",
  "./icon-512.png",
  "./manifest.json",
  "./sounds/Ba.mp3",
  "./sounds/BellNotification.mp3",
  "./sounds/BellRing.mp3",
  "./sounds/Deng.wav",
  "./sounds/Ding.mp3",
  "./sounds/DingEnd.MP3",
  "./sounds/KeTingEnd.MP3",
  "./sounds/Livechat.mp3",
  "./sounds/Notification.mp3",
  "./sounds/Notification2.mp3",
  "./sounds/Notification3.mp3",
  "./sounds/Piano.mp3",
  "./sounds/Rock.mp3"
];

// One consistent app shell per version, including every built-in chime.
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME)
    .then(cache=>cache.addAll(ASSETS.map(path=>new Request(path,{cache:'reload'}))))
    .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys
    .filter(k=>k.startsWith(PREFIX) && k!==CACHE_NAME).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const req = event.request;
  if (req.method!=='GET' || !req.url.startsWith(self.registration.scope)) return;
  const path = new URL(req.url);
  path.search = '';
  if (!ASSETS.some(a=>new URL(a,self.registration.scope).href===path.href)) return;
  event.respondWith((async()=>{
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(path.href);
    if (!hit) return fetch(req);
    // WebKit requests byte ranges for media even when playing a small file.
    const bytes = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '');
    if (!bytes) return hit;
    const data = await hit.arrayBuffer();
    const start = Number(bytes[1]), end = Math.min(data.byteLength-1,bytes[2]?Number(bytes[2]):Infinity);
    if (start>end) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+data.byteLength}});
    return new Response(data.slice(start,end+1),{status:206,headers:{
      'Content-Type':hit.headers.get('Content-Type'),'Content-Length':String(end-start+1),
      'Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+data.byteLength
    }});
  })());
});
