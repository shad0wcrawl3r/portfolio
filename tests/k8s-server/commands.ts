// Runs the kubectl commands /k8s suggests, against resources that do and don't exist.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { check } from '../../src/k8s/check';
import { testCommand } from '../../src/k8s/kubectl';

const kubectl = (...args: string[]) => execFileSync(process.env.KUBECTL!, args, { stdio: ['ignore', 'pipe', 'inherit'] });
kubectl('create', 'secret', 'generic', 'sec', '--from-literal=password=HIDDENVALUE', '--from-literal=user=HIDDENVALUE');
kubectl('create', 'configmap', 'conf', '--from-literal=mode=HIDDENVALUE');
kubectl('create', 'serviceaccount', 'robot');
kubectl('create', 'clusterrole', 'reader', '--verb=get', '--resource=pods');

const { needs } = check(`apiVersion: apps/v1
kind: Deployment
metadata: {name: web, namespace: default}
spec:
  selector: {matchLabels: {app: a}}
  template:
    metadata: {labels: {app: a}}
    spec:
      serviceAccountName: robot
      containers:
        - name: a
          image: a
          env:
            - {name: A, valueFrom: {secretKeyRef: {name: sec, key: password}}}
            - {name: C, valueFrom: {configMapKeyRef: {name: conf, key: mode}}}
          envFrom: [{secretRef: {name: gone}}]
      volumes: [{name: d, persistentVolumeClaim: {claimName: disk}}]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: {name: b}
roleRef: {apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: reader}
subjects: [{kind: ServiceAccount, name: robot, namespace: other}]
`);
const EXPECTED: Record<string, RegExp> = {
  sec: /^password\nuser\n+$/, conf: /^mode\n+$/, gone: /NotFound/, disk: /NotFound/, reader: /reader/,
  'robot in default': /robot/, 'robot in other': /NotFound/,
};
// The commands say plain `kubectl`, so put the downloaded one first.
const bin = mkdtempSync(`${tmpdir()}/kubectl-`);
symlinkSync(process.env.KUBECTL!, `${bin}/kubectl`);

let failed = 0;
for (const need of needs) {
  const command = testCommand(need);
  const r = spawnSync('sh', ['-c', command ?? 'false'], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
  const said = r.stdout + r.stderr;
  const want = EXPECTED[need.name] ?? EXPECTED[`${need.name} in ${need.ns}`];
  const ok = want?.test(said) && !said.includes('HIDDENVALUE');
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', command, ok ? '' : `\n${said}`);
}
if (needs.length !== 7) console.log(`Expected 7 commands, got ${needs.length}`);
process.exit(failed || needs.length !== 7 ? 1 : 0);
