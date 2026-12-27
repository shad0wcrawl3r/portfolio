// Checks how resources refer to each other: the mistakes Kubernetes accepts without a word.
import { isMap, isScalar, type Pair } from 'yaml';
import {
  addKeys, apply, column, end, keyOf, nodeAt, pairIn, quoted, readModel, removePair, spot, start, write,
  type Edit, type Finding, type Fix, type Json, type Model, type Path, type Resource,
} from './model';
import { checkSchema, closest, isBuiltIn } from './schema';

export type Workload = { r: Resource; pod: Json; path: Path; labels: Record<string, string>; containers: { c: Json; path: Path }[] };
/** Something that isn't in the paste, so it has to be in the cluster. `keys` are the ones in use. */
export type Need = { kind: string; name: string; ns: string; by: string[]; keys: string[] };
export type Link = { from: Resource; to: Resource | null; kind: string; name: string; label?: string };
export type { Json, Resource };
export type Report = { model: Model; findings: Finding[]; workloads: Workload[]; needs: Need[]; links: Link[]; unchecked: Resource[] };

const POD_PATHS: Record<string, Path> = {
  Pod: [], CronJob: ['spec', 'jobTemplate', 'spec', 'template'],
  ...Object.fromEntries(['Deployment', 'StatefulSet', 'DaemonSet', 'ReplicaSet', 'ReplicationController', 'Job'].map((k) => [k, ['spec', 'template']])),
};
const AMOUNTS = ['cpu', 'memory', 'ephemeral-storage'];
const CLUSTER_WIDE = /^(Cluster|Namespace$|PersistentVolume$|StorageClass$|PriorityClass$|Node$|IngressClass$|CustomResource)/;

const get = (o: Json, path: Path): Json => path.reduce((v: Json, k) => v?.[k], o);
const list = (v: Json): Json[] => (Array.isArray(v) ? v : []);
const map = (v: Json): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const strings = (v: Json) => Object.fromEntries(Object.entries(map(v)).map(([k, x]) => [k, String(x)]));
const matches = (want: Record<string, string>, have: Record<string, string>) => Object.entries(want).every(([k, v]) => have[k] === v);
const show = (labels: Record<string, string>) => Object.entries(labels).map(([k, v]) => `${k}=${v}`).join(', ');
/** A missing namespace is whatever kubectl is pointed at, so it can match any. */
const sameNs = (a: Resource, b: Resource) => !a.ns || !b.ns || a.ns === b.ns || CLUSTER_WIDE.test(b.kind);
const title = (r: Resource) => `${r.kind} ${r.name || '(no name)'}`;

export function check(source: string): Report {
  const model = readModel(source);
  const { resources: all } = model;
  const findings = [...model.findings];
  const needs = new Map<string, Need>();
  const links: Link[] = [];
  const unchecked: Resource[] = [];

  const add = (r: Resource, path: Path, message: string, o: { fix?: Fix; breaks?: boolean; at?: [number, number] } = {}) => {
    const [from, to] = o.at ?? spot(r.node, path);
    findings.push({ breaks: o.breaks ?? true, message, from, to, line: model.lineOf(from), fix: o.fix });
  };
  const find = (r: Resource, kind: string, name: string) => all.find((x) => x.kind === kind && x.name === name && sameNs(r, x));
  /** Look up something this resource depends on. What isn't in the paste goes on the "needs" list. */
  const refer = (r: Resource, kind: string, name: Json, label?: string, ns = r.ns, key?: string) => {
    if (typeof name !== 'string' && typeof name !== 'number') return undefined;
    const to = find(r, kind, String(name));
    if (!links.some((l) => l.from === r && l.kind === kind && l.name === String(name))) links.push({ from: r, to: to ?? null, kind, name: String(name), label });
    if (!to) {
      const id = `${kind}/${ns}/${name}`;
      const n = needs.get(id) ?? { kind, name: String(name), ns, by: [], keys: [] };
      if (key && !n.keys.includes(key)) n.keys.push(key);
      if (!n.by.includes(title(r))) n.by.push(title(r));
      needs.set(id, n);
    }
    return to;
  };
  const setTo = (r: Resource, path: Path, value: string | number | null | undefined, sure = false): Fix | undefined => {
    const node = nodeAt(r.node, path);
    if (!isScalar(node) || value === undefined || value === null) return undefined;
    return { label: `Change to ${value}`, sure, edits: [{ from: start(node), to: end(node), text: typeof value === 'number' ? String(value) : node.type === 'PLAIN' ? write(value, true).replace(/^"([A-Za-z][\w.-]*)"$/, '$1') : quoted(value) }] };
  };

  for (const r of all) {
    const known = checkSchema(source, r, (path, message, o) => add(r, path, message, o));
    if (!known && r.kind && !isBuiltIn(r)) unchecked.push(r);
    if (isBuiltIn(r) && !r.name && !(r.node.items as Pair[]).some((p) => keyOf(p) !== 'metadata' && closest(keyOf(p), ['metadata']))) add(r, ['metadata'], `This ${r.kind} has no name.`);
    if (isBuiltIn(r) && r.obj.metadata?.name) checkName(r);
    const twin = all.find((x) => x !== r && x.kind === r.kind && x.name === r.name && x.name && x.ns === r.ns && x.apiVersion.split('/')[0] === r.apiVersion.split('/')[0]);
    if (twin && all.indexOf(twin) < all.indexOf(r)) add(r, ['metadata', 'name'], `${title(r)} is also defined on line ${twin.line}. This one would overwrite it.`);
  }

  function checkName(r: Resource) {
    const dns = !/^(Role|RoleBinding|ClusterRole|ClusterRoleBinding)$/.test(r.kind);
    if (!dns || /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/.test(r.name)) return;
    if (typeof r.obj.metadata.name !== 'string') return; // the field check covers it
    const to = r.name.toLowerCase().replace(/[^a-z0-9.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
    add(r, ['metadata', 'name'], 'Names can only have lowercase letters, digits, “-” and “.”, and have to start and end with a letter or digit.', { fix: to ? setTo(r, ['metadata', 'name'], to) : undefined });
  }

  // ── pods ───────────────────────────────────────────────
  const workloads: Workload[] = all.flatMap((r) => {
    const base = POD_PATHS[r.kind];
    if (!base || !isBuiltIn(r)) return [];
    const template = get(r.obj, base);
    const pod = map(template?.spec);
    const path = [...base, 'spec'];
    const containers = ['initContainers', 'containers'].flatMap((k) => list(pod[k]).map((c, i) => ({ c: map(c), path: [...path, k, i] })));
    return [{ r, pod, path, labels: strings(template?.metadata?.labels), containers }];
  });

  for (const w of workloads) {
    const { r, pod, path } = w;
    const base = POD_PATHS[r.kind];

    const want = strings(r.kind === 'ReplicationController' ? r.obj.spec?.selector : r.obj.spec?.selector?.matchLabels);
    if (/^(Deployment|StatefulSet|DaemonSet|ReplicaSet)$/.test(r.kind) && r.obj.spec?.selector && !Object.keys(want).length && !list(r.obj.spec.selector.matchExpressions).length) {
      add(r, ['spec', 'selector'], `The selector is empty, so this ${r.kind} wouldn’t know which pods are its own.`);
    }
    if (r.kind !== 'Pod' && !/Job/.test(r.kind) && Object.keys(want).length && !matches(want, w.labels)) {
      const off = Object.entries(want).filter(([k, v]) => w.labels[k] !== v);
      add(r, ['spec', 'selector', ...(r.kind === 'ReplicationController' ? [] : ['matchLabels'])], `The selector asks for ${show(want)}, but the pod template has ${show(w.labels) || 'no labels'}. Kubernetes rejects this.`, { fix: labelPods(r, [...base, 'metadata'], base, off) });
    }

    const policy = pod.restartPolicy;
    if (/Job/.test(r.kind) && pod.containers && !['OnFailure', 'Never'].includes(policy)) {
      const node = nodeAt(r.node, path);
      const edit = policy === undefined ? addKeys(source, node, ['restartPolicy: Never']) : null;
      if (policy === undefined || policy === null || policy === 'Always') add(r, [...path, 'restartPolicy'], `A ${r.kind} needs “restartPolicy: OnFailure” or “Never”.`, { fix: edit ? { label: 'Add restartPolicy: Never', edits: [edit] } : setTo(r, [...path, 'restartPolicy'], 'Never') });
    } else if (/^(Deployment|StatefulSet|DaemonSet|ReplicaSet)$/.test(r.kind) && ['OnFailure', 'Never'].includes(policy)) {
      add(r, [...path, 'restartPolicy'], `Pods in a ${r.kind} always restart, so “${policy}” isn’t allowed here.`, { fix: setTo(r, [...path, 'restartPolicy'], 'Always') });
    }

    const volumes: string[] = list(pod.volumes).map((v) => String(v?.name));
    const claims: string[] = list(r.obj.spec?.volumeClaimTemplates).map((v) => String(v?.metadata?.name));
    const mounted = new Set<string>();
    const seen = new Set<string>();
    const portNames = new Set<string>();

    for (const { c, path: at } of w.containers) {
      if (c.name && seen.has(c.name)) add(r, [...at, 'name'], `Two containers are called ${c.name}. Names have to be different.`);
      seen.add(c.name);

      for (const [key, names] of [['volumeMounts', volumes], ['volumeDevices', volumes]] as const) {
        list(c[key]).forEach((m, i) => {
          const name = String(m?.name ?? '');
          mounted.add(name);
          const options = [...names, ...claims];
          if (!name || options.includes(name)) return;
          const free = options.filter((o) => !list(c[key]).some((x) => x?.name === o));
          const to = closest(name, options) ?? (free.length === 1 ? free[0] : null);
          add(r, [...at, key, i, 'name'], `No volume here is called ${name}.${options.length ? ` There’s ${options.join(', ')}.` : ' Add one under “volumes”.'}`, { fix: to ? setTo(r, [...at, key, i, 'name'], to) : undefined });
        });
      }

      const ports = list(c.ports);
      ports.forEach((p, i) => {
        const name = p?.name;
        if (typeof name !== 'string') return;
        if (name.length > 15) add(r, [...at, 'ports', i, 'name'], `Port names can have 15 characters at most. This has ${name.length}.`);
        else if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(name)) add(r, [...at, 'ports', i, 'name'], 'Port names can only have lowercase letters, digits and “-”.', { fix: /^[a-zA-Z0-9]([-a-zA-Z0-9]*[a-zA-Z0-9])?$/.test(name) ? setTo(r, [...at, 'ports', i, 'name'], name.toLowerCase()) : undefined });
        if (ports.findIndex((q) => q?.name === name) < i) add(r, [...at, 'ports', i, 'name'], `This container already has a port called ${name}.`);
        else if (portNames.has(name)) add(r, [...at, 'ports', i, 'name'], `Another container in this pod also has a port called ${name}, so a Service using that name could reach either.`, { breaks: false });
        portNames.add(name);
      });

      for (const probe of ['livenessProbe', 'readinessProbe', 'startupProbe']) {
        for (const how of ['httpGet', 'tcpSocket']) {
          const port = c[probe]?.[how]?.port;
          if (port === undefined || port === null) continue;
          const spotAt = [...at, probe, how, 'port'];
          if (typeof port === 'string' && !/^\d+$/.test(port)) {
            if (!ports.some((p) => p?.name === port)) add(r, spotAt, `The probe uses a port called ${port}, but this container has no port with that name.`, { fix: ports.length === 1 ? setTo(r, spotAt, ports[0]?.name ?? ports[0]?.containerPort) : undefined });
          } else if (ports.length === 1 && ports[0]?.containerPort !== Number(port)) {
            add(r, spotAt, `The probe checks port ${port}, but this container lists ${ports[0]?.containerPort}. If the app doesn’t listen on ${port}, the probe fails.`, { breaks: false, fix: setTo(r, spotAt, ports[0]?.containerPort) });
          }
        }
      }

      const env = list(c.env);
      env.forEach((e, i) => {
        if (e?.name && env.findIndex((x) => x?.name === e.name) < i) add(r, [...at, 'env', i, 'name'], `${e.name} is set twice. Only this last one counts.`, { breaks: false });
        if (e?.value !== undefined && e?.value !== '' && e?.valueFrom) add(r, [...at, 'env', i], `${e.name} has both “value” and “valueFrom”. Keep one.`);
        for (const [kind, key] of [['Secret', 'secretKeyRef'], ['ConfigMap', 'configMapKeyRef']] as const) {
          const ref = e?.valueFrom?.[key];
          if (ref && !ref.name) add(r, [...at, 'env', i, 'valueFrom', key], `This needs the “name” of the ${kind}.`);
          else if (ref && !ref.optional) needKey(r, kind, ref.name, ref.key, [...at, 'env', i, 'valueFrom', key, 'key']);
        }
      });
      for (const e of list(c.envFrom)) {
        if (e?.secretRef && !e.secretRef.optional) refer(r, 'Secret', e.secretRef.name);
        if (e?.configMapRef && !e.configMapRef.optional) refer(r, 'ConfigMap', e.configMapRef.name);
      }

      for (const side of ['requests', 'limits']) {
        for (const k of Object.keys(map(c.resources?.[side]))) {
          if (k.includes('/') || k.startsWith('hugepages-') || AMOUNTS.includes(k)) continue;
          const to = closest(k, AMOUNTS);
          const key = pairIn(nodeAt(r.node, [...at, 'resources', side]), k)?.key;
          add(r, [...at, 'resources', side, k], `“${k}” isn’t a resource Kubernetes knows. Use ${AMOUNTS.join(', ')}.`, { fix: to ? { label: `Change to ${to}`, sure: true, edits: [{ from: start(key), to: end(key), text: to }] } : undefined });
        }
      }
      for (const [k, request] of Object.entries(map(c.resources?.requests))) {
        const limit = c.resources?.limits?.[k];
        const a = amount(request);
        if (/^-/.test(String(request ?? ''))) add(r, [...at, 'resources', 'requests', k], `${k} can’t be negative.`);
        const b = amount(limit);
        if (a !== null && b !== null && a > b) add(r, [...at, 'resources', 'requests', k], `This asks for ${request} ${k}, which is more than its limit of ${limit}.`);
      }
    }

    list(pod.volumes).forEach((v, i) => {
      const at = [...path, 'volumes', i];
      const sources = [v, ...list(v?.projected?.sources)];
      for (const s of sources) {
        if (s?.secret && !s.secret.optional) keyItems(r, 'Secret', s.secret.secretName ?? s.secret.name, s.secret.items, [...at, 'secret', 'items']);
        if (s?.configMap && !s.configMap.optional) keyItems(r, 'ConfigMap', s.configMap.name, s.configMap.items, [...at, 'configMap', 'items']);
      }
      if (v?.persistentVolumeClaim) refer(r, 'PersistentVolumeClaim', v.persistentVolumeClaim.claimName);
      if (v?.name && !mounted.has(v.name) && volumes.indexOf(v.name) === i) add(r, [...at, 'name'], `No container mounts the volume ${v.name}.`, { breaks: false });
      if (volumes.indexOf(String(v?.name)) < i) add(r, [...at, 'name'], `Two volumes are called ${v?.name}.`);
    });
    for (const s of list(pod.imagePullSecrets)) refer(r, 'Secret', s?.name);
    const account = pod.serviceAccountName;
    if (account && account !== 'default') refer(r, 'ServiceAccount', account);
    if (r.kind === 'StatefulSet' && r.obj.spec?.serviceName) {
      const s = refer(r, 'Service', r.obj.spec.serviceName);
      if (s && s.obj.spec?.clusterIP !== 'None') add(s, ['spec'], `StatefulSet ${r.name} uses this Service for its pods’ DNS names, which needs “clusterIP: None”.`, { breaks: false });
    }
  }

  /** Give the pod template the labels its selector asks for. */
  function labelPods(r: Resource, metaPath: Path, base: Path, off: [string, string][]): Fix | undefined {
    const labels = nodeAt(r.node, [...metaPath, 'labels']);
    const lines = off.map(([k, v]) => `${k}: ${write(v)}`);
    let edits: (Edit | null)[];
    if (isMap(labels)) {
      const fresh = off.filter(([k]) => !pairIn(labels, k));
      edits = off.filter(([k]) => pairIn(labels, k)).map(([k, v]) => {
        const node = pairIn(labels, k)!.value;
        return isScalar(node) ? { from: start(node), to: end(node), text: labels.flow ? quoted(v) : write(v) } : null;
      });
      if (fresh.length) edits.push(addKeys(source, labels, fresh.map(([k, v]) => `${k}: ${write(v)}`)));
    } else if (isMap(nodeAt(r.node, metaPath))) edits = [addKeys(source, nodeAt(r.node, metaPath), ['labels:', ...lines.map((l) => '  ' + l)])];
    else if (pairIn(nodeAt(r.node, base), 'metadata')) return undefined;
    else edits = [addKeys(source, nodeAt(r.node, base), ['metadata:', '  labels:', ...lines.map((l) => '    ' + l)])];
    return edits.every((e) => e) ? { label: 'Fix the pod labels', edits: edits as Edit[] } : undefined;
  }

  function keysOf(r: Resource) {
    return [...Object.keys(map(r.obj.data)), ...Object.keys(map(r.obj.stringData)), ...Object.keys(map(r.obj.binaryData))];
  }
  function needKey(r: Resource, kind: string, name: Json, key: Json, path: Path) {
    const to = refer(r, kind, name, undefined, r.ns, key ? String(key) : undefined);
    if (!to || !key) return;
    const keys = keysOf(to);
    if (keys.includes(String(key))) return;
    const near = closest(String(key), keys) ?? keys.find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === String(key).toLowerCase().replace(/[^a-z0-9]/g, '')) ?? null;
    add(r, path, `${kind} ${name} has no key called ${key}.${keys.length ? ` It has ${keys.slice(0, 6).join(', ')}${keys.length > 6 ? '…' : ''}.` : ''}`, { fix: near ? setTo(r, path, near) : undefined });
  }
  function keyItems(r: Resource, kind: string, name: Json, items: Json, path: Path) {
    refer(r, kind, name);
    list(items).forEach((it, i) => needKey(r, kind, name, it?.key, [...path, i, 'key']));
  }

  // ── what sends traffic, scales or selects ──────────────
  const podsFor = (r: Resource, selector: Record<string, string>) => workloads.filter((w) => sameNs(r, w.r) && matches(selector, w.labels));
  const pasted = workloads.filter((w) => !/Job/.test(w.r.kind));

  /** Explain why a selector finds no pods, and offer the labels it probably meant. */
  function noPods(r: Resource, path: Path, selector: Record<string, string>, breaks: boolean) {
    const near = pasted.filter((w) => sameNs(r, w.r));
    const elsewhere = pasted.find((w) => !sameNs(r, w.r) && matches(selector, w.labels));
    if (elsewhere) return add(r, path, `This selects pods in namespace ${r.ns}, but ${title(elsewhere.r)} is in ${elsewhere.r.ns}.`, { breaks });
    if (!near.length) return;
    // Most likely the workload with the same name, or the only one there is.
    const guess = near.find((w) => w.r.name === r.name) ?? near.find((w) => Object.keys(selector).some((k) => selector[k] === w.labels[k])) ?? near.find((w) => Object.entries(selector).some(([k, v]) => w.labels[k] && closest(v, [w.labels[k]]))) ?? (near.length === 1 ? near[0] : null);
    if (!guess) return add(r, path, `No pods in this paste have ${show(selector)}.`, { breaks: false });
    const own = strings(guess.r.obj.spec?.selector?.matchLabels);
    const labels = Object.keys(own).length && matches(own, guess.labels) ? own : guess.labels;
    const node = nodeAt(r.node, path);
    let fix: Fix | undefined;
    if (isMap(node) && node.items.length && Object.keys(labels).length) {
      const from = node.flow ? start(node) : start((node.items[0] as Pair).key);
      const pad = '\n' + ' '.repeat(column(source, from));
      const text = node.flow ? `{${Object.entries(labels).map(([k, v]) => `${quoted(k)}: ${quoted(v)}`).join(', ')}}` : Object.entries(labels).map(([k, v]) => `${k}: ${write(v)}`).join(pad);
      fix = { label: `Use ${guess.r.name}’s labels`, edits: [{ from, to: end(node), text }] };
    }
    add(r, path, `This selects ${show(selector)}, but no pods have that. ${title(guess.r)} has ${show(guess.labels) || 'no labels'}.`, { breaks, fix });
  }

  for (const r of all) {
    const spec = map(r.obj.spec);
    if (r.kind === 'Service' && r.apiVersion === 'v1' && spec.type !== 'ExternalName') {
      const selector = strings(spec.selector);
      if (!Object.keys(selector).length) continue;
      unnamedPorts(r, list(spec.ports));
      const targets = podsFor(r, selector);
      if (!targets.length) {
        noPods(r, ['spec', 'selector'], selector, true);
        continue;
      }
      for (const w of targets) links.push({ from: r, to: w.r, kind: w.r.kind, name: w.r.name });
      const open = targets.flatMap((w) => w.containers.flatMap(({ c }) => list(c.ports)));
      list(spec.ports).forEach((p, i) => {
        const target = p?.targetPort ?? p?.port;
        const at = ['spec', 'ports', i, p?.targetPort === undefined ? 'port' : 'targetPort'];
        if (target === undefined || target === null) return;
        const named = typeof target === 'string' && !/^\d+$/.test(target);
        const only = open.length === 1 && list(spec.ports).length === 1 ? open[0] : null;
        if (named ? open.some((o) => o?.name === target) : !open.length || open.some((o) => o?.containerPort === Number(target))) return;
        const fix = !only ? undefined : p.targetPort === undefined ? targetPort(r, i, only.containerPort) : setTo(r, at, named && only.name ? only.name : only.containerPort);
        const have = open.map((o) => (o?.name ? `${o.containerPort} (${o.name})` : o?.containerPort)).join(', ');
        if (named) add(r, at, `This sends traffic to a port called ${target}, but the pods have ${have || 'no named ports'}.`, { fix });
        else add(r, at, `This sends traffic to port ${target}, but the pods list ${have}. It only works if the app also listens on ${target}.`, { fix, breaks: false });
      });
    }

    if (r.kind === 'Ingress') {
      const backends: [Json, Path][] = [];
      if (spec.defaultBackend) backends.push([spec.defaultBackend, ['spec', 'defaultBackend']]);
      list(spec.rules).forEach((rule, i) => list(rule?.http?.paths).forEach((p, j) => backends.push([p?.backend, ['spec', 'rules', i, 'http', 'paths', j, 'backend']])));
      for (const [b, at] of backends) {
        if (b?.service) toService(r, b.service.name, b.service.port?.number ?? b.service.port?.name, [...at, 'service', 'name'], [...at, 'service', 'port', b.service.port?.number !== undefined ? 'number' : 'name']);
      }
      for (const t of list(spec.tls)) if (t?.secretName) refer(r, 'Secret', t.secretName);
    }
    if (/^(HTTP|GRPC|TCP|TLS|UDP)Route$/.test(r.kind)) {
      list(spec.rules).forEach((rule, i) =>
        list(rule?.backendRefs).forEach((b, j) => {
          const at = ['spec', 'rules', i, 'backendRefs', j];
          if ((b?.kind ?? 'Service') === 'Service' && !b?.namespace) toService(r, b?.name, b?.port, [...at, 'name'], [...at, 'port']);
        }));
      for (const p of list(spec.parentRefs)) if ((p?.kind ?? 'Gateway') === 'Gateway' && !p?.namespace) refer(r, 'Gateway', p?.name);
    }

    if (r.kind === 'HorizontalPodAutoscaler' && spec.scaleTargetRef) {
      const t = refer(r, String(spec.scaleTargetRef.kind), spec.scaleTargetRef.name);
      const w = workloads.find((x) => x.r === t);
      const uses = new Set(list(spec.metrics).filter((m) => m?.resource?.target?.type === 'Utilization').map((m) => String(m.resource.name)));
      if (spec.targetCPUUtilizationPercentage) uses.add('cpu');
      for (const k of uses) {
        const bare = w?.containers.filter(({ c, path }) => path[path.length - 2] === 'containers' && !c.resources?.requests?.[k] && !c.resources?.limits?.[k]);
        if (w && bare?.length) add(w.r, [...bare[0].path, 'name'], `The autoscaler ${r.name} measures ${k} against what each container requests, but ${bare.map(({ c }) => c.name).join(', ')} has no ${k} request. It won’t scale.`);
      }
      if (spec.minReplicas > spec.maxReplicas) add(r, ['spec', 'minReplicas'], '“minReplicas” is higher than “maxReplicas”.');
      if (t?.obj.spec?.replicas !== undefined && !t.obj.metadata?.uid) add(t, ['spec', 'replicas'], `The autoscaler ${r.name} controls this. Each time you apply this file, it’s set back to ${t.obj.spec.replicas}.`, { breaks: false });
    }
    if (r.kind === 'PersistentVolumeClaim') claim(r, spec, ['spec']);
    if (r.kind === 'StatefulSet') list(spec.volumeClaimTemplates).forEach((c, i) => claim(r, map(c?.spec), ['spec', 'volumeClaimTemplates', i, 'spec']));
    if (r.kind === 'NetworkPolicy') {
      for (const [side, peers] of [['ingress', 'from'], ['egress', 'to']]) {
        list(spec[side]).forEach((rule, i) => list(rule?.[peers]).forEach((p, j) => {
          const cidr = p?.ipBlock?.cidr;
          if (cidr !== undefined && !/^(\d{1,3}(\.\d{1,3}){3}\/\d{1,2}|[\da-fA-F:.]*:[\da-fA-F:.]*\/\d{1,3})$/.test(String(cidr))) add(r, ['spec', side, i, peers, j, 'ipBlock', 'cidr'], `${cidr} isn’t an IP range. They look like 10.0.0.0/8.`);
        }));
      }
    }
    if (r.kind === 'PodDisruptionBudget') {
      const selector = strings(spec.selector?.matchLabels);
      if (Object.keys(selector).length && !podsFor(r, selector).length) noPods(r, ['spec', 'selector', 'matchLabels'], selector, false);
    }
    if (/^(Cluster)?RoleBinding$/.test(r.kind)) {
      const role = map(r.obj.roleRef);
      if (role.kind && role.name && !/^(cluster-admin|admin|edit|view|system:.*)$/.test(role.name)) refer(r, String(role.kind), role.name);
      list(r.obj.subjects).forEach((s, i) => {
        if (s?.kind !== 'ServiceAccount') return;
        if (r.kind === 'ClusterRoleBinding' && !s.namespace) add(r, ['subjects', i], `ServiceAccount ${s.name} needs a “namespace” here.`);
        const inNs = all.find((x) => x.kind === 'ServiceAccount' && x.name === s.name);
        if (inNs?.ns && s.namespace && inNs.ns !== s.namespace) add(r, ['subjects', i, 'namespace'], `ServiceAccount ${s.name} is in namespace ${inNs.ns}, not ${s.namespace}.`, { fix: setTo(r, ['subjects', i, 'namespace'], inNs.ns) });
        else if (!inNs && s.name !== 'default') refer({ ...r, ns: '' }, 'ServiceAccount', s.name, undefined, String(s.namespace ?? r.ns));
      });
    }
    if (/^(Cluster)?Role$/.test(r.kind)) {
      list(r.obj.rules).forEach((rule, i) => {
        if (list(rule?.nonResourceURLs).length) return;
        for (const k of ['apiGroups', 'resources']) if (!list(rule?.[k]).length) add(r, ['rules', i, k], `This rule needs “${k}”.${k === 'apiGroups' ? ' Use "" for core resources such as pods.' : ''}`);
      });
    }
  }

  function unnamedPorts(r: Resource, ports: Json[]) {
    if (ports.length < 2) return;
    ports.forEach((p, i) => {
      if (!p?.name) add(r, ['spec', 'ports', i], 'A Service with more than one port needs a “name” for each.');
    });
  }
  function claim(r: Resource, spec: Json, path: Path) {
    if (!list(spec.accessModes).length) add(r, [...path, 'accessModes'], 'A volume claim needs “accessModes”, such as [ReadWriteOnce].');
    const size = spec.resources?.requests?.storage;
    if (size === undefined || size === null) add(r, [...path, 'resources'], 'A volume claim has to say how much space it wants, under “resources.requests.storage”.');
    else if (amount(size) === 0 || /^-/.test(String(size))) add(r, [...path, 'resources', 'requests', 'storage'], 'The size has to be more than zero.');
  }
  function targetPort(r: Resource, i: number, port: number): Fix | undefined {
    const edit = addKeys(source, nodeAt(r.node, ['spec', 'ports', i]), [`targetPort: ${port}`]);
    return edit ? { label: `Send it to ${port}`, edits: [edit] } : undefined;
  }
  function toService(r: Resource, name: Json, port: Json, nameAt: Path, portAt: Path) {
    if (!name) return;
    const services = all.filter((x) => x.kind === 'Service');
    const s = find(r, 'Service', String(name));
    if (!s) {
      const near = closest(String(name), services.filter((x) => sameNs(r, x)).map((x) => x.name));
      const other = services.find((x) => x.name === name);
      if (other) return add(r, nameAt, `Service ${name} is in namespace ${other.ns}, but this ${r.kind} is in ${r.ns}. They have to share one.`);
      if (near) return add(r, nameAt, `There’s no Service called ${name} here. Did you mean ${near}?`, { fix: setTo(r, nameAt, near), breaks: false });
    }
    refer(r, 'Service', name);
    const ports = list(s?.obj.spec?.ports);
    if (!s || port === undefined || port === null || ports.some((p) => p?.port === port || p?.name === port)) return;
    add(r, portAt, `Service ${name} has no port ${port}. It has ${ports.map((p) => (p?.name ? `${p.port} (${p.name})` : p?.port)).join(', ') || 'none'}.`, { fix: ports.length === 1 ? setTo(r, portAt, typeof port === 'string' && ports[0].name ? ports[0].name : ports[0].port) : undefined });
  }

  findings.sort((a, b) => Number(b.breaks) - Number(a.breaks) || a.from - b.from);
  return { model, findings, workloads, needs: [...needs.values()], links, unchecked };
}

const UNITS: Record<string, number> = { n: 1e-9, u: 1e-6, m: 1e-3, '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, Ei: 2 ** 60 };
export function amount(v: Json): number | null {
  const m = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+|[numkMGTPE]|[KMGTPE]i)?$/.exec(String(v ?? ''));
  if (!m) return null;
  return /^[eE][-+]?\d/.test(m[2] ?? '') ? Number(m[1] + m[2]) : Number(m[1]) * UNITS[m[2] ?? ''];
}

/** Apply every fix that has only one possible meaning, checking again after each. */
export function fixAll(source: string): string {
  for (let i = 0; i < 200; i++) {
    const next = check(source).findings.find((f) => f.fix?.sure);
    if (!next) break;
    const fixed = apply(source, next.fix!.edits);
    if (fixed === source) break;
    source = fixed;
  }
  return source;
}

// ── clean up `kubectl get -o yaml` ───────────────────────

const META = ['managedFields', 'uid', 'resourceVersion', 'generation', 'creationTimestamp', 'selfLink'];
const NOTES = ['kubectl.kubernetes.io/last-applied-configuration', 'deployment.kubernetes.io/revision', 'pv.kubernetes.io/bind-completed', 'pv.kubernetes.io/bound-by-controller'];

/** Edits that remove what the cluster filled in, leaving what you would write yourself. */
export function clutter(model: Model): Edit[] {
  const edits: Edit[] = [];
  const drop = (m: unknown, key: string) => {
    const pair = pairIn(m, key);
    if (pair && isMap(m)) edits.push(removePair(model.source, m, pair));
  };
  for (const { node, obj, kind } of model.resources) {
    const live = !!obj.metadata?.uid;
    const meta = nodeAt(node, ['metadata']);
    if (isBuiltIn({ kind, apiVersion: String(obj.apiVersion ?? '') }) || live) drop(node, 'status');
    const notes = nodeAt(meta, ['annotations']);
    const mine = isMap(notes) ? notes.items.filter((p) => !NOTES.includes(String((p.key as { value?: unknown })?.value))) : [];
    META.forEach((k) => drop(meta, k));
    if (live) drop(meta, 'ownerReferences');
    if (isMap(notes) && notes.items.length && !mine.length) drop(meta, 'annotations');
    else NOTES.forEach((k) => drop(notes, k));
    const template = nodeAt(node, POD_PATHS[kind] ?? ['none']);
    if (POD_PATHS[kind]?.length) drop(nodeAt(template, ['metadata']), 'creationTimestamp');
    if (kind === 'Service' && live && obj.spec?.clusterIP !== 'None') {
      drop(nodeAt(node, ['spec']), 'clusterIP');
      drop(nodeAt(node, ['spec']), 'clusterIPs');
    }
  }
  return mergeFlow(edits);
}
/** Neighbouring removals in JSON can overlap by a comma; join them. */
function mergeFlow(edits: Edit[]) {
  const out: Edit[] = [];
  for (const e of [...edits].sort((a, b) => a.from - b.from || b.to - a.to)) {
    const last = out[out.length - 1];
    if (last && e.from < last.to) last.to = Math.max(last.to, e.to);
    else out.push({ ...e });
  }
  return out;
}

// ── picture ──────────────────────────────────────────────

const QUIET = ['Role', 'ClusterRole'];
export function toMermaid({ model, links }: Report): string {
  const ids = new Map<string, string>();
  const lines: string[] = [];
  const clean = (s: string) => s.replace(/["`#<>\\;]/g, ' ');
  const node = (kind: string, name: string, r: Resource | null) => {
    const key = r ? `${model.resources.indexOf(r)}` : `${kind}/${name}`;
    let id = ids.get(key);
    if (!id) {
      id = `r${ids.size}`;
      ids.set(key, id);
      const text = `"${clean(name || 'no name')}<br/>${clean(kind)}"`;
      lines.push(`  ${id}${/Secret|ConfigMap|Volume/.test(kind) ? `[(${text})]` : kind === 'Service' ? `([${text}])` : `[${text}]`}`);
    }
    return id;
  };
  for (const r of model.resources) if (r.kind && !QUIET.includes(r.kind)) node(r.kind, r.name, r);
  for (const l of links) {
    if (QUIET.includes(l.kind)) continue;
    lines.push(`  ${node(l.from.kind, l.from.name, model.resources.includes(l.from) ? l.from : null)} ${l.to ? '-->' : '-.->'} ${node(l.kind, l.name, l.to)}`);
  }
  return `flowchart LR\n${lines.join('\n')}\n`;
}
