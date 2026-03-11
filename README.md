# Substrate Playground

## Overview
`substrate_playground` is a personal project for learning how Substrate blockchain networks work. This project combines a custom Substrate node, a Rust orchestrator service for managing Substrate nodes, and a Next.js web interface to spin up new nodes, manage validators, inspect chain state, submit transactions, and experiment with network controls.

## Demo

[![Watch the demo](https://img.youtube.com/vi/dABi8lLxxE4/maxresdefault.jpg)](https://youtu.be/dABi8lLxxE4)

3-minute walkthrough covering node creation, topology visualization, session key insertion, membership registration, transaction submission, chain-state inspection, and network partition simulation.

## What It Can Do

- Launch, stop and delete Substrate nodes dynamically from the web UI.
- Configure bootnodes and reserved peers to control peer topology.
- Insert Aura and GRANDPA keys into running nodes during runtime.
- Register validators on-chain through a privileged orchestrator flow.
- Visualize the network as a graph and inspect node-level details.
- Submit balance transfers from development accounts through the UI.
- Browse recent blocks, extrinsics, account balances, and current session validators.
- Simulate connectivity loss between nodes via Cilium.
- Inspect metrics and logs with Prometheus, Grafana, Loki, and Promtail.

## Architecture

```mermaid
flowchart TD
    User["Developer / User"]
    Web["Next.js Web UI"]
    Orch["Rust Axum Orchestrator API"]
    K8s["Kubernetes Cluster"]
    Nodes["Substrate Nodes"]
    Runtime["Custom Substrate Runtime"]
    Obs["Monitoring + Network Tools"]

    User --> Web
    Web --> Orch
    Web --> Nodes
    Orch --> K8s
    K8s --> Nodes
    Nodes --> Runtime
    K8s --> Obs
```

## Tech Stack

- Rust `1.91.0`
- Polkadot SDK / Substrate solochain template (`polkadot-v1.21.0`)
- Axum for the orchestrator API
- Next.js 16, React 19, TypeScript
- Kubernetes, kind, Docker
- Cilium + Hubble for network policy and traffic observability
- PostgreSQL for orchestrator metadata
- Prometheus, Grafana, Loki, Promtail for monitoring
- `just` as the main task runner

## Runtime Notes

The blockchain runtime currently includes:

- Aura block production
- GRANDPA finality
- balances
- sudo
- session management
- membership management

## Prerequisites

### For Docker / Kubernetes workflow (recommended)

Use this if you plan to run the full playground through Docker and local Kubernetes cluster:

- `docker`
- `kind`
- `kubectl`
- `just`

### For local Rust development

Only needed if you want to run Rust commands locally such as `cargo build`, `cargo run`, `just build-node`, or `just node`:

- Rust `1.91.0`
- `wasm32-unknown-unknown` target
- `rust-src` component

### For local frontend development

Only needed if you want to run the Next.js app directly on your machine with `just web` or `npm run dev`:

- Node.js `20+`
- `npm`

Optional but recommended:

- `cilium` CLI if you want network fault injection and Hubble visibility

Rust setup:

```bash
rustup toolchain install 1.91.0
rustup default 1.91.0
rustup target add wasm32-unknown-unknown
rustup component add rust-src
```

If you are on macOS, make sure Xcode Command Line Tools and `libclang` are available. The `Justfile` already contains a small `libclang` symlink workaround for local Rust builds.

## Quick Start

1. Prepare local environment files:

```bash
cp crates/orchestrator/.env.example crates/orchestrator/.env
```

Update any placeholder credentials before exposing the stack outside local development.

2. Create a kind cluster:

```bash
kind create cluster --name blockchain-playground
```

3. Build and load container images into kind:

```bash
just PROFILE=debug build-docker-node
just load-node

just PROFILE=debug build-docker-orchestrator
just load-orchestrator

just build-docker-web
just load-web
```

4. Deploy the platform services:

```bash
just postgres-up
just orchestrator-k8s-up
just web-k8s-up
just polkadot-up
just metrics-up
```

5. Start local port-forwards in separate terminals:

```bash
just web-forward
just orchestrator-forward
just polkadot-forward
just metrics-forward
```

6. Open the local tools:

- Web UI: `http://localhost:3000`
- Orchestrator API: `http://localhost:3001`
- Polkadot.js Apps: `http://localhost:9000`
- Prometheus: `http://localhost:9090`
- Grafana: `http://localhost:8080`
- Promtail: `http://localhost:9080`

If you want to use Polkadot.js Apps against one of your Kubernetes nodes, you also need to forward that node's RPC port locally, for example:

```bash
just node-forward <node-name> 9944
```

Then connect Polkadot.js Apps to `ws://127.0.0.1:9944`.

7. Create nodes from the web UI and start exploring the network.

## Network Fault Injection

The project currently supports one network experiment between nodes:

- connectivity blocking

This feature is implemented by:

- creating `CiliumNetworkPolicy` resources from the orchestrator

Important:

- basic node management works on a normal kind cluster
- connectivity blocking requires a Cilium-enabled cluster

For real-time network visibility:

```bash
just hubble-ui
```

`just hubble-ui` uses the Cilium CLI to automatically port-forward the Hubble UI locally. If the browser does not open automatically, use `http://localhost:12000`.

## Future Work

Planned network-control improvements:

- latency injection between selected nodes
- packet loss injection between selected nodes

## Current Limitations

This is a learning project, not a production blockchain platform.

- the custom pallet is still intentionally simple
- network chaos currently focuses on local experimentation, not production-grade traffic engineering
- validator and key-management flows are optimized for development identities
- the operational workflows assume a local Kubernetes environment
