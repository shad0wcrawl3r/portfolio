#!/usr/bin/env bash
# Compares /k8s' verdicts with a real Kubernetes API server, and runs the kubectl commands it suggests.
# Starts a throwaway server on localhost (no nodes, nothing is really run) and stops it again.
set -euo pipefail
cd "$(dirname "$0")"

VERSION=1.38.0                                       # keep in step with src/k8s/schema.json
EXAMPLES=e19d57296752dc48967d6b785cc0b6298bac26b8    # commit of kubernetes/website
CACHE=$PWD/.cache
BIN=$CACHE/$VERSION/controller-tools/envtest
export EXAMPLES_DIR=$CACHE/website-$EXAMPLES/content/en/examples

if [ ! -x "$BIN/kube-apiserver" ]; then
  arch=$(uname -m); case $arch in x86_64) arch=amd64 ;; aarch64) arch=arm64 ;; esac
  file=envtest-v$VERSION-$(uname -s | tr '[:upper:]' '[:lower:]')-$arch.tar.gz
  url=https://github.com/kubernetes-sigs/controller-tools/releases/download/envtest-v$VERSION/$file
  mkdir -p "$CACHE/$VERSION"
  curl -fsSL "$url" -o "$CACHE/$file"
  want=$(curl -fsSL "$url.sha512" | cut -d' ' -f1)
  got=$( (sha512sum "$CACHE/$file" 2>/dev/null || shasum -a 512 "$CACHE/$file") | cut -d' ' -f1)
  [ "$want" = "$got" ] || { echo "Checksum mismatch for $file"; exit 1; }
  tar -xzf "$CACHE/$file" -C "$CACHE/$VERSION"
fi
if [ ! -d "$EXAMPLES_DIR" ]; then
  site=$CACHE/website-$EXAMPLES
  git init -q "$site"
  git -C "$site" sparse-checkout set content/en/examples
  git -C "$site" fetch -q --depth 1 --filter=blob:none https://github.com/kubernetes/website "$EXAMPLES"
  git -C "$site" checkout -q FETCH_HEAD
fi

RUN=$(mktemp -d)
pids=()
stop() {
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done
  rm -rf "${RUN:?}"
}
trap stop EXIT
openssl genrsa -out "$RUN/sa.key" 2048 2>/dev/null
echo 'throwaway,admin,1,"system:masters"' > "$RUN/tokens"
"$BIN/etcd" --data-dir "$RUN/etcd" --listen-client-urls http://127.0.0.1:23790 --advertise-client-urls http://127.0.0.1:23790 \
  --listen-peer-urls http://127.0.0.1:23800 > "$RUN/etcd.log" 2>&1 &
etcd=$!
"$BIN/kube-apiserver" --etcd-servers=http://127.0.0.1:23790 --secure-port=16443 --bind-address=127.0.0.1 --cert-dir="$RUN/certs" \
  --token-auth-file="$RUN/tokens" --authorization-mode=AlwaysAllow --service-account-issuer=https://localhost \
  --service-account-key-file="$RUN/sa.key" --service-account-signing-key-file="$RUN/sa.key" --service-cluster-ip-range=10.0.0.0/16 \
  --disable-admission-plugins=ServiceAccount,NamespaceLifecycle,Priority,PodSecurity --allow-privileged=true \
  --max-requests-inflight=3000 > "$RUN/api.log" 2>&1 &
pids=($! "$etcd") # the API server goes first

export K8S_URL=https://127.0.0.1:16443 K8S_TOKEN=throwaway
for _ in $(seq 120); do
  curl -sk -m 2 -H "Authorization: Bearer $K8S_TOKEN" $K8S_URL/readyz | grep -q '^ok' && ready=1 && break
  sleep 0.5
done
[ -n "${ready:-}" ] || { echo 'The API server did not start:'; tail -30 "$RUN/api.log"; exit 1; }

export KUBECONFIG=$RUN/kubeconfig KUBECTL=$BIN/kubectl NODE_TLS_REJECT_UNAUTHORIZED=0
printf 'apiVersion: v1\nkind: Config\nclusters: [{name: t, cluster: {server: "%s", insecure-skip-tls-verify: true}}]\nusers: [{name: t, user: {token: %s}}]\ncontexts: [{name: t, context: {cluster: t, user: t}}]\ncurrent-context: t\n' "$K8S_URL" "$K8S_TOKEN" > "$KUBECONFIG"
bun commands.ts
bun compare.ts
