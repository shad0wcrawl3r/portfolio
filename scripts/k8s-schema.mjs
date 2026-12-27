// Boils Kubernetes' OpenAPI definition (4 MB) down to what /k8s needs: field names and types
// in schema.json, and the official descriptions in docs.json, which loads separately.
// Usage: node scripts/k8s-schema.mjs v1.38.0
import { writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) throw new Error('Pass a Kubernetes version, such as v1.38.0');
const url = `https://raw.githubusercontent.com/kubernetes/kubernetes/${version}/api/openapi-spec/swagger.json`;
const res = await fetch(url);
if (!res.ok) throw new Error(`${res.status} from ${url}`);
const defs = (await res.json()).definitions;

// The published definition leaves out allowed values, so the common ones are listed here.
const PROTOCOLS = ['TCP', 'UDP', 'SCTP'];
const ALLOWED = {
  Container: { imagePullPolicy: ['Always', 'IfNotPresent', 'Never'], terminationMessagePolicy: ['File', 'FallbackToLogsOnError'] },
  ContainerPort: { protocol: PROTOCOLS },
  ServicePort: { protocol: PROTOCOLS },
  NetworkPolicyPort: { protocol: PROTOCOLS },
  ServiceSpec: {
    type: ['ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName'],
    externalTrafficPolicy: ['Cluster', 'Local'],
    internalTrafficPolicy: ['Cluster', 'Local'],
    sessionAffinity: ['ClientIP', 'None'],
  },
  PodSpec: { restartPolicy: ['Always', 'OnFailure', 'Never'], dnsPolicy: ['ClusterFirst', 'ClusterFirstWithHostNet', 'Default', 'None'] },
  HTTPIngressPath: { pathType: ['Prefix', 'Exact', 'ImplementationSpecific'] },
  HTTPGetAction: { scheme: ['HTTP', 'HTTPS'] },
  DeploymentStrategy: { type: ['RollingUpdate', 'Recreate'] },
  StatefulSetUpdateStrategy: { type: ['RollingUpdate', 'OnDelete'] },
  DaemonSetUpdateStrategy: { type: ['RollingUpdate', 'OnDelete'] },
  StatefulSetSpec: { podManagementPolicy: ['OrderedReady', 'Parallel'] },
  CronJobSpec: { concurrencyPolicy: ['Allow', 'Forbid', 'Replace'] },
  Toleration: { operator: ['Exists', 'Equal', 'Lt', 'Gt'], effect: ['NoSchedule', 'PreferNoSchedule', 'NoExecute'] },
  TopologySpreadConstraint: { whenUnsatisfiable: ['DoNotSchedule', 'ScheduleAnyway'] },
  RoleRef: { kind: ['Role', 'ClusterRole'], apiGroup: ['rbac.authorization.k8s.io'] },
  Subject: { kind: ['ServiceAccount', 'User', 'Group'] },
  PersistentVolumeSpec: { persistentVolumeReclaimPolicy: ['Retain', 'Delete', 'Recycle'], volumeMode: ['Filesystem', 'Block'] },
  Taint: { effect: ['NoSchedule', 'PreferNoSchedule', 'NoExecute'] },
  LabelSelectorRequirement: { operator: ['In', 'NotIn', 'Exists', 'DoesNotExist'] },
};

const index = new Map();
const types = [];
const texts = []; // descriptions, each stored once
const docs = []; // for each type: its name, its description, and one per field
const textIds = new Map();
function text(s = '') {
  if (!textIds.has(s)) textIds.set(s, texts.push(s) - 1);
  return textIds.get(s);
}
const PREFIX = '#/definitions/';

// Type codes: s string, i integer, n number, b boolean, q quantity, p integer or string,
// y base64 bytes, * anything, [T list of T, {T map to T, or the index of another type.
function code(p) {
  if (p.$ref) return ref(p.$ref.slice(PREFIX.length));
  if (p.type === 'array') return '[' + code(p.items);
  if (p.type === 'object') return p.additionalProperties ? '{' + code(p.additionalProperties) : '*';
  if (p.format === 'int-or-string') return 'p';
  if (p.format === 'byte') return 'y';
  return { string: 's', integer: 'i', number: 'n', boolean: 'b' }[p.type] ?? '*';
}
function ref(name) {
  if (name.endsWith('.Quantity')) return 'q';
  if (name.endsWith('.IntOrString')) return 'p';
  const d = defs[name];
  if (!d.properties) return d.type === 'string' ? 's' : '*';
  if (index.has(name)) return String(index.get(name));
  const at = types.length;
  index.set(name, at);
  const type = { f: {} };
  types.push(type);
  const doc = { n: name.split('.').pop(), d: text(d.description), f: {} };
  docs.push(doc);
  for (const [key, p] of Object.entries(d.properties)) {
    type.f[key] = code(p);
    doc.f[key] = text(p.description);
  }
  if (d.required) type.r = d.required;
  const short = name.split('.').pop();
  if (ALLOWED[short]) type.e = ALLOWED[short];
  return String(at);
}

const kinds = {};
for (const [name, d] of Object.entries(defs)) {
  const gvk = d['x-kubernetes-group-version-kind'];
  if (gvk?.length !== 1 || !d.properties?.metadata || gvk[0].kind.endsWith('List')) continue;
  const { group, version: v, kind } = gvk[0];
  (kinds[kind] ??= {})[group ? `${group}/${v}` : v] = Number(ref(name));
}
writeFileSync(new URL('../src/k8s/schema.json', import.meta.url), JSON.stringify({ version: version.replace(/^v|\.\d+$/g, ''), kinds, types }));
writeFileSync(new URL('../src/k8s/docs.json', import.meta.url), JSON.stringify({ texts, types: docs }));
console.log(`${Object.keys(kinds).length} kinds, ${types.length} types`);
