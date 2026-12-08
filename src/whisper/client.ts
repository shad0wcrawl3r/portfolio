// Talks to the whisper engine running in a Web Worker (public/whisper/whisper-{gpu,cpu}.js;
// message protocol in wasm/worker-pre.js). One request runs at a time.

import { fetchModel, MODELS, type ModelId } from './models';

export type Segment = { t0: number; t1: number; text: string };
export type Result = { lang: string; segments: Segment[] };
export type Device = { name: string; description: string; type: 'gpu' | 'igpu' | 'cpu' | 'accel' };
export type Variant = 'gpu' | 'cpu';
export type Compute = 'auto' | 'gpu' | 'cpu';

export type EngineState = {
  status: 'idle' | 'starting' | 'downloading' | 'loading' | 'ready' | 'busy' | 'error';
  error: string | null;
  variant: Variant | null;
  model: ModelId | null;
  download: number; // 0..1
  devices: Device[];
  gpuAvailable: boolean | null; // null until checked
  gpuName: string | null;
  gpuNote: string | null; // why Auto avoids the GPU in this browser
};

type Pending = {
  resolve: (r: Result) => void;
  reject: (e: Error) => void;
  onProgress?: (p: number) => void;
  onSegment?: (s: Segment) => void;
};

async function detectGpu(): Promise<{ ok: boolean; name: string | null }> {
  // The GPU build needs WebGPU for the backend and JSPI to await it from wasm.
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu || typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== 'function') {
    return { ok: false, name: null };
  }
  try {
    const adapter = (await gpu.requestAdapter()) as { info?: { vendor?: string; architecture?: string; description?: string } } | null;
    if (!adapter) return { ok: false, name: null };
    const i = adapter.info;
    const name = i ? [i.vendor, i.architecture].filter(Boolean).join(' ') || i.description || null : null;
    return { ok: true, name };
  } catch {
    return { ok: false, name: null };
  }
}

export class WhisperClient {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private loaded: ((m: { ok: boolean; devices: Device[] }) => void) | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private listeners = new Set<() => void>();
  private loadedKey = '';
  private loading: { key: string; p: Promise<void> } | null = null;
  private gpuCheck: Promise<void>;

  state: EngineState = {
    status: 'idle',
    error: null,
    variant: null,
    model: null,
    download: 0,
    devices: [],
    gpuAvailable: null,
    gpuName: null,
    gpuNote: null,
  };

  constructor() {
    // Firefox (and forks like Zen) expose WebGPU, but whisper's encoder stalls
    // there: it never finishes the first window. Auto keeps those on the CPU.
    const firefox = /firefox|gecko\/\d/i.test(navigator.userAgent) && !/chrome|chromium/i.test(navigator.userAgent);
    this.gpuCheck = detectGpu().then(({ ok, name }) =>
      this.set({
        gpuAvailable: ok,
        gpuName: name,
        gpuNote: ok && firefox ? "Firefox's WebGPU stalls on whisper, so Auto uses the CPU here" : null,
      }),
    );
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;

  private set(p: Partial<EngineState>) {
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l());
  }

  /** Which backend whisper actually ended up on after the last load. */
  get onGpu() {
    return this.state.variant === 'gpu' && this.state.devices.some((d) => d.type === 'gpu' || d.type === 'igpu');
  }

  private startWorker(variant: Variant) {
    this.worker?.terminate();
    this.pending.forEach((p) => p.reject(new Error('engine restarted')));
    this.pending.clear();
    const w = new Worker(`/whisper/whisper-${variant}.js`);
    this.worker = w;
    this.set({ status: 'starting', variant, model: null, devices: [], error: null });
    this.ready = new Promise((resolve, reject) => {
      w.onerror = (e) => reject(new Error(e.message || 'engine failed to start'));
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') resolve();
        else this.onMessage(m);
      };
    });
    return this.ready;
  }

  private onMessage(m: { type: string; id?: number; [k: string]: unknown }) {
    const p = m.id != null ? this.pending.get(m.id) : undefined;
    switch (m.type) {
      case 'loaded':
        this.loaded?.(m as unknown as { ok: boolean; devices: Device[] });
        break;
      case 'progress':
        p?.onProgress?.((m.p as number) / 100);
        break;
      case 'segment':
        p?.onSegment?.({ t0: m.t0 as number, t1: m.t1 as number, text: m.text as string });
        break;
      case 'result':
        this.pending.delete(m.id!);
        if (!this.pending.size) this.set({ status: 'ready' });
        p?.resolve(m.result as Result);
        break;
      case 'error':
        if (p) {
          this.pending.delete(m.id!);
          if (!this.pending.size) this.set({ status: 'ready' });
          p.reject(new Error(String(m.message ?? 'engine error')));
        } else {
          this.set({ status: 'error', error: String(m.message ?? 'engine error') });
        }
        break;
    }
  }

  /** Load a model, (re)starting the worker if the variant changed. Resolves once ready. */
  /** The engine a compute setting resolves to in this browser. */
  resolve(compute: Compute): Variant {
    if (!this.state.gpuAvailable || compute === 'cpu') return 'cpu';
    if (compute === 'gpu') return 'gpu';
    return this.state.gpuNote ? 'cpu' : 'gpu';
  }

  async load(id: ModelId, compute: Compute) {
    await this.gpuCheck;
    const variant = this.resolve(compute);
    const key = `${id}|${variant}`;
    if (this.loadedKey === key && this.worker) return;
    // Live preview and a job may both ask for the same model at once.
    if (this.loading?.key === key) return this.loading.p;
    const p = this.doLoad(id, variant, key);
    this.loading = { key, p };
    try {
      await p;
    } finally {
      if (this.loading?.p === p) this.loading = null;
    }
  }

  private async doLoad(id: ModelId, variant: Variant, key: string) {
    try {
      if (!this.worker || this.state.variant !== variant) await this.startWorker(variant);
      else await this.ready;
      this.loadedKey = '';
      this.set({ status: 'downloading', download: 0, model: null });
      const model = await fetchModel(id, (p) => this.set({ download: p }));
      this.set({ status: 'loading', download: 1 });
      const res = await new Promise<{ ok: boolean; devices: Device[] }>((resolve) => {
        this.loaded = resolve;
        this.worker!.postMessage({ type: 'load', model, gpu: variant === 'gpu' }, [model]);
      });
      if (!res.ok) throw new Error(`${MODELS[id].label} failed to load (out of memory?)`);
      this.loadedKey = key;
      this.set({ status: 'ready', model: id, devices: res.devices });
    } catch (e) {
      this.loadedKey = '';
      this.set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  }

  get busy() {
    return this.pending.size > 0;
  }

  transcribe(
    audio: Float32Array,
    opts: { lang: string; translate: boolean; live?: boolean },
    onProgress?: (p: number) => void,
    onSegment?: (s: Segment) => void,
  ): Promise<Result> {
    if (!this.worker || !this.state.model) return Promise.reject(new Error('no model loaded'));
    const id = this.nextId++;
    this.set({ status: 'busy' });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress, onSegment });
      // Copy, then transfer the copy: the caller keeps its buffer.
      const copy = audio.slice();
      this.worker!.postMessage(
        { type: 'transcribe', id, audio: copy, lang: opts.lang, translate: opts.translate, live: !!opts.live },
        [copy.buffer],
      );
    });
  }

  /** Stop a long job: the worker can't be interrupted, so restart it and reload the model. */
  async cancel(compute: Compute) {
    const id = this.state.model;
    this.loadedKey = '';
    this.loading = null;
    this.worker?.terminate();
    this.worker = null;
    this.pending.forEach((p) => p.reject(new Error('cancelled')));
    this.pending.clear();
    this.set({ status: 'idle', model: null });
    if (id) await this.load(id, compute).catch(() => {});
  }
}
