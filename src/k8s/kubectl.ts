import type { Need } from './check';

const CLUSTER_WIDE = /^(ClusterRole|StorageClass|IngressClass|PriorityClass|Namespace|Node|PersistentVolume|GatewayClass|RuntimeClass)$/;
/** Names come from pasted text, and the command goes into a terminal, so only plain names are let through. */
const SAFE = /^[a-z0-9][a-z0-9.:-]*$/i;

/** A read-only command that shows whether something exists. Lists key names, never their values. */
export function testCommand({ kind, name, ns, keys }: Need): string | null {
  if (!SAFE.test(name) || !SAFE.test(kind) || (ns && !SAFE.test(ns))) return null;
  // Other add-ons have a kind called Gateway too, so say whose this is.
  const type = kind === 'Gateway' ? 'gateways.gateway.networking.k8s.io' : kind.toLowerCase();
  const where = ns && !CLUSTER_WIDE.test(kind) ? ` -n ${ns}` : '';
  const get = `kubectl get ${type} ${name}${where}`;
  if (!keys.length) return get;
  const list = (field: string) => `{{range $k, $v := .${field}}}{{println $k}}{{end}}`;
  return `${get} -o go-template='${list('data')}${kind === 'ConfigMap' ? list('binaryData') : ''}'`;
}

export function whatToExpect({ kind, ns, keys }: Need): string {
  const result = keys.length ? `Lists its keys, without values. Look for ${keys.join(', ')}.` : `Shows the ${kind} if it exists.`;
  return `${result} “NotFound” means it’s missing.${ns || CLUSTER_WIDE.test(kind) ? '' : ' The YAML names no namespace, so this looks in your current one.'}`;
}
