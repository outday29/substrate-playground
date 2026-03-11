#!/bin/sh
set -e

# Execute the actual node binary
exec /usr/local/bin/substrate-node "$@"
