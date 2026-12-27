import type { CSSProperties, ReactNode } from 'react';
import type { Json, Path } from './model';

const isMap = (v: Json): v is Record<string, Json> => !!v && typeof v === 'object' && !Array.isArray(v);
const plain = (v: Json) => v === null || typeof v !== 'object';
const text = (v: Json) => (v === null || v === undefined ? 'not set' : v === '' ? '""' : String(v));

/** One-line versions of list items people read all the time. Null when an item has more to it. */
const LINES: Record<string, (v: Json) => [string, string] | null> = {
  env: (e) => {
    const f = e?.valueFrom;
    if (!f) return [e?.name, text(e?.value ?? '')];
    const ref = f.secretKeyRef ?? f.configMapKeyRef;
    if (ref) return [e.name, `${ref.key} from ${f.secretKeyRef ? 'Secret' : 'ConfigMap'} ${ref.name}${ref.optional ? ', if it exists' : ''}`];
    if (f.fieldRef) return [e.name, `this pod’s ${f.fieldRef.fieldPath}`];
    if (f.resourceFieldRef) return [e.name, `this container’s ${f.resourceFieldRef.resource}`];
    return null;
  },
  envFrom: (e) => {
    const ref = e?.secretRef ?? e?.configMapRef;
    return ref ? [`${e.prefix ?? ''}*`, `every key from ${e.secretRef ? 'Secret' : 'ConfigMap'} ${ref.name}${ref.optional ? ', if it exists' : ''}`] : null;
  },
  volumeMounts: (m) => [text(m?.mountPath), `${m?.name}${m?.subPath ? `, only ${m.subPath}` : ''}${m?.readOnly ? ', read-only' : ''}`],
  volumes: (v) => {
    if (!isMap(v)) return null;
    const [kind, src] = Object.entries(v).find(([k]) => k !== 'name') ?? [];
    if (!kind) return [text(v.name), 'an empty folder'];
    if (kind === 'emptyDir') return [v.name, `an empty folder${src?.medium === 'Memory' ? ' in memory' : ''}${src?.sizeLimit ? `, up to ${src.sizeLimit}` : ''}`];
    if (kind === 'configMap' && !src?.items) return [v.name, `ConfigMap ${src?.name}`];
    if (kind === 'secret' && !src?.items) return [v.name, `Secret ${src?.secretName}`];
    if (kind === 'persistentVolumeClaim') return [v.name, `volume claim ${src?.claimName}`];
    if (kind === 'hostPath') return [v.name, `${src?.path} on the node`];
    return null;
  },
};
const portLine = (p: Json): [string, string] | null => {
  if (!isMap(p) || p.hostIP) return null;
  const n = p.containerPort ?? p.port;
  if (n === undefined) return null;
  const more = [p.targetPort !== undefined && `to ${p.targetPort}`, p.nodePort && `node port ${p.nodePort}`, p.hostPort && `host port ${p.hostPort}`, p.protocol && p.protocol !== 'TCP' && p.protocol].filter(Boolean);
  return [p.name ? `${n} (${p.name})` : String(n), more.join(', ') || 'TCP'];
};

/** Short name-and-value maps that read better on one line. */
const INLINE = /^(labels|matchLabels|selector|nodeSelector|limits|requests|capacity|hard)$/;
const inline = (name: string, v: Json) => INLINE.test(name) && isMap(v) && Object.keys(v).length > 0 && Object.keys(v).length <= 6 && Object.values(v).every((x) => plain(x) && text(x).length < 60);

export type Go = (path: Path) => void;
/** `inset` is how far in, in pixels, this level sits. Names give up that much width, so values share one column. */
type Props = { value: Json; path: Path; go: Go; here: string; inset?: number };
const NEST = 13;
const ITEM = 12;
const shift = (inset: number) => ({ '--in': `${inset}px` }) as CSSProperties;

/** A resource's fields laid out for reading. Every name leads to its line and explanation. */
export function Readable(p: Props): ReactNode {
  return isMap(p.value) ? <dl className="k8-fields">{Object.entries(p.value).map(([k, v]) => <Field key={k} name={k} value={v} path={[...p.path, k]} go={p.go} here={p.here} inset={p.inset} />)}</dl> : null;
}

function Name({ label, path, go, here }: { label: string; path: Path; go: Go; here: string }) {
  const at = path.join('/');
  return <button type="button" className={`k8-name${here === at ? ' here' : ''}`} onClick={() => go(path)}>{label}</button>;
}

function Field(p: Props & { name: string; before?: ReactNode }): ReactNode {
  const { name, value, path, go, here, before, inset = 0 } = p;
  const label = <>{before}<Name label={name} path={path} go={go} here={here} /></>;
  if (inline(name, value)) {
    const sign = /^(limits|requests|capacity|hard)$/.test(name) ? ' ' : '=';
    return <div className="k8-row" style={shift(inset)}><dt>{label}</dt><dd>{Object.entries(value).map(([k, v]) => `${k}${sign}${text(v as Json)}`).join(', ')}</dd></div>;
  }
  // A map with one field in it is just a step on the way there, so show both names together.
  if (isMap(value) && Object.keys(value).length === 1) {
    const [k, v] = Object.entries(value)[0];
    return <Field name={k} value={v} path={[...path, k]} go={go} here={here} inset={inset} before={<>{label}<span className="k8-step">›</span></>} />;
  }
  if (plain(value)) {
    const long = typeof value === 'string' && value.includes('\n');
    return <div className={long ? 'k8-nest' : 'k8-row'} style={shift(inset)}><dt>{label}</dt><dd>{long ? <pre>{value}</pre> : text(value)}</dd></div>;
  }
  if (Array.isArray(value)) {
    if (!value.length) return <div className="k8-row" style={shift(inset)}><dt>{label}</dt><dd>empty</dd></div>;
    if (value.every(plain)) {
      const words = value.map(text);
      return <div className="k8-row" style={shift(inset)}><dt>{label}</dt><dd>{words.some((w) => w.includes('\n')) ? <pre>{words.join('\n')}</pre> : words.join(name === 'command' || name === 'args' ? ' ' : ', ')}</dd></div>;
    }
    const line = name === 'ports' ? portLine : LINES[name];
    return (
      <div className="k8-nest">
        <dt>{label}</dt>
        <dd>
          {value.map((item: Json, i) => {
            const at = [...path, i];
            const short = line?.(item);
            if (short) return <div key={i} className="k8-row" style={shift(inset + NEST)}><Name label={short[0]} path={at} go={go} here={here} /><span>{short[1]}</span></div>;
            if (!isMap(item)) return <div key={i} className="k8-row" style={shift(inset + NEST)}><span>{Array.isArray(item) ? JSON.stringify(item) : text(item)}</span></div>;
            const { name: title, ...rest } = item;
            return (
              <div key={i} className="k8-item">
                <Name label={title === undefined ? `${i + 1}` : text(title)} path={at} go={go} here={here} />
                <Readable value={rest} path={at} go={go} here={here} inset={inset + NEST + ITEM} />
              </div>
            );
          })}
        </dd>
      </div>
    );
  }
  const entries = Object.entries(value);
  if (!entries.length) return <div className="k8-row" style={shift(inset)}><dt>{label}</dt><dd>empty</dd></div>;
  return <div className="k8-nest"><dt>{label}</dt><dd><Readable value={value} path={path} go={go} here={here} inset={inset + NEST} /></dd></div>;
}
