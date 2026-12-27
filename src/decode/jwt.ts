import { fromBase64, readBytes, toBase64 } from './base64';

export const ALGS = ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA', 'none'] as const;
export const isHmac = (alg: string) => /^HS(256|384|512)$/.test(alg);

export type Token = { header: string; payload: string; alg: string; claims: Record<string, unknown>; signature: Uint8Array; signed: string };

/** Lay out JSON again without parsing its values, so long numeric ids keep every digit. */
export function layout(json: string, pretty = true): string {
  JSON.parse(json);
  const tokens = json.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  if (!pretty) return tokens.join('');
  let depth = 0;
  let out = '';
  tokens.forEach((t, i) => {
    const line = () => '\n' + '  '.repeat(depth);
    if (t === '{' || t === '[') {
      out += t;
      depth++;
      if (!/^[}\]]$/.test(tokens[i + 1])) out += line();
    } else if (t === '}' || t === ']') {
      depth--;
      out += (/^[{[]$/.test(tokens[i - 1]) ? '' : line()) + t;
    } else if (t === ',') out += t + line();
    else out += t === ':' ? ': ' : t;
  });
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function parseToken(input: string): Token {
  const token = input.replace(/^\s*(authorization:\s*)?(bearer\s+)?/i, '').replace(/\s+/g, '');
  const parts = token.split('.');
  if (parts.length === 5) throw new Error('This token is encrypted (JWE), so it can’t be read without its key.');
  if (parts.length !== 3) throw new Error(`A JWT has three parts separated by dots. This has ${parts.length}.`);
  const read = (part: string, name: string) => {
    let text: string | null;
    try {
      text = readBytes(fromBase64(part)).text;
    } catch (e) {
      throw new Error(`The ${name} isn’t valid base64. ${(e as Error).message}`);
    }
    try {
      const value: unknown = JSON.parse(text ?? '');
      if (isObject(value)) return { value, text: layout(text!) };
    } catch {
      /* reported below */
    }
    throw new Error(`The ${name} isn’t a JSON object.`);
  };
  const header = read(parts[0], 'header');
  const payload = read(parts[1], 'payload');
  let signature: Uint8Array;
  try {
    signature = fromBase64(parts[2]);
  } catch (e) {
    throw new Error(`The signature isn’t valid base64. ${(e as Error).message}`);
  }
  return { header: header.text, payload: payload.text, alg: String(header.value.alg ?? ''), claims: payload.value, signature, signed: `${parts[0]}.${parts[1]}` };
}

// ── keys and signatures ──────────────────────────────────

type Params = { import: AlgorithmIdentifier | RsaHashedImportParams | EcKeyImportParams | HmacImportParams; use: AlgorithmIdentifier | RsaPssParams | EcdsaParams };
function params(alg: string): Params {
  const hash = `SHA-${alg.slice(2)}`;
  if (isHmac(alg)) return { import: { name: 'HMAC', hash }, use: 'HMAC' };
  if (/^RS(256|384|512)$/.test(alg)) return { import: { name: 'RSASSA-PKCS1-v1_5', hash }, use: 'RSASSA-PKCS1-v1_5' };
  if (/^PS(256|384|512)$/.test(alg)) return { import: { name: 'RSA-PSS', hash }, use: { name: 'RSA-PSS', saltLength: Number(alg.slice(2)) / 8 } };
  const curve = ({ ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' } as Record<string, string>)[alg];
  if (curve) return { import: { name: 'ECDSA', namedCurve: curve }, use: { name: 'ECDSA', hash } };
  if (alg === 'EdDSA' || alg === 'Ed25519') return { import: { name: 'Ed25519' }, use: 'Ed25519' };
  throw new Error(alg ? `${alg} isn’t supported here.` : 'The header has no “alg”.');
}

async function importKey(alg: string, key: string, secretIsBase64: boolean, use: 'sign' | 'verify', extractable = false) {
  const p = params(alg);
  const text = key.trim();
  if (isHmac(alg)) {
    // Not trimmed: a space or line break at the end is part of the secret.
    const bytes = secretIsBase64 ? fromBase64(key) : new TextEncoder().encode(key);
    return crypto.subtle.importKey('raw', bytes as BufferSource, p.import, false, [use]);
  }
  if (text.startsWith('{')) {
    let jwk: JsonWebKey & { keys?: unknown };
    try {
      jwk = JSON.parse(text);
    } catch {
      throw new Error('That key isn’t valid JSON.');
    }
    if (jwk.keys) throw new Error('That is a set of keys (JWKS). Paste the one key that matches the header’s “kid”.');
    if (use === 'verify') delete jwk.d; // a private JWK also holds the public key
    delete jwk.key_ops;
    delete jwk.use;
    delete jwk.alg;
    return attempt(alg, () => crypto.subtle.importKey('jwk', jwk, p.import, extractable, [use]));
  }
  const pem = /-----BEGIN ([A-Z0-9 ]+)-----([^-]*)-----END \1-----/.exec(text);
  if (!pem) throw new Error(`${alg} needs a ${use === 'sign' ? 'private' : 'public'} key, as PEM or JWK.`);
  const convert: Record<string, string> = {
    CERTIFICATE: 'That is a certificate. Get its public key with: openssl x509 -pubkey -noout -in cert.pem',
    'RSA PRIVATE KEY': 'That key is in an older format. Convert it with: openssl pkcs8 -topk8 -nocrypt -in key.pem',
    'EC PRIVATE KEY': 'That key is in an older format. Convert it with: openssl pkcs8 -topk8 -nocrypt -in key.pem',
    'RSA PUBLIC KEY': 'That key is in an older format. Convert it with: openssl rsa -RSAPublicKey_in -pubout -in key.pem',
    'ENCRYPTED PRIVATE KEY': 'That key has a passphrase. Remove it with: openssl pkcs8 -in key.pem',
  };
  if (convert[pem[1]]) throw new Error(convert[pem[1]]);
  const wanted = use === 'sign' ? 'PRIVATE KEY' : 'PUBLIC KEY';
  if (pem[1] !== wanted) throw new Error(use === 'sign' ? 'Signing needs the private key.' : 'Checking a signature needs the public key, not the private one.');
  return attempt(alg, () => crypto.subtle.importKey(use === 'sign' ? 'pkcs8' : 'spki', fromBase64(pem[2]) as BufferSource, p.import, extractable, [use]));
}

async function attempt(alg: string, load: () => Promise<CryptoKey>) {
  try {
    return await load();
  } catch {
    throw new Error(`That key doesn’t work with ${alg}. Check that it’s complete and the right type.`);
  }
}

/** The public half of a private key, as a JWK. */
export async function publicFrom(alg: string, key: string): Promise<string> {
  const jwk = await crypto.subtle.exportKey('jwk', await importKey(alg, key, false, 'sign', true));
  for (const secret of ['d', 'p', 'q', 'dp', 'dq', 'qi'] as const) delete jwk[secret];
  return JSON.stringify(jwk);
}

export async function verify(t: Token, key: string, secretIsBase64: boolean): Promise<boolean> {
  const k = await importKey(t.alg, key, secretIsBase64, 'verify');
  return crypto.subtle.verify(params(t.alg).use, k, t.signature as BufferSource, new TextEncoder().encode(t.signed));
}

export async function sign(header: string, payload: string, key: string, secretIsBase64: boolean): Promise<string> {
  const compact = (json: string, name: string) => {
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      throw new Error(`The ${name} isn’t valid JSON.`);
    }
    if (!isObject(value)) throw new Error(`The ${name} has to be a JSON object.`);
    return { value, part: toBase64(layout(json, false), true) };
  };
  const h = compact(header, 'header');
  const signed = `${h.part}.${compact(payload, 'payload').part}`;
  const alg = String(h.value.alg ?? '');
  if (alg === 'none') return `${signed}.`;
  params(alg);
  if (!key) throw new Error(isHmac(alg) ? 'Enter a secret to sign the token.' : 'Paste a private key to sign the token.');
  const k = await importKey(alg, key, secretIsBase64, 'sign');
  const mac = await crypto.subtle.sign(params(alg).use, k, new TextEncoder().encode(signed));
  return `${signed}.${toBase64(new Uint8Array(mac), true)}`;
}

// ── times ────────────────────────────────────────────────

const TIMES: [string, string][] = [['iat', 'Issued'], ['nbf', 'Valid from'], ['exp', 'Expires'], ['auth_time', 'Signed in']];
export type Moment = { claim: string; label: string; date: Date; bad: boolean };

export function moments(claims: Record<string, unknown>, now: number): Moment[] {
  return TIMES.flatMap(([claim, label]) => {
    const v = claims[claim];
    if (typeof v !== 'number' || Number.isNaN(new Date(v * 1000).getTime())) return [];
    const past = v * 1000 <= now;
    return [{ claim, label: claim === 'exp' && past ? 'Expired' : label, date: new Date(v * 1000), bad: claim === 'exp' ? past : claim === 'nbf' && !past }];
  });
}

export function ago(date: Date, now: number) {
  const s = (date.getTime() - now) / 1000;
  const [n, unit] = ([[31557600, 'year'], [2629800, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'minute']] as const).find(([k]) => Math.abs(s) >= k * 0.99) ?? [1, 'second'];
  return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(Math.round(s / n), unit);
}

/** Set numeric claims in the payload, or null if that would change anything else in it. */
export function setClaims(payload: string, claims: Record<string, number>): string | null {
  try {
    const value: unknown = JSON.parse(payload);
    if (!isObject(value) || JSON.stringify(value) !== layout(payload, false)) return null;
    return JSON.stringify({ ...value, ...claims }, null, 2);
  } catch {
    return null;
  }
}

/** Header and payload joined, with the signature still missing. */
export const unsigned = (header: string, payload: string) => `${toBase64(layout(header, false), true)}.${toBase64(layout(payload, false), true)}.`;
