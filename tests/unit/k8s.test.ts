import { describe, expect, test } from 'bun:test';
import { parse, parseAllDocuments, stringify } from 'yaml';
import { check, clutter, fixAll, toMermaid } from '../../src/k8s/check';
import { EXAMPLE } from '../../src/k8s/example';
import { apply } from '../../src/k8s/model';

/** A working set of manifests. Every test below breaks it in one way. */
const base = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: shop
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.29
          ports:
            - name: http
              containerPort: 8080
          env:
            - name: LEVEL
              value: "3"
            - name: PASS
              valueFrom:
                secretKeyRef:
                  name: web-secrets
                  key: password
          envFrom:
            - configMapRef:
                name: web-config
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              memory: 256Mi
          volumeMounts:
            - name: cache
              mountPath: /cache
      volumes:
        - name: cache
          emptyDir: {}
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: shop
spec:
  type: ClusterIP
  selector:
    app: web
  ports:
    - name: http
      port: 80
      targetPort: http
      protocol: TCP
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
  namespace: shop
spec:
  rules:
    - host: shop.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 80
---
apiVersion: v1
kind: Secret
metadata:
  name: web-secrets
  namespace: shop
data:
  password: aHVudGVyMg==
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: web-config
  namespace: shop
data:
  A: "1"
`;

const findings = (s: string) => check(s).findings;
const messages = (s: string) => findings(s).map((f) => `${f.line}: ${f.message}`);
const meaning = (s: string) => parseAllDocuments(s).map((d) => d.toJS());

test('a working set has no problems', () => {
  expect(messages(base)).toEqual([]);
  expect(check(base).needs).toEqual([]);
  expect(check(base).links).toHaveLength(4);
});

// [name, find, replace with, expected message, whether the fixes lead back to the original]
const MISTAKES: [string, string, string, RegExp, boolean][] = [
  ['typo','containerPort','contanerPort',/Did you mean “containerPort”/,true],
  ['typo2','replicas: 3','replcias: 3',/“replicas”/,true],
  ['case','matchLabels','matchlabels',/“matchLabels”/,true],
  ['typo3','readinessProbe','readynessProbe',/readinessProbe/,true],
  ['quoted int','replicas: 3','replicas: "3"',/can’t have quotes/,true],
  ['unquoted env','value: "3"','value: 3',/read as a whole number/,true],
  ['yes env','value: "3"','value: yes',/true or false/,false],
  ['cm num','A: "1"','A: 1',/has to be text/,true],
  ['api','apiVersion: apps/v1','apiVersion: v1',/belongs to apps\/v1/,true],
  ['old api','apiVersion: apps/v1','apiVersion: extensions/v1beta1',/isn’t available/,true],
  ['old ingress','apiVersion: networking.k8s.io/v1','apiVersion: networking.k8s.io/v1beta1',/some of its fields changed/,false],
  ['kind','kind: Deployment','kind: Deploymnet',/Did you mean Deployment/,true],
  ['proto','protocol: TCP','protocol: tcp',/can’t be tcp/,true],
  ['svc type','type: ClusterIP','type: ClusterIp',/ClusterIP/,true],
  ['nospace','image: nginx','image:nginx',/no space after “image:”/,true],
  ['tab','      containers:\n','\t\t\tcontainers:\n',/tab/,true],
  ['name','  name: web\n  namespace: shop\nspec:\n  replicas','  name: Web_App\n  namespace: shop\nspec:\n  replicas',/lowercase/,false],
  ['mem','memory: 256Mi','memory: 256m',/thousandths/,true],
  ['mem2','memory: 256Mi','memory: 256MB',/isn’t an amount/,false],
  ['req>lim','memory: 256Mi','memory: 64Mi',/more than its limit/,false],
  ['dedent','    metadata:\n      labels:\n        app: web\n','    metadata:\n    labels:\n      app: web\n',/Move|more indentation/,true],
  ['meta dedent','metadata:\n  name: web\n  namespace: shop\nspec:\n  replicas','metadata:\nname: web\nnamespace: shop\nspec:\n  replicas',/inside “metadata”/,true],
  ['wrong level','      volumes:\n        - name: cache\n          emptyDir: {}\n','',/No volume here is called cache/,false],
  ['mount name','volumes:\n        - name: cache','volumes:\n        - name: cahce',/No volume here is called cache/,false],
  ['pod labels','      labels:\n        app: web\n','      labels:\n        app: webb\n',/Kubernetes rejects/,true],
  ['svc selector','  selector:\n    app: web\n','  selector:\n    app: web-app\n',/no pods have that/,true],
  ['svc key','  selector:\n    app: web\n','  selector:\n    name: web\n',/no pods have that/,true],
  ['target','targetPort: http','targetPort: htp',/port called htp/,true],
  ['target num','targetPort: http','targetPort: 80',/only works if/,false],
  ['ns','kind: Service\nmetadata:\n  name: web\n  namespace: shop','kind: Service\nmetadata:\n  name: web\n  namespace: prod',/is in shop/,false],
  ['ing port','number: 80','number: 8080',/has no port 8080/,true],
  ['ing svc','                name: web\n','                name: wbe\n',/There’s no Service|no Service/,false],
  ['probe','port: http\n','port: htpp\n',/no port with that name/,true],
  ['secret key','key: password','key: PASSWORD',/no key called/,true],
  ['b64','aHVudGVyMg==','hunter2!',/isn’t valid base64/,false],
  ['restart','      containers:\n','      restartPolicy: Never\n      containers:\n',/always restart/,false],
  ['list','          ports:\n            - name: http\n              containerPort: 8080\n','          ports:\n            name: http\n            containerPort: 8080\n',/has to be a list/,true],
  ['cmd','          env:\n','          command: sleep\n          env:\n',/has to be a list/,false],
  ['dup key','  replicas: 3\n','  replicas: 3\n  replicas: 2\n',/appears twice/,false],
  ['quote','image: nginx:1.29','image: "nginx:1.29',/never closed|quote/,false],
  ['dup res','kind: ConfigMap\nmetadata:\n  name: web-config','kind: Secret\nmetadata:\n  name: web-secrets',/also defined/,false],
  ['no kind','kind: ConfigMap\n','',/no “kind”/,false],
  ['no api','apiVersion: v1\nkind: ConfigMap','kind: ConfigMap',/no “apiVersion”/,true],
  ['missing img name','- name: web\n          image','- image',/needs “name”/,false],
];

describe('mistakes', () => {
  for (const [name, find, replacement, message, restores] of MISTAKES) {
    test(name, () => {
      expect(base).toContain(find);
      const broken = base.replace(find, replacement);
      expect(messages(broken).join('\n')).toMatch(message);

      // No fix may leave its own problem behind.
      for (const f of findings(broken)) {
        if (!f.fix) continue;
        const after = findings(apply(broken, f.fix.edits));
        expect(after.some((g) => g.message === f.message && g.line === f.line)).toBe(false);
      }
      if (!restores) return;
      const first = findings(broken).find((f) => message.test(f.message) && f.fix)!;
      let fixed = apply(broken, first.fix!.edits);
      for (let i = 0; i < 5 && !Bun.deepEquals(meaning(fixed), meaning(base)); i++) {
        const next = findings(fixed).find((f) => f.fix);
        if (!next) break;
        fixed = apply(fixed, next.fix!.edits);
      }
      expect(meaning(fixed)).toEqual(meaning(base));
    });
  }
});

describe('fix all', () => {
  test('repairs several clear mistakes at once', () => {
    const names = ['typo', 'typo2', 'quoted int', 'unquoted env', 'api', 'proto', 'nospace'];
    let broken = base;
    for (const [name, find, replacement] of MISTAKES) if (names.includes(name)) broken = broken.replace(find, replacement);
    expect(meaning(broken.replace('image:nginx', 'image: nginx'))).not.toEqual(meaning(base));
    expect(meaning(fixAll(broken))).toEqual(meaning(base));
  });
  test('leaves guesses to the reader', () => {
    const guess = base.replace('  selector:\n    app: web\n', '  selector:\n    app: web-app\n');
    expect(fixAll(guess)).toBe(guess);
  });
  test('changes nothing that works, and keeps comments', () => {
    expect(fixAll(base)).toBe(base);
    expect(fixAll(base.replace('replicas: 3', 'replcias: 3   # three'))).toBe(base.replace('replicas: 3', 'replicas: 3   # three'));
  });
  test('handles the example on the page', () => {
    expect(findings(EXAMPLE)).toHaveLength(6);
    expect(findings(fixAll(EXAMPLE)).length).toBe(2);
  });
});

describe('resources that depend on each other', () => {
  const hpa = `\n---\napiVersion: autoscaling/v2\nkind: HorizontalPodAutoscaler\nmetadata: {name: web, namespace: shop}\nspec:\n  scaleTargetRef: {apiVersion: apps/v1, kind: Deployment, name: web}\n  minReplicas: 1\n  maxReplicas: 3\n  metrics:\n    - type: Resource\n      resource: {name: cpu, target: {type: Utilization, averageUtilization: 80}}\n`;
  test('autoscaler against fixed replicas and missing requests', () => {
    expect(messages(base + hpa).join()).toMatch(/controls this/);
    expect(messages(base + hpa).join()).not.toMatch(/won’t scale/);
    expect(messages(base.replace('              cpu: 100m\n', '') + hpa).join()).toMatch(/won’t scale/);
  });
  test('jobs need a restart policy', () => {
    const job = 'apiVersion: batch/v1\nkind: Job\nmetadata: {name: a}\nspec:\n  template:\n    spec:\n      containers:\n        - {name: a, image: b}\n';
    const f = findings(job).find((x) => /Never/.test(x.message))!;
    expect(apply(job, f.fix!.edits)).toContain('restartPolicy: Never');
  });
  test('says where a misplaced field belongs', () => {
    expect(messages(base.replace('  replicas: 3\n', '').replace('    spec:\n', '    spec:\n      replicas: 3\n')).join()).toMatch(/It belongs in “spec”/);
  });
  test('lists what the cluster has to have', () => {
    const needs = check(base.split('---')[0]).needs;
    expect(needs.map((n) => n.kind).sort()).toEqual(['ConfigMap', 'Secret']);
    expect(needs.find((n) => n.kind === 'Secret')).toMatchObject({ name: 'web-secrets', ns: 'shop', keys: ['password'] });
  });
});

describe('things it can’t check', () => {
  test('Helm templates are recognised, but {{ }} in quotes is fine', () => {
    expect(check('a: {{ .Values.x }}\n').model.template).toBe(true);
    expect(check('a: {{ .Values.x }}\n').findings).toEqual([]);
    expect(check('a: "{{ foo.x }}"\n').model.template).toBe(false);
  });
  test('add-on resources are named, not judged', () => {
    const r = check('apiVersion: cilium.io/v2\nkind: CiliumNetworkPolicy\nmetadata: {name: a}\nspec: {foo: 1}\n');
    expect(r.unchecked).toHaveLength(1);
    expect(r.findings).toEqual([]);
    expect(messages('apiVersion: serving.knative.dev/v1\nkind: Service\nmetadata: {name: a}\nspec: {template: {}}\n')).toEqual([]);
  });
  test('nonsense never crashes it', () => {
    for (const s of ['',
    '   \n',
    '# x\n',
    'hello',
    '- a\n- b\n',
    '---\n---\n',
    '{',
    'a: [',
    'null',
    'kind: Pod',
    'kind:\n',
    'spec: 3\nkind: Deployment\napiVersion: apps/v1\n',
    'apiVersion: v1\nkind: Service\nmetadata: x\nspec: [1]\n',
    'apiVersion: v1\nkind: Pod\nmetadata: {name: a}\nspec: {containers: [null, 3, {name: x, ports: [null], env: [null,1]}], volumes: [null,"a"]}\n',
    'kind: List\nitems: 3\n',
    'a: &x [*x]\n']) {
      const r = check(s);
      toMermaid(r);
      clutter(r.model);
      fixAll(s);
    }
  });
});

describe('cleaning up kubectl output', () => {
  const objects = parseAllDocuments(base).map((d) => d.toJS());
  const applied = { 'kubectl.kubernetes.io/last-applied-configuration': '{"a":1}\n' };
  /** What `kubectl get` would return: the same objects plus everything the cluster fills in. */
  const live = objects.map((o, i) => {
    const l = structuredClone(o);
    l.metadata = {
      annotations: i % 2 ? { ...applied, 'deployment.kubernetes.io/revision': '1' } : { ...applied, keep: 'me' },
      creationTimestamp: '2026-01-01T00:00:00Z', generation: 2, ...l.metadata,
      resourceVersion: '9', uid: 'u-1', managedFields: [{ manager: 'k', fieldsV1: { 'f:x': {} } }],
    };
    l.status = { replicas: 1, conditions: [{ type: 'x', message: 'a\nb' }] };
    if (l.kind === 'Service') l.spec = { clusterIP: '10.0.0.1', clusterIPs: ['10.0.0.1'], ...l.spec };
    if (l.kind === 'Deployment') l.spec.template.metadata = { creationTimestamp: null, ...l.spec.template.metadata };
    return l;
  });
  const list = { apiVersion: 'v1', kind: 'List', items: live };
  const wanted = { apiVersion: 'v1', kind: 'List', items: objects.map((o, i) => (i % 2 ? o : { ...o, metadata: { ...o.metadata, annotations: { keep: 'me' } } })) };
  const forms: Record<string, string> = {
    json: JSON.stringify(list, null, 4), 'one-line json': JSON.stringify(list),
    yaml: stringify(list), 'yaml without list indent': stringify(list, { indentSeq: false }),
    'yaml with comments': stringify(list).replace(/status:/g, 'status: # s'),
  };
  for (const [name, source] of Object.entries(forms)) {
    test(name, () => {
      const cleaned = apply(source, clutter(check(source).model));
      expect(parse(cleaned)).toEqual(wanted);
      expect(clutter(check(cleaned).model)).toEqual([]);
    });
  }
  test('hand-written manifests have nothing to remove', () => expect(clutter(check(base).model)).toEqual([]));
});
