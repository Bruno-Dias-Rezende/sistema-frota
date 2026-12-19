// Ajuda para funcionar sem internet: service worker, cópia da sessão e dos postos no celular.
import type { PostoProximo, Sessao } from './tipos';

type SessaoOk = Extract<Sessao, { status: 'ok' }>;
export type PostoGuardado = PostoProximo & { lat?: number | null; lng?: number | null; raio_m?: number | null };

const K_SESSAO = 'arz_comb_sessao';
const K_POSTOS = 'arz_comb_postos';

const ler = <T,>(k: string): T | null => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
};
const gravar = (k: string, v: unknown) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* sem espaço ou modo privado */
  }
};

export const sessaoGuardada = {
  ler: () => ler<SessaoOk>(K_SESSAO),
  gravar: (s: SessaoOk | null) => gravar(K_SESSAO, s),
};

export const postosGuardados = {
  ler: () => ler<{ combustivel: string | null; postos: PostoGuardado[]; em: string }>(K_POSTOS),
  gravar: (combustivel: string | null, postos: PostoGuardado[]) => gravar(K_POSTOS, { combustivel, postos, em: new Date().toISOString() }),
};

export function distanciaM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = (g: number) => (g * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
}

/** Lista guardada, com a distância recalculada pelo GPS do celular (funciona sem internet). */
export function postosOffline(lat: number | null, lng: number | null): PostoGuardado[] | null {
  const g = postosGuardados.ler();
  if (!g?.postos?.length) return null;
  return g.postos
    .map((p) => {
      const d = lat != null && lng != null && p.lat != null && p.lng != null ? distanciaM(lat, lng, p.lat, p.lng) : null;
      return { ...p, distancia_m: d, dentro_raio: d != null && d <= (p.raio_m ?? 300) };
    })
    .sort((a, b) => (a.distancia_m ?? 1e12) - (b.distancia_m ?? 1e12) || a.nome.localeCompare(b.nome));
}

export function novoIdCliente(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const n = (Math.random() * 16) | 0;
      return (c === 'x' ? n : (n & 0x3) | 0x8).toString(16);
    });
  }
}

/** Instala o service worker e pede para guardar os arquivos que a página usou. */
export async function ativarOffline() {
  try {
    if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || location.hostname === 'localhost')) return;
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const urls = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((u) => u.startsWith(location.origin) && /\/_next\/static\/|\.(png|ico|svg|woff2?)$/.test(u));
    (reg.active ?? navigator.serviceWorker.controller)?.postMessage({ tipo: 'guardar', urls: [...new Set([...urls, location.origin + '/m/combustivel'])] });
  } catch {
    /* navegador sem suporte: segue funcionando com internet */
  }
}

/** Pede ao navegador para enviar a fila assim que houver sinal, mesmo com o app fechado (Android/Chrome). */
export async function agendarEnvioSegundoPlano() {
  try {
    const reg = await navigator.serviceWorker?.ready;
    const sync = (reg as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } })?.sync;
    if (sync) await sync.register('enviar-fila');
  } catch {
    /* sem suporte (iPhone): envia ao abrir o app */
  }
}
