// Service worker mínimo do Habblaud (PWA): guarda só o "casco" estático para abrir o app instalado.
// Nunca guarda /api/* nem fluxos SSE (dados ao vivo sempre vêm da rede). HTML: rede primeiro.
const CACHE = 'habblaud-shell-v1';
const SHELL = ['/', '/manifest.webmanifest', '/assets/brand/icon-192.png', '/assets/brand/icon-512.png', '/assets/brand/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => undefined)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('habblaud-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Dados ao vivo, SSE, terminal e qualquer outra rota de API: direto na rede, sem cache.
  if (url.pathname.startsWith('/api/') || req.headers.get('accept')?.includes('text/event-stream')) return;
  const put = (res) => {
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
    }
    return res;
  };
  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    // HTML: rede primeiro; sem rede, o último casco guardado.
    event.respondWith(fetch(req).then((res) => (res.ok ? (caches.open(CACHE).then((c) => c.put('/', res.clone())).catch(() => undefined), res) : res)).catch(() => caches.match('/').then((r) => r || Response.error())));
    return;
  }
  // Arquivos estáticos (bundle com hash, ícones, arte): cache primeiro, atualiza na rede.
  if (url.pathname.startsWith('/bundle/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(put)));
  }
});
