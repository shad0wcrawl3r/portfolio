import type { Segment } from './client';

export function clock(s: number) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function cleanText(t: string) {
  return t
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, '') // [BLANK_AUDIO], (music), *laughs*
    .replace(/\s+/g, ' ')
    .trim();
}

export function toTxt(segs: Segment[]) {
  return segs.map((s) => cleanText(s.text)).filter(Boolean).join('\n');
}

function srtTime(t: number) {
  const ms = Math.round(t * 1000);
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
  return `${h}:${m}:${s},${String(ms % 1000).padStart(3, '0')}`;
}

export function toSrt(segs: Segment[]) {
  return segs
    .filter((s) => cleanText(s.text))
    .map((s, i) => `${i + 1}\n${srtTime(s.t0)} --> ${srtTime(s.t1)}\n${cleanText(s.text)}\n`)
    .join('\n');
}

export function download(name: string, data: Blob | string, type = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type: `${type};charset=utf-8` }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function extFor(mime: string) {
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg')) return 'mp3';
  return 'webm';
}

export function defaultName(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Recording ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
