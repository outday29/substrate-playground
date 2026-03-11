# --- Build Stage ---
FROM rust:1.91-slim-bookworm AS builder

# Install build dependencies
RUN apt-get update && apt-get install -y \
    pkg-config \
    libssl-dev \
    curl \
    protobuf-compiler \
    git \
    clang \
    libclang-dev \
    llvm \
    cmake \
    make \
    && rm -rf /var/lib/apt/lists/*

RUN rustup target add wasm32-unknown-unknown && \
    rustup component add rust-src

WORKDIR /app

# Copy the entire workspace
COPY . .

# Build profile (debug or release)
ARG BUILD_PROFILE=release

# Build the orchestrator using BuildKit cache mounts
# We copy the binary to a separate directory because the cache mount /app/target 
# is not persisted in the final image layer.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/target \
    if [ "$BUILD_PROFILE" = "release" ]; then \
    cargo build --release --package orchestrator && \
    mkdir -p /app/artifacts && \
    cp target/release/orchestrator /app/artifacts/orchestrator; \
    else \
    cargo build --package orchestrator && \
    mkdir -p /app/artifacts && \
    cp target/debug/orchestrator /app/artifacts/orchestrator; \
    fi

# --- Runtime Stage ---
FROM debian:bookworm-slim

# Install runtime dependencies
RUN apt-get update && apt-get install -y \
    ca-certificates \
    libssl3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy the binary from the artifacts directory created in build stage
COPY --from=builder /app/artifacts/orchestrator /usr/local/bin/orchestrator

# Add a non-root user
RUN useradd -m -u 1000 appuser
USER appuser

EXPOSE 3001

CMD ["orchestrator"]
