import { describe, expect, test } from 'bun:test';
import * as nc from 'node:crypto';
import { fromBase64, readBytes, toBase64 } from '../../src/decode/base64';
import { ALGS, isHmac, layout, parseToken, publicFrom, setClaims, sign, verify } from '../../src/decode/jwt';

const PAYLOAD = '{"sub":"é","id":12345678901234567890,"exp":1}';
const pem = (type: 'rsa' | 'ec' | 'ed25519', options = {}) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (nc.generateKeyPairSync as any)(type, { ...options, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }) as { publicKey: string; privateKey: string };
const RSA = pem('rsa', { modulusLength: 2048 });
const EC = { ES256: pem('ec', { namedCurve: 'P-256' }), ES384: pem('ec', { namedCurve: 'P-384' }), ES512: pem('ec', { namedCurve: 'P-521' }) };
const ED = pem('ed25519');

describe('signs what Node’s own crypto accepts', () => {
  for (const alg of ALGS.filter((a) => a !== 'none')) {
    test(alg, async () => {
      const pair = isHmac(alg) ? { publicKey: 's3cret ', privateKey: 's3cret ' } : /^[RP]S/.test(alg) ? RSA : alg === 'EdDSA' ? ED : EC[alg as keyof typeof EC];
      const token = await sign(`{"alg":"${alg}"}`, PAYLOAD, pair.privateKey, false);
      const [h, p, s] = token.split('.');
      const data = Buffer.from(`${h}.${p}`);
      const signature = Buffer.from(s, 'base64url');
      const hash = `sha${alg.slice(2)}`;
      const good = isHmac(alg)
        ? nc.createHmac(hash, pair.privateKey).update(data).digest().equals(signature)
        : alg === 'EdDSA'
          ? nc.verify(null, data, pair.publicKey, signature)
          : nc.verify(hash, data, alg.startsWith('PS') ? { key: pair.publicKey, padding: nc.constants.RSA_PKCS1_PSS_PADDING, saltLength: Number(alg.slice(2)) / 8 } : { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, signature);
      expect(good).toBe(true);

      const parsed = parseToken(`Bearer ${token}`);
      expect(parsed.payload).toContain('12345678901234567890'); // too long for a JavaScript number
      expect(await verify(parsed, pair.publicKey, false)).toBe(true);
      expect(await verify(parseToken(`${h}.${toBase64('{"sub":"evil"}', true)}.${s}`), pair.publicKey, false)).toBe(false);
      if (isHmac(alg)) return;
      expect(await verify(parsed, JSON.stringify(nc.createPublicKey(pair.publicKey).export({ format: 'jwk' })), false)).toBe(true);
      expect(await verify(parsed, await publicFrom(alg, pair.privateKey), false)).toBe(true);
      expect(verify(parsed, pair.privateKey, false)).rejects.toThrow(/public key/);
    });
  }
});

test('the well-known jwt.io token', async () => {
  const t = parseToken('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
  expect(await verify(t, 'your-256-bit-secret', false)).toBe(true);
  expect(await verify(t, toBase64('your-256-bit-secret'), true)).toBe(true);
  expect(await verify(t, 'your-256-bit-secret\n', false)).toBe(false);
});
test('unusable keys and tokens are explained', async () => {
  const old = nc.createPrivateKey(RSA.privateKey).export({ type: 'pkcs1', format: 'pem' }) as string;
  expect(sign('{"alg":"RS256"}', '{}', old, false)).rejects.toThrow(/older format/);
  const t = parseToken(await sign('{"alg":"RS256"}', '{}', RSA.privateKey, false));
  expect(verify(t, EC.ES256.publicKey, false)).rejects.toThrow(/doesn’t work/);
  expect(sign('{"alg":"XX"}', '{}', 'k', false)).rejects.toThrow();
  for (const bad of ['a.b', 'a.b.c.d.e', '!!.e30.x', 'e30.bnVsbA.x']) expect(() => parseToken(bad)).toThrow();
});
test('editing claims keeps numbers JavaScript can’t hold', () => {
  expect(setClaims(PAYLOAD, { exp: 2 })).toBeNull();
  expect(setClaims('{"a":1}', { exp: 2 })).toBe('{\n  "a": 1,\n  "exp": 2\n}');
  const json = { a: [], b: {}, c: [1, { d: 'x,{y' }] };
  expect(layout(JSON.stringify(json))).toBe(JSON.stringify(json, null, 2));
});

describe('base64', () => {
  test('matches Node, both alphabets', () => {
    for (const n of [0, 1, 2, 3, 4, 65536]) {
      const b = crypto.getRandomValues(new Uint8Array(n));
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect(toBase64(b, true)).toBe(Buffer.from(b).toString('base64url'));
      expect(fromBase64(toBase64(b, true))).toEqual(b);
    }
  });
  test('reads wrapped text, Unicode and binary; refuses the rest', () => {
    expect(readBytes(fromBase64('aGVs\nbG8=\n')).text).toBe('hello');
    expect(readBytes(fromBase64(toBase64('naïve ✓ 😀'))).text).toBe('naïve ✓ 😀');
    expect(readBytes(new Uint8Array([0x1f, 0x8b, 8])).kind).toBe('gzip');
    for (const bad of ['a', 'ab!c', 'YQ==YQ==', 'YQ=']) expect(() => fromBase64(bad)).toThrow();
  });
});
