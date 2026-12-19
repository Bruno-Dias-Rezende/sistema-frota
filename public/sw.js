// Service worker do app do motorista (Grupo Arizona · Controle de Combustível)
// - guarda a tela /m/combustivel e seus arquivos para abrir SEM internet
// - envia em segundo plano os abastecimentos guardados no celular (Android/Chrome)
const CACHE = 'arz-comb-v1';
const PAGINA = '/m/combustivel';
const FIXOS = [PAGINA, '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/marca/grupo-arizona-horizontal.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FIXOS.map((u) => c.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const chaves = await caches.keys();
    await Promise.all(chaves.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// a página manda a lista dos arquivos que ela carregou, para ficarem guardados
self.addEventListener('message', (e) => {
  if (e.data && e.data.tipo === 'guardar' && Array.isArray(e.data.urls)) {
    caches.open(CACHE).then((c) => Promise.all(e.data.urls.map((u) => c.add(u).catch(() => {}))));
  }
  if (e.data && e.data.tipo === 'enviar-fila') enviarFila().catch(() => {});
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== self.location.origin || u.pathname.startsWith('/api/')) return;

  // tela do motorista: tenta a internet; sem sinal, abre a cópia guardada
  if (req.mode === 'navigate' && u.pathname.startsWith('/m/')) {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(PAGINA, copia)); }
          return r;
        })
        .catch(() => caches.match(PAGINA).then((r) => r || Response.error())),
    );
    return;
  }

  // arquivos do Next.js (têm código no nome, nunca mudam) e imagens: usa o guardado
  if (u.pathname.startsWith('/_next/static/') || /\.(png|ico|svg|webmanifest|woff2?)$/.test(u.pathname)) {
    e.respondWith(
      caches.match(req).then((guardado) => guardado || fetch(req).then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
        return r;
      })),
    );
  }
});

// ---------------------------------------------------------------- envio em segundo plano
self.addEventListener('sync', (e) => {
  if (e.tag === 'enviar-fila') e.waitUntil(enviarFila());
});

function abrirBanco() {
  return new Promise((ok, erro) => {
    const req = indexedDB.open('arizona-combustivel', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('fila', { keyPath: 'chave', autoIncrement: true });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => erro(req.error);
  });
}

function operacao(db, modo, fn) {
  return new Promise((ok, erro) => {
    const r = fn(db.transaction('fila', modo).objectStore('fila'));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}

async function enviarFila() {
  const db = await abrirBanco();
  const itens = await operacao(db, 'readonly', (s) => s.getAll());
  for (const it of itens) {
    const { foto, chave, ...dados } = it;
    const fd = new FormData();
    fd.append('dados', JSON.stringify(dados));
    fd.append('foto', foto, 'bomba.jpg');
    const r = await fetch('/api/m/registrar', { method: 'POST', body: fd, credentials: 'same-origin' }); // sem sinal: lança erro e o navegador tenta de novo depois
    if (r.status >= 500) throw new Error('servidor');
    const j = await r.json().catch(() => ({}));
    if (j.status === 'ok' || j.status === 'erro') await operacao(db, 'readwrite', (s) => s.delete(chave));
  }
  const clientes = await self.clients.matchAll();
  clientes.forEach((c) => c.postMessage({ tipo: 'fila-atualizada' }));
}
