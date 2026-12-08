// Rough text while recording. The current utterance is re-transcribed each time
// the engine is free, so its line grows as you speak; it's committed at a pause
// or before it outgrows a short window. The saved transcript comes from a full
// pass over the whole recording afterwards, which is more accurate.

import { SR } from './audio';
import type { WhisperClient } from './client';
import { cleanText } from './format';

const MAX_S = 8;
const MIN_SEND_S = 0.6;
const MIN_NEW_S = 0.4;
const END_SILENCE_S = 0.6;
const FRAME = 320; // 20 ms

export type LiveState = { lines: { t: number; text: string }[]; partial: string; passMs: number | null };

type Utt = { id: number; start: number; chunks: Float32Array[]; len: number; speech: boolean; silence: number };

export class LivePreview {
  state: LiveState = { lines: [], partial: '', passMs: null };
  onChange: (() => void) | null = null;
  private utt: Utt;
  private nextId = 1;
  private sent = 0;
  private finals: { utt: Utt; audio: Float32Array }[] = [];
  private inflight = false;
  private total = 0; // samples seen
  private noise = 0.004;
  private frame: number[] = [];
  private stopped = false;

  constructor(private client: WhisperClient, private opts: () => { lang: string; translate: boolean }) {
    this.utt = this.fresh();
  }

  private fresh(): Utt {
    return { id: this.nextId++, start: this.total / SR, chunks: [], len: 0, speech: false, silence: 0 };
  }

  private set(p: Partial<LiveState>) {
    this.state = { ...this.state, ...p };
    this.onChange?.();
  }

  push(pcm: Float32Array) {
    if (this.stopped) return;
    const u = this.utt;
    u.chunks.push(pcm);
    u.len += pcm.length;
    this.total += pcm.length;

    for (let i = 0; i < pcm.length; i++) {
      this.frame.push(pcm[i]);
      if (this.frame.length < FRAME) continue;
      let e = 0;
      for (const s of this.frame) e += s * s;
      const rms = Math.sqrt(e / FRAME);
      this.frame.length = 0;
      if (rms > Math.max(0.01, this.noise * 3)) {
        u.speech = true;
        u.silence = 0;
      } else {
        this.noise = this.noise * 0.95 + rms * 0.05;
        u.silence += FRAME / SR;
      }
    }

    if (!u.speech) {
      const keep = 0.3 * SR; // silence so far: keep a short lead-in only
      if (u.len > keep * 2) {
        const all = this.concat(u);
        u.chunks = [all.slice(-keep)];
        u.len = keep;
        u.start = (this.total - keep) / SR;
      }
    } else {
      const s = u.len / SR;
      if (s >= MAX_S || (u.silence >= END_SILENCE_S && s >= 1)) this.commit();
    }
    this.pump();
  }

  /** Recording stopped: finish what was said, then go quiet. */
  stop() {
    if (this.utt.speech) this.commit();
    this.stopped = true;
    this.pump();
  }

  private concat(u: Utt) {
    const out = new Float32Array(u.len);
    let o = 0;
    for (const c of u.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }

  private commit() {
    this.finals.push({ utt: this.utt, audio: this.concat(this.utt) });
    this.utt = this.fresh();
    this.sent = 0;
  }

  private pump() {
    if (this.inflight || this.client.busy || !this.client.state.model) return;
    const { lang, translate } = this.opts();
    const f = this.finals.shift();
    if (f) return this.run(f.audio, f.utt, true, lang, translate);
    const u = this.utt;
    if (!this.stopped && u.speech && u.len >= MIN_SEND_S * SR && u.len - this.sent >= MIN_NEW_S * SR) {
      this.sent = u.len;
      this.run(this.concat(u), u, false, lang, translate);
    }
  }

  private async run(audio: Float32Array, u: Utt, final: boolean, lang: string, translate: boolean) {
    this.inflight = true;
    const t = performance.now();
    try {
      const r = await this.client.transcribe(audio, { lang, translate, live: true });
      const text = cleanText(r.segments.map((s) => s.text).join(' '));
      const passMs = Math.round(performance.now() - t);
      if (final) {
        this.set({ lines: text ? [...this.state.lines, { t: u.start, text }] : this.state.lines, partial: '', passMs });
      } else if (u.id === this.utt.id) {
        this.set({ partial: text, passMs });
      }
    } catch {
      // Engine restarted or busy with a real job: the preview just skips.
    } finally {
      this.inflight = false;
    }
    this.pump();
  }
}
