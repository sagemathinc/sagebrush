#!/bin/bash
# A worker's first boot (pretest-boot.service, before ssh.service): a fresh host key, the controller's per-VM public key
# for `pretest` (restricted to the forced command), and the host key published as the guest attribute
# pretest/hostkey, which the controller pins before it ever connects (SEC C3). Runs as root, before any PR code can run
# (the PR uid's traffic to the metadata server is dropped anyway: rules.v4). Fails closed: on any error sshd never
# starts, and the controller's ready() times out and deletes the VM.
set -euo pipefail
umask 077
MD=http://169.254.169.254/computeMetadata/v1/instance
H=(-fsS --max-time 10 -H 'Metadata-Flavor: Google')

# (the image holds no host keys: a fresh pair per VM)
rm -f /etc/ssh/ssh_host_*
ssh-keygen -q -t ed25519 -N '' -C '' -f /etc/ssh/ssh_host_ed25519_key

pub=$(curl "${H[@]}" "$MD/attributes/pretest-ssh")
[[ "$pub" =~ ^ssh-ed25519\ [A-Za-z0-9+/]{68}$ ]] || { echo "pretest-boot: no valid pretest-ssh key" >&2; exit 1; }
install -d -o root -g pretest -m 0750 /etc/ssh/pretest
printf 'restrict,command="/opt/pretest/ssh-entry.py" %s\n' "$pub" > /etc/ssh/pretest/authorized_keys
chown root:pretest /etc/ssh/pretest/authorized_keys
chmod 0640 /etc/ssh/pretest/authorized_keys

# (the resolver ready before the controller is told the VM is: the controller checks the rules and starts the run as
#  soon as the host key is published, and on Dec 7 a resolver not yet settled failed both, check-rules' resolver items
#  and the run's fetch ("Could not resolve host"). Three gates, all of them, waited for at most 90 s: resolv.conf is
#  resolved's stub, every link and global DNS server is one of the public resolvers bake.sh set (never the metadata
#  address), and github.com resolves. Otherwise no host key is published, so the controller's ready() times out and
#  the VM is replaced: fail closed. Which gate failed goes to the console only. check-rules.sh still checks the same
#  resolver conditions, unchanged, before every run: this waits, it doesn't replace that check. The 90 s is a wall
#  deadline shared by the sleeps and every query: each query is cut off at 5 s and at the deadline, whichever is first,
#  so a stalled resolver can't hold the wait open)
gate=""
deadline=$(( $(date +%s) + 90 ))
# (a query's time limit: 5 s, or what's left before the deadline; none left counts as a failed gate)
limit() { local left=$(( deadline - $(date +%s) )); [ "$left" -gt 0 ] || return 1; [ "$left" -lt 5 ] && echo "$left" || echo 5; }
dns_ready() {
  local t
  grep -q '^nameserver 127.0.0.53$' /etc/resolv.conf || { gate="resolv.conf isn't the stub"; return 1; }
  local servers
  t=$(limit) || { gate="the 90 s ran out"; return 1; }
  servers=$(timeout "$t" resolvectl dns 2>/dev/null | sed 's/^[^:]*://' | tr ' ' '\n' | grep -v '^$' || true)
  [ -n "$servers" ] || { gate="no DNS server yet"; return 1; }
  if printf '%s\n' "$servers" | grep -qvE '^(1\.1\.1\.1|8\.8\.8\.8)$'; then gate="a DNS server other than the public resolvers"; return 1; fi
  t=$(limit) || { gate="the 90 s ran out"; return 1; }
  timeout "$t" getent hosts github.com >/dev/null || { gate="github.com doesn't resolve"; return 1; }
}
ready=0
while [ "$(date +%s)" -lt "$deadline" ]; do
  if dns_ready; then ready=1; break; fi
  sleep 2
done
[ "$ready" = 1 ] || { echo "pretest-boot: the resolver wasn't ready in 90 s ($gate): no host key" >&2; exit 1; }

# (and the full rule check, check-rules.sh itself, the same one the controller runs before every run, passing here
#  before the host key is published: the controller's check then finds a settled worker. Within the same 90 s; a
#  check that hasn't passed by then publishes no host key, so the VM is replaced: fail closed, never a softer check.
#  The console says when it passed and which checks failed first (check-rules.sh's fixed names), so a late step shows:
#  the security review, Dec 8)
first="" t0=$(date +%s) passed=0
while [ "$(date +%s)" -lt "$deadline" ]; do
  # (each run bounded by what's left of the 90 s, and a pass counts only if it ended before the deadline (Codex on #6509))
  left=$(( deadline - $(date +%s) ))
  [ "$left" -gt 0 ] || break
  # (its output to a file, not a pipe: a child the check left behind can't hold the wait open past the deadline)
  if timeout -k 2 "$left" /opt/pretest/check-rules.sh > /run/pretest-check.out 2>&1 && [ "$(date +%s)" -lt "$deadline" ]; then passed=1; break; fi
  [ -n "$first" ] || first=$(tr '\n' ';' < /run/pretest-check.out | cut -c1-300)
  # (the pause between tries, never past the deadline)
  left=$(( deadline - $(date +%s) )); [ "$left" -gt 0 ] && sleep $(( left < 2 ? left : 2 ))
done
[ "$passed" = 1 ] || { echo "pretest-boot: check-rules didn't pass in 90 s (${first:-no output}): no host key" >&2; exit 1; }
echo "pretest-boot: check-rules passed after $(( $(date +%s) - t0 )) s${first:+ (failing first: $first)}"

hk=$(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)
curl "${H[@]}" -X PUT --data "$hk" "$MD/guest-attributes/pretest/hostkey" >/dev/null
echo "pretest-boot: ready"
