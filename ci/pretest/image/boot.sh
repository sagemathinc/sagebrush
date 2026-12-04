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

hk=$(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)
curl "${H[@]}" -X PUT --data "$hk" "$MD/guest-attributes/pretest/hostkey" >/dev/null
echo "pretest-boot: ready"
