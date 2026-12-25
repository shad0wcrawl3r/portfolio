/** What some bytes turned out to be: readable text, or binary with a guess at the format. */
export type Decoded = { bytes: Uint8Array; text: string | null; kind: string };

const MAGIC: [string, number[]][] = [
  ['gzip', [0x1f, 0x8b]],
  ['PNG image', [0x89, 0x50, 0x4e, 0x47]],
  ['JPEG image', [0xff, 0xd8, 0xff]],
  ['ZIP or Java keystore archive', [0x50, 0x4b, 0x03, 0x04]],
  ['Java keystore', [0xfe, 0xed, 0xfe, 0xed]],
  ['DER, such as a certificate, key or PKCS#12 file', [0x30, 0x82]],
];

export function readBytes(bytes: Uint8Array): Decoded {
  try {
    // ignoreBOM keeps a byte-order mark in the text, so editing can't silently drop it.
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!text.includes('\0')) return { bytes, text, kind: 'text' };
  } catch {
    /* not UTF-8 */
  }
  return { bytes, text: null, kind: MAGIC.find(([, m]) => m.every((b, i) => bytes[i] === b))?.[0] ?? 'binary data' };
}

/** Accepts standard and URL-safe base64, with or without padding and line breaks. */
export function fromBase64(input: string): Uint8Array {
  const s = input.replace(/\s+/g, '');
  const bad = s.search(/[^A-Za-z0-9+/_=-]/);
  if (bad >= 0) throw new Error(`“${String.fromCodePoint(s.codePointAt(bad)!)}” can’t appear in base64.`);
  const body = s.replace(/=+$/, '');
  if (body.includes('=')) throw new Error('There is an “=” in the middle. This may be two values joined together.');
  if (body.length % 4 === 1) throw new Error('The length is wrong. Some characters are missing or were added.');
  if (s.length > body.length && s.length % 4) throw new Error('The “=” padding at the end is wrong.');
  const bin = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function toBase64(data: Uint8Array | string, urlSafe = false): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const s = btoa(bin);
  return urlSafe ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
}

export const size = (n: number) =>
  n === 1 ? '1 byte' : n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
