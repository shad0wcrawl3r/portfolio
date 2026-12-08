export const SR = 16000;

// Mic → AudioWorklet → main thread, as raw frames at the context's rate.
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('tap', Tap);
`;

// Box-filter downsampler that keeps its phase across chunks.
class Downsampler {
  private ratio: number;
  private acc = 0;
  private n = 0;
  private pos = 0;
  constructor(from: number) {
    this.ratio = from / SR;
  }
  push(input: Float32Array): Float32Array {
    const out = new Float32Array(Math.ceil(input.length / this.ratio) + 1);
    let k = 0;
    for (let i = 0; i < input.length; i++) {
      this.acc += input[i];
      this.n++;
      this.pos += 1;
      if (this.pos >= this.ratio) {
        out[k++] = this.acc / this.n;
        this.acc = 0;
        this.n = 0;
        this.pos -= this.ratio;
      }
    }
    return out.subarray(0, k);
  }
}

/** Growable Float32 buffer for 16 kHz PCM. */
export class Pcm {
  data = new Float32Array(SR * 60);
  length = 0;
  push(x: Float32Array) {
    if (this.length + x.length > this.data.length) {
      const next = new Float32Array(Math.max(this.data.length * 2, this.length + x.length));
      next.set(this.data.subarray(0, this.length));
      this.data = next;
    }
    this.data.set(x, this.length);
    this.length += x.length;
  }
  view(from = 0, to = this.length) {
    return this.data.subarray(from, to);
  }
}

function pickMime() {
  for (const m of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

/**
 * Records the mic twice over: a compressed file (MediaRecorder) to keep and
 * download, and 16 kHz PCM for whisper, so a fresh recording can be
 * transcribed without decoding it again.
 */
export class Recorder {
  pcm = new Pcm();
  level = 0;
  onPcm: ((chunk: Float32Array) => void) | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private rec: MediaRecorder | null = null;
  private parts: Blob[] = [];
  private startedAt = 0;

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const down = new Downsampler(this.ctx.sampleRate);
    this.node = new AudioWorkletNode(this.ctx, 'tap');
    this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const pcm = down.push(e.data);
      let peak = 0;
      for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
      this.level = Math.max(peak, this.level * 0.9);
      this.pcm.push(pcm);
      this.onPcm?.(pcm);
    };
    this.ctx.createMediaStreamSource(this.stream).connect(this.node);

    const mimeType = pickMime();
    this.rec = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.parts = [];
    this.rec.ondataavailable = (e) => e.data.size && this.parts.push(e.data);
    this.rec.start(1000);
    this.startedAt = performance.now();
  }

  get seconds() {
    return this.startedAt ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  async stop(): Promise<{ blob: Blob; pcm: Float32Array; duration: number }> {
    const rec = this.rec!;
    const done = new Promise<void>((r) => (rec.onstop = () => r()));
    rec.stop();
    await done;
    this.node?.port.close();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close();
    const blob = new Blob(this.parts, { type: rec.mimeType || 'audio/webm' });
    const pcm = this.pcm.view().slice();
    return { blob, pcm, duration: pcm.length / SR };
  }
}

/** Decode any audio file the browser can play into 16 kHz mono PCM. */
export async function decodeTo16k(blob: Blob): Promise<Float32Array> {
  const bytes = await blob.arrayBuffer();
  const tmp = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await tmp.decodeAudioData(bytes);
  } finally {
    tmp.close();
  }
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * SR), SR);
  const src = off.createBufferSource();
  src.buffer = decoded; // mixed down to mono by the 1-channel destination
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  return out.getChannelData(0);
}
