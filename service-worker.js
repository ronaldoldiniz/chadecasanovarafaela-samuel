const CACHE_VERSION = 'cha-casa-nova-rs-v2.4.0';
const STATIC_CACHE = `${CACHE_VERSION}-static`;

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './presentes.html',
  './meus-presentes.html',
  './privacidade.html',
  './offline.html',
  './manifest.webmanifest',
  './assets/css/global.css',
  './assets/css/home.css',
  './assets/css/presentes.css',
  './assets/css/responsive.css',
  './assets/icons/favicon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/images/backgrounds/hero-home.jpg',
  './assets/images/categorias/cozinha.jpg',
  './assets/images/categorias/quarto.jpg',
  './assets/images/categorias/banheiro.jpg',
  './assets/images/categorias/sala.jpg',
  './assets/images/categorias/lavanderia.jpg',
  './assets/images/categorias/organizacao.jpg',
  './assets/images/categorias/decoracao.jpg',
  './assets/images/categorias/eletrodomesticos.jpg',
  './assets/images/pix/qrcode-pix-rafaela.webp',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('cha-casa-nova-rs-') && key !== STATIC_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isFirebaseOrPrivateRequest(url) {
  const host = url.hostname;
  return (
    host.includes('googleapis.com') ||
    host.includes('firebaseio.com') ||
    host.includes('firebaseapp.com') ||
    host.includes('identitytoolkit.googleapis.com') ||
    host.includes('securetoken.googleapis.com') ||
    url.pathname.endsWith('/admin.html')
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Nunca armazena dados do Firestore, Auth ou páginas administrativas em cache público
  if (isFirebaseOrPrivateRequest(url)) {
    return;
  }

  // Navegação HTML: Network-first com fallback para página offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && url.origin === self.location.origin) {
            const clone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match('./offline.html')),
        ),
    );
    return;
  }

  // Scripts e estilos: Network-first para refletir atualizações imediatamente
  if (url.origin === self.location.origin && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request)),
    );
    return;
  }

  // Imagens e ícones estáticos da mesma origem: Stale-while-revalidate seguro
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok) {
              const clone = response.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      }),
    );
  }
});

