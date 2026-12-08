export type ModelId = 'tiny.en' | 'base.en' | 'small.en' | 'medium.en' | 'large-v3-turbo' | 'large-v3';

const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/';

export type Model = {
  label: string;
  mb: number;
  multilingual: boolean;
  translates: boolean; // turbo was trained without translation data
  url: string;
  hint: string;
};

// Smallest first: each step is more accurate and slower than the last.
export const MODELS: Record<ModelId, Model> = {
  'tiny.en': { label: 'tiny.en', mb: 31, multilingual: false, translates: false, url: HF + 'ggml-tiny.en-q5_1.bin', hint: 'fastest, rough' },
  'base.en': { label: 'base.en', mb: 57, multilingual: false, translates: false, url: HF + 'ggml-base.en-q5_1.bin', hint: 'fast' },
  'small.en': { label: 'small.en', mb: 190, multilingual: false, translates: false, url: HF + 'ggml-small.en-q5_1.bin', hint: 'good balance for English' },
  'medium.en': { label: 'medium.en', mb: 539, multilingual: false, translates: false, url: HF + 'ggml-medium.en-q5_0.bin', hint: 'accurate English, slow' },
  'large-v3-turbo': {
    label: 'large-v3-turbo',
    mb: 574,
    multilingual: true,
    translates: false,
    url: HF + 'ggml-large-v3-turbo-q5_0.bin',
    hint: 'multilingual and quick for its size; no translation, can loop on mixed Nepali/English',
  },
  'large-v3': {
    label: 'large-v3',
    mb: 1081,
    multilingual: true,
    translates: true,
    url: HF + 'ggml-large-v3-q5_0.bin',
    hint: 'most accurate; Nepali/English, translates to English. Slowest',
  },
};

export const MODEL_ORDER = Object.keys(MODELS) as ModelId[];

export const LANGS: [string, string][] = [
  ['auto', 'Auto-detect'],
  ['en', 'English'],
  ['ne', 'Nepali'],
  ['hi', 'Hindi'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['ja', 'Japanese'],
  ['zh', 'Chinese'],
];

const CACHE = 'whisper-models-v1';

export async function fetchModel(id: ModelId, onProgress: (p: number) => void): Promise<ArrayBuffer> {
  const url = MODELS[id].url;
  const cache = 'caches' in window ? await caches.open(CACHE) : null;
  const hit = await cache?.match(url);
  if (hit) {
    onProgress(1);
    return hit.arrayBuffer();
  }

  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok || !res.body) throw new Error(`model download failed (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) onProgress(got / total);
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) {
    buf.set(c, o);
    o += c.length;
  }
  try {
    await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } }));
  } catch {
    // Quota or private mode: still works, just downloads again next time.
  }
  return buf.buffer;
}

export async function cachedModels(): Promise<Set<ModelId>> {
  const out = new Set<ModelId>();
  if (!('caches' in window)) return out;
  const cache = await caches.open(CACHE);
  for (const id of MODEL_ORDER) if (await cache.match(MODELS[id].url)) out.add(id);
  return out;
}
