// The diagram travels in the URL fragment, which browsers never send to a server.
const KEY = '#d=';
const MAX_BYTES = 200_000; // stop a tiny link from unpacking into something huge

export async function toHash(code: string) {
  const stream = new Blob([code]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return KEY + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const hasShared = (hash: string) => hash.startsWith(KEY);

/** Throws when the link is damaged or too large. */
export async function fromHash(hash: string) {
  const bin = atob(hash.slice(KEY.length).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder();
  let out = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BYTES) {
      void reader.cancel();
      throw new Error('Shared diagram is too large');
    }
    out += decoder.decode(value, { stream: true });
  }
}
