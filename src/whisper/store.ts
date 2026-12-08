// Recordings and their transcripts, kept in this browser's IndexedDB.

import type { Segment } from './client';
import type { ModelId } from './models';

export type Output = { model: ModelId; lang: string; segments: Segment[]; at: number; ms: number; gpu: boolean };

export type Recording = {
  id: string;
  name: string;
  createdAt: number;
  duration: number; // seconds
  mime: string;
  blob: Blob;
  transcript?: Output;
  translation?: Output;
};

const DB = 'whisper-recordings';
const STORE = 'recordings';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'id' });
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const rq = fn(db.transaction(STORE, mode).objectStore(STORE));
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}

export const store = {
  async list(): Promise<Recording[]> {
    const all = await tx<Recording[]>('readonly', (s) => s.getAll() as IDBRequest<Recording[]>);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  put(r: Recording) {
    return tx('readwrite', (s) => s.put(r));
  },
  remove(id: string) {
    return tx('readwrite', (s) => s.delete(id));
  },
};

export function newId() {
  return crypto.randomUUID();
}
