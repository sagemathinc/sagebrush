#!/bin/bash
# bounded.sh: the command's own exit code and output; a line now and then; a hang is cut, said, and leaves nothing behind.
#   bash app/selftest/test-bounded.sh
cd "$(dirname "$0")" || exit 1
fails=0
ok() { if [ "$1" = 0 ]; then echo "ok   $2"; else echo "FAIL $2"; fails=$((fails + 1)); fi; }
out=$(bash bounded.sh 20 bash -c 'echo said; exit 7'); code=$?
[ $code = 7 ] && grep -qx said <<<"$out"; ok $? "a command that ends: its exit code and its words"
bash bounded.sh 20 true >/dev/null; ok $? "a command that passes: 0"
out=$(BOUNDED_EVERY=1 bash bounded.sh 20 sleep 3)
[ "$(grep -c '^\[bounded\] [0-9]* s: [0-9]* MB of memory free, [0-9]* MB of disk, load ' <<<"$out")" -ge 2 ]; ok $? "the machine's state, now and then"
mark=$((900000 + RANDOM))
out=$(bash bounded.sh 2 bash -c "trap '' TERM; sleep $mark & echo begun; wait; wait"); code=$?
[ $code = 124 ] && grep -qx begun <<<"$out" && grep -q '^FAIL \[bounded\] not ended after 2 s' <<<"$out" && grep -q "sleep $mark" <<<"$out"; ok $? "a hang: cut, exit 124, and what ran is named"
sleep 1
! ps -eo args= | grep -qx "sleep $mark"; ok $? "…and nothing of it is left"
bash bounded.sh 5 2>/dev/null; [ $? = 2 ]; ok $? "no command: refused"
[ $fails = 0 ] && echo "ok: bounded.sh" || { echo "$fails FAILED"; exit 1; }
