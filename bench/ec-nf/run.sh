#!/bin/sh
# Curves a second for engine/ec-nf (bench/ec-nf/README.md).
set -e
cd "$(dirname "$0")/../../engine"
cargo run --release -q -p sagebrush-ec-nf --example ec_nf_bench -- "${1:-100000}"
