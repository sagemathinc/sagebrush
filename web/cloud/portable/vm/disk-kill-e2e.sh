#!/bin/bash
# A server killed while writing, on a disk that really fails: a file system of its own on a device-mapper device whose
# sectors can be made to refuse writes.  Run as a sudoer, on a throwaway VM only (Ubuntu 24.04), with a release's folder:
#   ./disk-kill-e2e.sh /opt/sagebrush/current
# The unit cases are in test/disk-gate.ts; here the failure is the kernel's.  A manual test, as e2e.sh is.  Prints
# ok/FAIL lines, and exits 1 if any failed.
set -uo pipefail
B=$(realpath "$1")/bin/sagebrush-server W=$(mktemp -d) n=0 bad=0 P=""
ok() { n=$((n+1)); if [ "$1" = 0 ]; then echo "ok   $2"; else bad=$((bad+1)); echo "FAIL $2"; tail -n 6 "$W/log" | cut -c1-400; fi; }
sudo modprobe dm-flakey 2> /dev/null || { sudo apt-get install -y "linux-modules-extra-$(uname -r)" > /dev/null 2>&1; sudo modprobe dm-flakey || exit 2; }
truncate -s 1G "$W/img"; L=$(sudo losetup -f --show "$W/img") N=sbkill$$; S=$(sudo blockdev --getsz "$L")
table() { sudo dmsetup suspend --noflush --nolockfs $N; sudo dmsetup load $N; sudo dmsetup resume $N; }
healthy() { echo "0 $S linear $L 0" | table; }
echo "0 $S linear $L 0" | sudo dmsetup create $N; sudo mkfs.ext4 -q "/dev/mapper/$N"; mkdir "$W/m"
mnt() { sudo mount "/dev/mapper/$N" "$W/m"; }
trap '[ -z "$P" ] || kill -9 $P 2> /dev/null; sudo umount "$W/m" 2> /dev/null; sudo dmsetup remove $N; sudo losetup -d "$L"; rm -rf "$W"' EXIT
mnt; sudo chown "$(id -u)" "$W/m"; D=$W/m/site
U=http://127.0.0.1:8991; "$B" init --data "$D" --public-url $U --files-url http://localhost:8992 --admin-email admin@example.org --listen 127.0.0.1:8991 --listen-files 127.0.0.1:8992 > "$W/log" 2>&1; ok $? "a site on the test disk"
start() { : > "$W/log"; "$B" serve --data "$D" > "$W/log" 2>&1 & P=$!; for _ in $(seq 100); do grep -q Serving "$W/log" && return 0; kill -0 $P 2> /dev/null || { wait $P; P=""; return 1; }; sleep 0.1; done; return 1; }
armed() { curl -s -o /dev/null $U/api/share/me; grep -q '"armed"' "$D/state/disk-state.json"; }
killed() { [ -n "$P" ] || return 0; kill -9 $P; wait $P 2> /dev/null; P=""; }
# a reboot, as near as this machine gives one: the file system mounted anew, so nothing is in the cache; and what a server in
# a new boot does before it serves (the boot's id can't be changed here)
rebooted() { sudo umount "$W/m"; mnt; "$B" integrity --data "$D" > "$W/log" 2>&1 && sed -i -E 's/"(armed|poisoned)"/"clean"/' "$D/state/disk-state.json"; }
state() { grep -q "\"$1\"" "$D/state/disk-state.json"; }

start && armed; ok $? "serving, the record armed"
killed; start && grep -q "are on the disk as written, and every database passed" "$W/log"; ok $? "killed: the next start compares the disk, checks, and serves"

# one lost write: a database's sectors refuse it, the writer hears of it and is killed before it can say so
armed; killed; F=$D/data/share.sqlite; [ -f "$F" ] || F=$(find "$D" -name share.sqlite | head -1)
at=$(sudo filefrag -b512 -v "$F" | awk '$1=="0:"{gsub(/\./," ",$4); print $4+0; exit}')
printf "0 $at linear $L 0\n$at 8 flakey $L $at 0 60 1 error_writes\n$((at+8)) $((S-at-8)) linear $L $((at+8))\n" | table
python3 - "$F" <<'P'
import errno, os, signal, sys
fd = os.open(sys.argv[1], os.O_RDWR); b = os.pread(fd, 1, 60)[0]; os.pwrite(fd, bytes([b ^ 1]), 60)  # (the header's user version)
try: os.fsync(fd); print("fsync ok")
except OSError as e: print("fsync:", errno.errorcode[e.errno], flush=True)
os.kill(os.getpid(), signal.SIGKILL)
P
healthy; "$B" integrity --data "$D" | grep -q '"problems":\[\]'; ok $? "the disk works again; a check alone, in the same boot, finds nothing"
! start && grep -q "the disk lost a write" "$W/log" && grep -q "reboot it" "$W/log" && state poisoned; ok $? "the start compares, finds the lost write, refuses, and records it"
! start && ! grep -q Comparing "$W/log"; ok $? "the next start in this boot is refused at once"

# the disk gone while it serves: the server can't even record it, and kills itself
rebooted && start; ok $? "read from the disk again, all is well: it serves"
armed; echo "0 $S flakey $L 0 0 60 1 error_writes" | table
for _ in $(seq 60); do curl -s -o /dev/null -X POST -H "origin: $U" -d 'email=a@example.org&password=x' $U/auth/login; kill -0 $P 2> /dev/null || break; sleep 0.2; done
! kill -0 $P 2> /dev/null || [ "$(curl -s -o /dev/null -w '%{http_code}' $U/api/share/me)" = 503 ]; ok $? "no write works any more: the server stops serving"
kill -9 $P 2> /dev/null; wait $P 2> /dev/null; P=""; ! start; ok $? "started again on that disk: refused"
healthy; ! start; ok $? "the disk works again, the file system not yet: refused"
# only the journal's sectors fail: the file system stops taking writes, while everything reads as it should
rebooted && start && armed; ok $? "after a reboot: checked, serving"
read -r j k < <(sudo debugfs -R 'stat <8>' "/dev/mapper/$N" 2> /dev/null | grep -oE '\(0-[0-9]+\):[0-9]+-[0-9]+' | head -1 | sed -E 's/.*:([0-9]+)-([0-9]+)/\1 \2/'); j=$((j*8)) k=$(((k+1)*8))
printf "0 $j linear $L 0\n$j $((k-j)) flakey $L $j 0 60 1 error_writes\n$k $((S-k)) linear $L $k\n" | table
touch "$W/m/x" 2> /dev/null; sync -f "$W/m" 2> /dev/null; sleep 1; kill -9 $P 2> /dev/null; wait $P 2> /dev/null; P=""; healthy
! touch "$W/m/y" 2> /dev/null; ok $? "(the journal has stopped: the file system is read-only)"
! start && grep -q "EROFS" "$W/log" && ! grep -q "at serve" "$W/log"; ok $? "a start there: refused, nothing can be written"
rebooted && start && armed; ok $? "after a reboot: checked, serving"
killed; start; ok $? "and killed there: compared, checked, serving by itself"
kill $P; wait $P; P=""; state clean; ok $? "stopped: clean"
# an ext4 made without a journal: nothing stops it after a failed write of a folder, so it isn't believed
sudo umount "$W/m"; healthy; sudo mkfs.ext4 -qF -O ^has_journal "/dev/mapper/$N"; mnt; sudo chown "$(id -u)" "$W/m"
"$B" init --data "$D" --public-url $U --files-url http://localhost:8992 --admin-email admin@example.org --listen 127.0.0.1:8991 --listen-files 127.0.0.1:8992 > "$W/log" 2>&1; start && armed; ok $? "a site on an ext4 without a journal"
kill -9 $P; wait $P 2> /dev/null; P=""; ! start && grep -q "whose own journal isn't found" "$W/log"; ok $? "killed there: refused until a reboot, and says why"
echo "$((n-bad)) of $n ok"; [ $bad = 0 ]
