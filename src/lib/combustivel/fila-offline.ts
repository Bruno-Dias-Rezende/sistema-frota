// Fila no celular para abastecimentos feitos sem sinal (IndexedDB guarda a foto também).
import type { NovoAbastecimento } from './tipos';

const DB = 'arizona-combustivel';
const STORE = 'fila';

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, erro) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'chave', autoIncrement: true });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => erro(req.error);
  });
}

async function tx<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir();
  return new Promise((ok, erro) => {
    const t = db.transaction(STORE, modo);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}

export type ItemFila = NovoAbastecimento & { chave?: number };

export const filaOffline = {
  adicionar: (a: NovoAbastecimento) => tx('readwrite', (s) => s.add(a)),
  listar: () => tx<ItemFila[]>('readonly', (s) => s.getAll() as IDBRequest<ItemFila[]>),
  remover: (chave: number) => tx('readwrite', (s) => s.delete(chave)),
};
