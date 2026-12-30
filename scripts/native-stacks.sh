#!/bin/sh
# The native stacks of processes that died by a signal, from their core dumps. scripts/native-ci.sh sources this file:
# a crash that comes once in hundreds of runs must say where it was the first time it comes (#24523).
#   stacks_on DIR ADDON   from now on this shell's children leave their core dumps in DIR. Only on the Linux machines
#                         GitHub hosts, new for each job: where core dumps go is a setting of the whole machine, so
#                         nobody's own is changed, a self-hosted runner's included.
#   stacks_print          print, then remove, those that came since: the signal, the command, every thread's stack.
#                         stacks_on has it run once more as the shell exits, so a command that ends the script is seen.
# With STACKS_KEEP=DIR2 in the environment (ci.yml keeps DIR2 as an artifact) every crash's stacks are also written there,
# one file each, those too that the log doesn't show. Text only: a core dump holds the process's memory, so none is kept.
# Neither ever fails its caller or changes its exit status: without root, gdb or a core dump, a crash is reported as it
# was before.
STACKS_DIR=""
STACKS_LINES=400 # (at most so many lines of a core dump's stacks,)
STACKS_TIME=60   # (seconds for each gdb, killed 10 later if it hasn't ended: one that waits on a file ignores the first signal; it takes under 1 s)
STACKS_KILL=10
STACKS_MOST=3    # (and so many core dumps shown each time: a build that always crashes mustn't flood the log)
STACKS_FILE=5000 # (at most so many lines in a file of STACKS_KEEP,)
STACKS_LEFT=300  # (and seconds for every crash of a job together, so that neither hundreds of them nor gdbs that hang run
                 #  it into its time limit before it has said what failed and its files are kept)

stacks_on() {
  [ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] && [ "$(uname -s)" = Linux ] || return 0
  if mkdir -p "$1" && sudo -n sysctl -qw "kernel.core_pattern=$1/core.%p" kernel.core_uses_pid=0 && ulimit -c unlimited; then
    STACKS_DIR=$1
    STACKS_ADDON=$2
    trap 'stacks_status=$?; stacks_print || true; exit "$stacks_status"' EXIT
  else
    echo "native stacks: core dumps can't be kept here, so a crash is reported without its stack"
  fi
}

# One core dump, of whatever program left it (the job runs Python too): its own executable, by the name it was started
# with, or none, never another's, whose names would be wrong. The thread that crashed first, with its registers and the instruction, then all of them. The runtime
# loads the addon through /proc/self/fd/<n> (src/runtime/native-load.ts), a name gdb can't open afterwards, and its
# functions would be bare addresses: gdb gets the addon's file at the address the core dump's table of files has it.
stacks_gdb() {
  stacks_t=$((STACKS_END - $(date +%s)))
  [ "$stacks_t" -gt 0 ] || { echo "native stacks: no time left for its stack"; return 0; }
  [ "$stacks_t" -le "$STACKS_TIME" ] || stacks_t=$STACKS_TIME
  timeout -k "$STACKS_KILL" "$stacks_t" gdb -nx -batch "$@"
}
stacks_of() {
  stacks_core=$1
  # (in gdb that name is one of gdb's own open files, whichever has the number: at best not the addon, at worst a pipe it
  #  waits on forever.  So gdb finds libraries under a directory with everything in it but /proc and
  #  /dev, whose /dev/fd is the same)
  mkdir -p "$STACKS_DIR/root"
  for stacks_dir in /*; do case $stacks_dir in /proc | /dev) ;; *) ln -sfn "$stacks_dir" "$STACKS_DIR/root$stacks_dir" ;; esac; done
  stacks_base=$(stacks_gdb -ex "set sysroot $STACKS_DIR/root" -ex "core-file $stacks_core" -ex 'info proc mappings' 2> /dev/null | awk -v f="/${STACKS_ADDON##*/}" 'length($NF) >= length(f) && substr($NF, length($NF) - length(f) + 1) == f { print $1; exit }')
  stacks_exe=$(stacks_gdb -ex "set sysroot $STACKS_DIR/root" -ex "core-file $stacks_core" -ex 'info auxv' 2> /dev/null | sed -n 's/^[0-9]* *AT_EXECFN .*"\(.*\)"$/\1/p')
  # (V8's compiled code has no unwind tables, so gdb stops at its first frame; it does keep frame pointers: the return
  #  addresses along them, with the names of the native ones)
  printf '%s\n' 'set $at = $rbp' 'set $i = 0' 'while $i < 60 && $at != 0' '  x/a $at + 8' '  set $at = *(unsigned long *)$at' '  set $i = $i + 1' end > "$STACKS_DIR/frames.gdb"
  set -- -ex 'bt 60' -ex 'echo return addresses along the frame pointers:\n' -x "$STACKS_DIR/frames.gdb" -ex 'info registers' -ex 'x/6i $pc' -ex 'info threads' -ex 'thread apply all bt 25'
  [ -z "$stacks_base" ] || set -- -ex "add-symbol-file $STACKS_ADDON -o $stacks_base" "$@"
  set -- -ex "core-file $stacks_core" "$@"
  if [ -f "$stacks_exe" ]; then set -- -ex "file $stacks_exe" "$@"; else echo "native stacks: its program isn't known (${stacks_exe:-no name}), so its own functions have no names"; fi
  stacks_gdb -ex "set sysroot $STACKS_DIR/root" -ex 'set pagination off' -ex 'set confirm off' -ex 'set print frame-arguments none' "$@" | cut -c1-300
  rm -rf "$STACKS_DIR/root" # (links only)
}

# One core dump's stacks, all of them to its file if they are kept, and the first LINES to the log. The log doesn't depend on
# the file: tee goes on when it can't write (a full disk), and its reader takes everything, so it never stops early.
stacks_text() { # CORE LINES
  stacks_to=/dev/null
  [ -z "${STACKS_KEEP:-}" ] || ! mkdir -p "$STACKS_KEEP" 2> /dev/null || stacks_to="$STACKS_KEEP/stacks-${1##*.}.txt"
  stacks_of "$1" 2>&1 | head -n "$STACKS_FILE" | { tee "$stacks_to" 2> /dev/null || true; } | awk -v n="$2" 'NR <= n'
}

stacks_print() {
  [ -n "$STACKS_DIR" ] || return 0
  stacks_n=0 stacks_kept=0
  for stacks_file in "$STACKS_DIR"/core.*; do
    [ -f "$stacks_file" ] || continue
    stacks_n=$((stacks_n + 1))
    STACKS_END=$(($(date +%s) + STACKS_LEFT))
    if [ "$stacks_n" -le "$STACKS_MOST" ]; then
      # (gdb isn't on the runners' image: fetched at the first crash only)
      command -v gdb > /dev/null || { sudo -n timeout -k 10 60 apt-get update -qq && sudo -n timeout -k 10 60 apt-get install -y -qq gdb; } > /dev/null 2>&1 || true
      echo "=== native stacks: process ${stacks_file##*.} ==="
      if command -v gdb > /dev/null; then stacks_text "$stacks_file" "$STACKS_LINES" || true
      else echo "native stacks: it left a core dump, but gdb couldn't be installed to read it"; fi
    elif [ -n "${STACKS_KEEP:-}" ] && [ "$STACKS_LEFT" -gt 0 ] && command -v gdb > /dev/null; then
      stacks_text "$stacks_file" 0 || true
      [ ! -s "$STACKS_KEEP/stacks-${stacks_file##*.}.txt" ] || stacks_kept=$((stacks_kept + 1))
    fi
    STACKS_LEFT=$((STACKS_END - $(date +%s)))
    rm -f "$stacks_file" "$STACKS_DIR/frames.gdb" 2> /dev/null || {
      echo "native stacks: a core dump can't be removed, so no more are shown"
      STACKS_DIR=""
      return 0
    }
  done
  [ "$stacks_n" -le "$STACKS_MOST" ] || echo "native stacks: $((stacks_n - STACKS_MOST)) more core dumps not shown${STACKS_KEEP:+ ($stacks_kept of them written to files)}"
}
