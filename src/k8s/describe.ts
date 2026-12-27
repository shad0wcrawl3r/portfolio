import type { Json, Report, Resource } from './check';

const list = (v: Json): Json[] => (Array.isArray(v) ? v : []);
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One resource in a few plain lines. */
export function describe(r: Resource, report: Report): string[] {
  const spec: Json = r.obj.spec ?? {};
  const w = report.workloads.find((x) => x.r === r);
  if (w) {
    const lines = w.containers.map(({ c, path }) => {
      const ports = list(c.ports).map((p) => p?.containerPort).filter(Boolean);
      const first = path[path.length - 2] === 'initContainers' ? 'first runs ' : '';
      return `${first}${c.image ?? 'no image'}${ports.length ? `, port ${ports.join(', ')}` : ''}`;
    });
    if (r.kind === 'CronJob' && spec.schedule) lines.unshift(`runs at ${spec.schedule}`);
    if (/^(Deployment|StatefulSet|ReplicaSet)$/.test(r.kind)) lines.unshift(count(Number(spec.replicas ?? 1), 'replica'));
    if (r.kind === 'DaemonSet') lines.unshift('one pod per node');
    return lines;
  }
  if (r.kind === 'Service') {
    if (spec.type === 'ExternalName') return [`points to ${spec.externalName}`];
    const type = spec.clusterIP === 'None' ? 'headless' : { NodePort: 'open on every node', LoadBalancer: 'open through a load balancer' }[String(spec.type)] ?? 'inside the cluster only';
    return [type, ...list(spec.ports).map((p) => `${p?.port} → ${p?.targetPort ?? p?.port}${p?.nodePort ? `, node port ${p.nodePort}` : ''}`)];
  }
  if (r.kind === 'Ingress') {
    return list(spec.rules).flatMap((rule) => list(rule?.http?.paths).map((p) => `${rule.host ?? 'any host'}${p?.path ?? '/'} → ${p?.backend?.service?.name ?? '?'}:${p?.backend?.service?.port?.number ?? p?.backend?.service?.port?.name ?? '?'}`));
  }
  if (r.kind === 'ConfigMap' || r.kind === 'Secret') {
    const keys = [...Object.keys(r.obj.data ?? {}), ...Object.keys(r.obj.stringData ?? {}), ...Object.keys(r.obj.binaryData ?? {})];
    return [keys.length > 5 ? `${keys.slice(0, 5).join(', ')} and ${keys.length - 5} more` : keys.join(', ') || 'empty'];
  }
  if (r.kind === 'PersistentVolumeClaim') return [`${spec.resources?.requests?.storage ?? '?'}, ${list(spec.accessModes).join(', ')}${spec.storageClassName ? `, ${spec.storageClassName}` : ''}`];
  if (r.kind === 'HorizontalPodAutoscaler') return [`${spec.scaleTargetRef?.name}: ${spec.minReplicas ?? 1} to ${spec.maxReplicas} replicas`];
  return [];
}
