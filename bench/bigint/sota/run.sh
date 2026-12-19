#!/bin/bash
# Big-integer mul and sqr at 2^17..2^23 bits (and 1.25, 1.5, 1.75 x 2^k): the engine's route, its NTT and dashu
# (engine/bigint/examples/sota_mul.rs) against GMP (gmpy2), the python-flint wheel and FLINT built from its release
# tarball with fft_small (flint_mul.c), each on one pinned core. Run it on a spot VM from the repository root, not on a
# shared machine: about 30 minutes on 4 vCPUs, most of it building FLINT. Needs apt (libgmp-dev, libmpfr-dev),
# Rust and Python 3. Writes results/<date>/<name>.tsv.
set -eu
name=${1:-$(hostname)}
here=$(cd "$(dirname "$0")" && pwd)
out=$here/results/$(date -u +%F); mkdir -p "$out"
work=$(mktemp -d)
sudo DEBIAN_FRONTEND=noninteractive apt-get -qq install -y libgmp-dev libmpfr-dev build-essential m4 > /dev/null
# (FLINT as a black box: the latest release tarball, ./configure --enable-avx2, which uses its fft_small module)
tag=$(curl -fsSL https://api.github.com/repos/flintlib/flint/releases/latest | python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])')
curl -fsSL -o "$work/flint.tgz" "https://github.com/flintlib/flint/releases/download/$tag/flint-${tag#v}.tar.gz"
tar xzf "$work/flint.tgz" -C "$work"
(cd "$work/flint-${tag#v}" && ./configure --prefix="$work/fl" --enable-avx2 --disable-static > "$work/configure.log" && make -j"$(nproc)" > /dev/null && make install > /dev/null)
grep -q "can use FLINT's fft_small module... yes" "$work/configure.log" || echo "warning: FLINT built without fft_small" >&2
gcc -O2 -o "$work/flint_mul" "$here/flint_mul.c" -I"$work/fl/include" -L"$work/fl/lib" -Wl,-rpath,"$work/fl/lib" -lflint -lmpfr -lgmp
python3 -m venv "$work/venv" && "$work/venv/bin/pip" -q install gmpy2 python-flint
(cd engine && cargo build --release -q -p sagebrush-bigint --example sota_mul)
taskset -c 1 engine/target/release/examples/sota_mul > "$work/rust.tsv" 2> "$work/rust.err"
taskset -c 1 "$work/venv/bin/python" -I "$here/ref.py" > "$work/ref.tsv" 2> "$work/ref.err"
taskset -c 1 "$work/flint_mul" > "$work/flint.tsv"
# (the three harnesses' rows must agree on size and operation, in order, before they are merged side by side)
key() { grep -v '^#' "$1" | tail -n +2 | cut -f1,2; }
if ! cmp -s <(key "$work/rust.tsv") <(key "$work/ref.tsv") || ! cmp -s <(key "$work/rust.tsv") <(key "$work/flint.tsv"); then
  echo "the harnesses' rows disagree (bits, op): not merged; see $work" >&2
  exit 1
fi
{
  echo "# $(lscpu | sed -n 's/^Model name: *//p'), one pinned core; $(git rev-parse --short=8 HEAD), $(rustc --version | cut -d' ' -f1-2); $(cat "$work/ref.err"); $(head -1 "$work/flint.tsv" | sed 's/^# //')"
  echo -e "bits\top\tengine_ms\tntt_ms\tdashu_ms\tgmpy2_ms\tflint_wheel_ms\tflint36_ms\tgmp_c_ms"
  paste "$work/rust.tsv" "$work/ref.tsv" <(grep -v '^#' "$work/flint.tsv") | tail -n +2 | cut -f1-5,8,9,12,13
} > "$out/$name.tsv"
echo "$out/$name.tsv"
