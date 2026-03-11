# Justfile for blockchain_playground

namespace := "blockchain-playground"
PROFILE := "release"

# Default command: display help
default:
    @just --list

# --- Rust / Node Commands ---

# Build the blockchain node
build-node *args:
    mkdir -p target/debug/deps
    ln -sf /Library/Developer/CommandLineTools/usr/lib/libclang.dylib target/debug/deps/libclang.dylib
    cargo build --package node {{ args }}

# Run the blockchain node in dev mode
node *args:
    mkdir -p target/debug/deps
    ln -sf /Library/Developer/CommandLineTools/usr/lib/libclang.dylib target/debug/deps/libclang.dylib
    cargo run --package node -- --dev {{ args }}

# Generate the chain spec
generate-spec:
    cargo run --package node -- build-spec --disable-default-bootnode --chain dev > docker/substrate-node/genesis-spec.json

# Check the Rust workspace
check *args:
    cargo check {{ args }}

# Clean Rust build artifacts
clean-node:
    cargo clean

# --- Cilium / Kind Cluster Commands ---

# Delete Kind cluster
cluster-delete:
    kind delete cluster --name {{ namespace }}

# Prune unused images inside all Kind nodes for this cluster
cluster-prune-images:
    @nodes="$(kind get nodes --name {{ namespace }} 2>/dev/null)"; \
    if [ -z "$nodes" ]; then \
        echo "No Kind nodes found for cluster '{{ namespace }}'."; \
        exit 1; \
    fi; \
    for node in $nodes; do \
        echo "Pruning unused images on $node..."; \
        docker exec "$node" sh -lc '\
            crictl --timeout=120s rmi --prune || true; \
            crictl --timeout=120s rmi --prune || true; \
        '; \
    done

# Show per-node disk usage inside Kind nodes for this cluster
cluster-disk-usage:
    @nodes="$(kind get nodes --name {{ namespace }} 2>/dev/null)"; \
    if [ -z "$nodes" ]; then \
        echo "No Kind nodes found for cluster '{{ namespace }}'."; \
        exit 1; \
    fi; \
    for node in $nodes; do \
        echo "== $node =="; \
        docker exec "$node" sh -lc '\
            du -sh /var/lib/containerd 2>/dev/null; \
            du -sh /var/lib/containerd/io.containerd.content.v1.content 2>/dev/null; \
            du -sh /var/lib/containerd/io.containerd.snapshotter.v1.overlayfs 2>/dev/null; \
        '; \
    done

# Open Hubble UI via the Cilium CLI (local port-forward to localhost:12000)
hubble-ui:
    lsof -ti:12000 | xargs kill -9 2>/dev/null || true
    cilium hubble ui

# Deploy network chaos controller for latency/packet-loss enforcement
chaos-controller-up:
    kubectl apply -n {{ namespace }} -f k8s/network-chaos-controller.yaml
    @echo "Waiting for controller pods to be ready..."
    kubectl rollout status daemonset/network-chaos-controller -n {{ namespace }}

# Remove network chaos controller
chaos-controller-down:
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/network-chaos-controller.yaml

# View chaos controller logs
chaos-controller-logs:
    kubectl logs -n {{ namespace }} -l app=network-chaos-controller --tail=100 -f

# Build the substrate-node Docker image
build-docker-node:
    docker build -t substrate-node:latest -f docker/substrate-node/Dockerfile --build-arg BUILD_PROFILE={{PROFILE}} .

# Load the substrate-node image into Kind
load-node:
    kind load docker-image substrate-node:latest --name {{ namespace }}

refresh-node:
    just PROFILE=debug build-docker-node
    just load-node

# Build the web Docker image
build-docker-web:
    docker build -t web:latest -f docker/web.Dockerfile .

# Load the web image into Kind
load-web:
    kind load docker-image web:latest --name {{ namespace }}

# Refresh the web deployment
refresh-web:
    just build-docker-web
    just load-web
    just web-k8s-up
    kubectl rollout restart deployment/web -n {{ namespace }}
    kubectl rollout status deployment/web -n {{ namespace }}

# Deploy the web project to K8s
web-k8s-up: ensure-namespace
    kubectl apply -n {{ namespace }} -f k8s/web.yaml

# Delete the web project from K8s
web-k8s-down:
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/web.yaml

# Build, load, and deploy the web project to Kind
web-k8s-deploy: build-docker-web load-web web-k8s-up

# Port-forward the web service to localhost:3000
web-forward:
    lsof -ti:3000 | xargs kill -9 2>/dev/null || true
    while true; do kubectl port-forward -n {{ namespace }} svc/web 3000:3000; sleep 1; done

# --- Orchestrator Commands ---

# Build the orchestrator server
build-orchestrator *args:
    cd crates/orchestrator && cargo build {{ args }}

# Run the orchestrator server

# Run the orchestrator server (Local)
orchestrator-local *args:
    lsof -ti:3001 | xargs kill -9 2>/dev/null || true
    cd crates/orchestrator && cargo run -- {{ args }}

# Build the orchestrator Docker image
build-docker-orchestrator:
    docker build -t orchestrator:latest -f docker/orchestrator.Dockerfile --build-arg BUILD_PROFILE={{PROFILE}} .

# Load the orchestrator image into Kind
load-orchestrator:
    kind load docker-image orchestrator:latest --name {{ namespace }}

# Deploy the orchestrator to K8s
orchestrator-k8s-up: ensure-namespace
    kubectl apply -n {{ namespace }} -f k8s/orchestrator.yaml

# Delete the orchestrator from K8s
orchestrator-k8s-down:
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/orchestrator.yaml

# Refresh the orchestrator deployment
refresh-orchestrator:
    just PROFILE={{PROFILE}} build-docker-orchestrator
    just load-orchestrator
    just orchestrator-k8s-up
    kubectl rollout restart deployment/orchestrator -n {{ namespace }}
    kubectl rollout status deployment/orchestrator -n {{ namespace }}

# Refresh the orchestrator deployment in debug mode
alias rod := refresh-orchestrator-debug
refresh-orchestrator-debug:
    just PROFILE=debug refresh-orchestrator

# Port-forward the orchestrator service to localhost:3001
orchestrator-forward:
    lsof -ti:3001 | xargs kill -9 2>/dev/null || true
    while true; do kubectl port-forward -n {{ namespace }} svc/orchestrator 3001:3001; sleep 1; done

# --- Web / Next.js Commands ---

# Install web dependencies
install-web:
    cd web && npm install

# Run the Next.js dev server
web *args:
    cd web && npm run dev -- {{ args }}

# Build the Next.js app
build-web:
    cd web && npm run build

# --- Workspace Commands ---

# Build everything
build: build-node build-web

# Clean everything
clean: clean-node
    rm -rf web/.next
    rm -rf web/node_modules

# --- Monitoring Commands ---

# Start the monitoring stack (Prometheus, Grafana, Loki & Promtail) in K8s
metrics-up: ensure-namespace
    kubectl apply -n {{ namespace }} -f k8s/monitoring.yaml
    kubectl apply -n {{ namespace }} -f k8s/loki.yaml
    kubectl apply -n {{ namespace }} -f k8s/promtail.yaml

# Stop the monitoring stack in K8s
metrics-down:
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/promtail.yaml
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/loki.yaml
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/monitoring.yaml

# Refresh the monitoring stack in K8s
refresh-metrics: metrics-down metrics-up

# Port-forward the monitoring services
# Prometheus: localhost:9090
# Grafana: localhost:8080 -> 3000
# Loki: localhost:3100
# Promtail: localhost:9080
metrics-forward:
    # Kill any existing forwards on these ports to avoid conflicts
    lsof -ti:9090 | xargs kill -9 2>/dev/null || true
    lsof -ti:8080 | xargs kill -9 2>/dev/null || true
    lsof -ti:3100 | xargs kill -9 2>/dev/null || true
    lsof -ti:9080 | xargs kill -9 2>/dev/null || true
    (kubectl port-forward -n {{ namespace }} svc/prometheus 9090:9090 &)
    (kubectl port-forward -n {{ namespace }} svc/grafana 8080:3000 &)
    (kubectl port-forward -n {{ namespace }} svc/loki 3100:3100 &)
    (kubectl port-forward -n {{ namespace }} svc/promtail 9080:9080 &)
    wait

# --- Postgres Commands ---

# Deploy Postgres to K8s
postgres-up: ensure-namespace
    kubectl apply -n {{ namespace }} -f k8s/postgres.yaml

# Delete Postgres from K8s
postgres-down:
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/postgres.yaml

# Connect to Postgres via psql inside the pod
postgres-psql:
    kubectl exec -it -n {{ namespace }} sts/postgres -- psql -U orchestrator -d playground

# Port-forward Postgres to localhost:5432
postgres-forward:
    lsof -ti:5432 | xargs kill -9 2>/dev/null || true
    while true; do kubectl port-forward -n {{ namespace }} svc/postgres 5432:5432; sleep 1; done

# --- Polkadot UI Commands ---

# Deploy Polkadot UI to K8s
polkadot-up: ensure-namespace
    kubectl apply -n {{ namespace }} -f k8s/polkadot-ui.yaml

# Delete Polkadot UI from K8s
polkadot-down:
    kubectl delete -n {{ namespace }} --ignore-not-found=true -f k8s/polkadot-ui.yaml

# Port-forward Polkadot UI to localhost:9000
polkadot-forward:
    while true; do kubectl port-forward -n {{ namespace }} svc/polkadot-ui 9000:80; sleep 1; done

# Port-forward a node's RPC service to a local port
node-forward name port="9944":
    while true; do kubectl port-forward -n {{ namespace }} svc/{{ name }} {{ port }}:9944; sleep 1; done

# Port-forward everything except nodes
forward:
    @echo "Starting all forwards (except nodes)..."
    (just web-forward &)
    (just orchestrator-forward &)
    (just postgres-forward &)
    (just polkadot-forward &)
    (just metrics-forward &)
    wait

# Kill all port forwards processes
kill-forward:
    # Kill the processes actually bound to the port (kubectl port-forward)
    lsof -ti:3000,3001,5432,9000,9090,8080,3100,9080 | xargs kill -9 2>/dev/null || true
    # Also kill any running `just *forward*` background tasks to stop the while loops
    pkill -f "just.*forward" || true


# Create the namespace if it doesn't exist
ensure-namespace:
    kubectl create namespace {{ namespace }} --dry-run=client -o yaml | kubectl apply -f -
