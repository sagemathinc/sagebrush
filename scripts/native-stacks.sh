#!/bin/sh
# The native stacks of processes that died by a signal, from their core dumps. scripts/native-ci.sh sources this file:
# a crash that comes once in hundreds of runs must say where it was the first time it comes (#24523).
#   stacks_on DIR ADDON   from now on this shell's children leave their core dumps in DIR. Only on GitHub's Linux
#                         runners: where core dumps go is a setting of the whole machine, so nobody's own is changed.
#   stacks_print          print, then remove, those that came since: the signal, the command, every thread's stack.
# Neither ever fails its caller: without root, gdb or a core dump, a crash is reported as it was before.
STACKS_DIR=""
STACKS_LINES=400 # (at most so many lines of a core dump's stacks,)
STACKS_MOST=3    # (and so many core dumps shown each time: a build that always crashes mustn't flood the log)

stacks_on() {
  [ "${GITHUB_ACTIONS:-}" = true ] && [ "$(uname -s)" = Linux ] || return 0
  if mkdir -p "$1" && sudo -n sysctl -qw "kernel.core_pattern=$1/core.%p" kernel.core_uses_pid=0 && ulimit -c unlimited; then
    STACKS_DIR=$1
    STACKS_ADDON=$2
  else
    echo "native stacks: core dumps can't be kept here, so a crash is reported without its stack"
  fi
}

# One core dump: the thread that crashed first, with its registers and the instruction, then all of them. The runtime
# loads the addon through /proc/self/fd/<n> (src/runtime/native-load.ts), a name gdb can't open afterwards, and its
# functions would be bare addresses: gdb gets the addon's file at the address the core dump's table of files has it.
stacks_of() {
  stacks_core=$1
  stacks_base=$(gdb -nx -batch -ex "core-file $stacks_core" -ex 'info proc mappings' 2> /dev/null | awk -v f="/${STACKS_ADDON##*/}" 'length($NF) >= length(f) && substr($NF, length($NF) - length(f) + 1) == f { print $1; exit }')
  # (V8's compiled code has no unwind tables, so gdb stops at its first frame; it does keep frame pointers: the return
  #  addresses along them, with the names of the native ones)
  printf '%s\n' 'set $at = $rbp' 'set $i = 0' 'while $i < 60 && $at != 0' '  x/a $at + 8' '  set $at = *(unsigned long *)$at' '  set $i = $i + 1' end > "$STACKS_DIR/frames.gdb"
  set -- -ex 'bt 60' -ex 'echo return addresses along the frame pointers:\n' -x "$STACKS_DIR/frames.gdb" -ex 'info registers' -ex 'x/6i $pc' -ex 'info threads' -ex 'thread apply all bt 25'
  [ -z "$stacks_base" ] || set -- -ex "add-symbol-file $STACKS_ADDON -o $stacks_base" "$@"
  timeout 300 gdb -nx -batch -ex 'set pagination off' -ex 'set confirm off' -ex 'set print frame-arguments none' \
    -ex "file $(command -v node)" -ex "core-file $stacks_core" "$@" | cut -c1-300
}

stacks_print() {
  [ -n "$STACKS_DIR" ] || return 0
  stacks_n=0
  for stacks_file in "$STACKS_DIR"/core.*; do
    [ -f "$stacks_file" ] || continue
    stacks_n=$((stacks_n + 1))
    if [ "$stacks_n" -le "$STACKS_MOST" ]; then
      # (gdb isn't on the runners' image: fetched at the first crash only)
      command -v gdb > /dev/null || { sudo -n apt-get update -qq && sudo -n apt-get install -y -qq gdb; } > /dev/null 2>&1 || true
      echo "=== native stacks: process ${stacks_file##*.} ==="
      if command -v gdb > /dev/null; then stacks_of "$stacks_file" 2>&1 | head -n "$STACKS_LINES" || true
      else echo "native stacks: it left a core dump, but gdb couldn't be installed to read it"; fi
    fi
    rm -f "$stacks_file" "$STACKS_DIR/frames.gdb"
  done
  [ "$stacks_n" -le "$STACKS_MOST" ] || echo "native stacks: $((stacks_n - STACKS_MOST)) more core dumps not shown"
}
