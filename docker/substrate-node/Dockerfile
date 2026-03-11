# --- Build Stage ---
FROM rust:1.91-slim-bookworm AS builder

# Install build dependencies
RUN apt-get update && apt-get install -y \
    clang \
    libclang-dev \
    llvm \
    cmake \
    libssl-dev \
    pkg-config \
    git \
    make \
    protobuf-compiler \
    && rm -rf /var/lib/apt/lists/*

RUN rustup target add wasm32-unknown-unknown && \
    rustup component add rust-src

WORKDIR /app

# Copy the entire workspace
COPY . .

# Build profile (debug or release)
ARG BUILD_PROFILE=release

# Build the node using BuildKit cache mounts
# We copy the binary to a separate directory because the cache mount /app/target 
# is not persisted in the final image layer.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/target \
    if [ "$BUILD_PROFILE" = "release" ]; then \
    cargo build --release --package node && \
    mkdir -p /app/artifacts && \
    cp target/release/node /app/artifacts/substrate-node; \
    else \
    cargo build --package node && \
    mkdir -p /app/artifacts && \
    cp target/debug/node /app/artifacts/substrate-node; \
    fi

# --- Runtime Stage ---
FROM debian:bookworm-slim

# Install runtime dependencies
RUN apt-get update && apt-get install -y \
    ca-certificates \
    libssl3 \
    curl \
    jq \
    && rm -rf /var/lib/apt/lists/*

# Create a non-root user
RUN useradd -m -u 1000 substrate

# Re-declare BUILD_PROFILE for the runtime stage (though we used a fixed path now)
ARG BUILD_PROFILE=release

USER substrate

WORKDIR /home/substrate

# Copy the binary and genesis spec from the builder stage
COPY --from=builder /app/artifacts/substrate-node /usr/local/bin/substrate-node
COPY --from=builder /app/docker/substrate-node/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Make entrypoint script executable
USER root
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
USER substrate

# Expose ports
# P2P
EXPOSE 30333
# RPC
EXPOSE 9944
# Prometheus
EXPOSE 9615

# Default command
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["--rpc-external", "--rpc-cors", "all"]
