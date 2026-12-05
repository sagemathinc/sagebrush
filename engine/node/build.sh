#!/bin/sh
# Builds the native addon into this directory: require("./engine/node").
set -e
cd "$(dirname "$0")"
cargo build --release -p sagebrush-node
# (the library is .dylib on macOS, .so on Linux)
lib=../target/release/libsagebrush_node.dylib
[ -f "$lib" ] || lib=../target/release/libsagebrush_node.so
cp "$lib" sagebrush.node
echo "built $(pwd)/sagebrush.node"
