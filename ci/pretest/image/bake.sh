#!/bin/bash
# The worker image's bake (pretest design §2 C1 and §4), run as root by the builder VM's startup script (build.sh). The
# builder never runs PR code: it checks out master at WORKER_SHA (a commit on master, or for step 1 the worker PR's head)
# and warms the caches from it. Every download is pinned and checked against its publisher's sha256. The result:
#   - the PR uid `pr` (2000): no sudo, no login, owning its toolchains (ci.yml's steps install into them) and the warm
#     clone /var/lib/pretest/repo;
#   - the SSH user `pretest`: a forced command only (ssh-entry.py), and exactly two sudoers lines;
#   - the metadata server dropped for pr (rules.v4, rules.v6), a resolver that never asks it, and the guest agent's
#     account and host-key management off (boot.sh does both, before sshd);
#   - build-check.sh run as pr, and the image refused unless it passes.
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
umask 022

MD=http://169.254.169.254/computeMetadata/v1/instance
attr() { curl -fsS -H 'Metadata-Flavor: Google' "$MD/attributes/$1"; }
WORKER_SHA=$(attr pretest-worker-sha)
[[ "$WORKER_SHA" =~ ^[0-9a-f]{40}$ ]]
REPO=https://github.com/sagemathinc/sagebrush

# ---- pinned versions (ci.yml's own pins where it has them) ----------------------------------------------------------
NODE_VERSION=24.22.3          # ci.yml node-version
NODE_SHA256=4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb  # node-v24.22.3-linux-x64.tar.xz, pinned
PNPM_VERSION=11.29.0          # pnpm/action-setup version 11: its newest 11.x, Dec 4 2026
BUN_VERSION=1.4.4             # ci.yml bun-version
DENO_VERSION=2.9.10           # setup-deno v2.0.5's default (v2.x): its newest, Dec 22 2026
PYTHON_VERSION=3.14.10        # ci.yml python-version
UV_VERSION=0.13.12            # installs that CPython (uv checks each download against its built-in sha256)
RUST_TOOLCHAIN=1.99.1         # engine/rust-toolchain.toml
NEXTEST_VERSION=0.9.152       # ci.yml's "install cargo-nextest" v (test-pretest.mjs checks the two agree)
NEXTEST_SHA256=d039b43c3e0958441b6ad0a39c8884d018b3d2e8fb9928f209074b1100b5e17a  # its Linux/x86_64 sum there
PLAYWRIGHT_VERSION=1.57.0     # ci.yml PLAYWRIGHT_VERSION
# (CI's runner image has Google Chrome stable as google-chrome, and a Chromium as chromium: the web tests start
#  CHROME, or chromium when it isn't set, and ci.yml sets CHROME=google-chrome for some jobs. The deb is pinned by
#  version and by its sha256 from Google's apt index (Packages, Dec 8 2026); a re-bake after Google drops this version
#  from its pool fails at the download, never takes another)
CHROME_DEB_VERSION=158.0.8127.107-1
CHROME_DEB_SHA256=fad824640cf22c30d0107952e4fa725da307e249e3401ffce67106e9229d6c78

fetch() { # url, sha256 file url (its first field for this file), dest
  curl -fsSL --retry 3 -o "$3" "$1"
  want=$(curl -fsSL --retry 3 "$2" | awk -v f="$(basename "$1")" '{n = $2; sub(/^\*/, "", n); sub(/^\.\//, "", n)} n == f || NF == 1 {print $1; exit}')
  [[ "$want" =~ ^[0-9a-f]{64}$ ]]
  echo "$want  $3" | sha256sum -c -
}

# ---- packages -------------------------------------------------------------------------------------------------------
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential git curl ca-certificates jq unzip xz-utils zstd pkg-config \
  libssl-dev python3 sudo iptables netfilter-persistent iptables-persistent systemd-resolved dnsutils rsync file \
  fonts-liberation fonts-dejavu xvfb
apt-get purge -y -qq docker.io docker-ce containerd 2>/dev/null || true

# ---- users ----------------------------------------------------------------------------------------------------------
id pr >/dev/null 2>&1 || useradd -m -u 2000 -U -s /bin/bash pr
id pretest >/dev/null 2>&1 || useradd -m -u 2001 -U -s /bin/sh pretest
passwd -l pr; passwd -l pretest
for g in sudo adm docker google-sudoers lxd; do gpasswd -d pr "$g" 2>/dev/null || true; gpasswd -d pretest "$g" 2>/dev/null || true; done
cat > /etc/sudoers.d/pretest <<'S'
pretest ALL=(pr) NOPASSWD: /usr/bin/node /opt/pretest/worker-run.mjs *
pretest ALL=(root) NOPASSWD: /opt/pretest/check-rules.sh
Defaults:pretest !requiretty, env_reset, secure_path="/usr/local/bin:/usr/bin:/bin"
S
chmod 0440 /etc/sudoers.d/pretest
visudo -cf /etc/sudoers.d/pretest
rm -f /etc/sudoers.d/90-cloud-init-users /etc/sudoers.d/google_sudoers

# ---- the guest agent: no account management, no OS Login, no host keys of its own (boot.sh makes them) ---------------
mkdir -p /etc/default
cat > /etc/default/instance_configs.cfg <<'C'
[Accounts]
deprovision_remove = true
[Daemons]
accounts_daemon = false
clock_skew_daemon = true
network_daemon = true
[InstanceSetup]
set_host_keys = false
set_boto_config = false
[MetadataScripts]
startup = true
shutdown = false
[OSLogin]
cert_authentication = false
C

# ---- the network: rules for pr, and a resolver that never asks the metadata server ------------------------------------
install -m 0644 /opt/pretest/src/rules.v4 /etc/iptables/rules.v4
install -m 0644 /opt/pretest/src/rules.v6 /etc/iptables/rules.v6
systemctl enable netfilter-persistent
netfilter-persistent reload
mkdir -p /etc/systemd/resolved.conf.d /etc/systemd/network /etc/dhcp/dhclient-enter-hooks.d
cat > /etc/systemd/resolved.conf <<'R'
[Resolve]
DNS=1.1.1.1 8.8.8.8
FallbackDNS=
Domains=~.
DNSStubListener=yes
R
# (the DHCP lease's name server is the metadata address: ignored by networkd and by dhclient, whichever the image uses)
# (networkd reads a .network file's drop-ins only from <file>.network.d/: one for every .network file it has, under
#  /etc so it holds across boots, whichever generator (netplan, the image's own) writes the file itself)
for f in /etc/systemd/network/*.network /run/systemd/network/*.network /usr/lib/systemd/network/*.network; do
  [ -e "$f" ] || continue
  d="/etc/systemd/network/$(basename "$f").d"
  mkdir -p "$d" && printf '[DHCPv4]\nUseDNS=false\n[DHCPv6]\nUseDNS=false\n[IPv6AcceptRA]\nUseDNS=false\n' > "$d/99-pretest-nodns.conf"
done
networkctl reload 2>/dev/null || true
printf 'make_resolv_conf() { :; }\n' > /etc/dhcp/dhclient-enter-hooks.d/pretest-nodns
# (and the lease's name server never reaches resolved as a link's DNS: dhclient's exit hook pushes whatever the lease
#  says, at every boot and renewal, so the lease itself is overridden with the public resolvers)
grep -q '^supersede domain-name-servers' /etc/dhcp/dhclient.conf 2>/dev/null \
  || printf 'supersede domain-name-servers 1.1.1.1, 8.8.8.8;\n' >> /etc/dhcp/dhclient.conf
# (the image's own resolved.conf.d drop-ins can add the metadata address to the global list: a drop-in that sorts
#  last resets the list (an empty DNS=) and sets only the public resolvers)
printf '[Resolve]\nDNS=\nDNS=1.1.1.1 8.8.8.8\nFallbackDNS=\nDomains=~.\n' > /etc/systemd/resolved.conf.d/zz-pretest.conf
chmod 0644 /etc/systemd/resolved.conf.d/zz-pretest.conf
grep -rl '169\.254\.169\.254' /etc/systemd/resolved.conf.d /run/systemd/resolved.conf.d /usr/lib/systemd/resolved.conf.d 2>/dev/null || true
systemctl enable systemd-resolved
systemctl restart systemd-resolved
ln -sfn /run/systemd/resolve/stub-resolv.conf /etc/resolv.conf
for n in /sys/class/net/*; do i=${n##*/}; [ "$i" = lo ] || resolvectl dns "$i" '' || true; done
# (the resolver switch proven at once: names resolve through 1.1.1.1/8.8.8.8, over this subnet's NAT, before any download)
for _ in 1 2 3 4 5 6; do getent hosts deb.debian.org >/dev/null && break; sleep 5; done
getent hosts deb.debian.org >/dev/null || { echo "BAKE: names don't resolve after the resolver switch (1.1.1.1, 8.8.8.8 over NAT)"; resolvectl status || true; exit 1; }
curl -fsS --max-time 15 -o /dev/null https://nodejs.org/dist/ || { echo "BAKE: no HTTPS egress after the resolver switch"; exit 1; }

# ---- toolchains, owned by pr ----------------------------------------------------------------------------------------
install -d -m 0755 /opt/pretest
install -d -o pr -g pr -m 0755 /opt/pretest/tools /var/lib/pretest
cd /tmp
curl -fsSL --retry 3 -o node.tar.xz "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz"
echo "$NODE_SHA256  node.tar.xz" | sha256sum -c -
tar -xJf node.tar.xz -C /usr/local --strip-components=1 && rm node.tar.xz
fetch "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/bun-linux-x64.zip" "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/SHASUMS256.txt" bun.zip
unzip -q -o bun.zip && install -m 0755 bun-linux-x64/bun /usr/local/bin/bun && rm -rf bun.zip bun-linux-x64
fetch "https://github.com/denoland/deno/releases/download/v$DENO_VERSION/deno-x86_64-unknown-linux-gnu.zip" "https://github.com/denoland/deno/releases/download/v$DENO_VERSION/deno-x86_64-unknown-linux-gnu.zip.sha256sum" deno.zip
unzip -q -o deno.zip && install -m 0755 deno /usr/local/bin/deno && rm -f deno.zip deno
fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz" "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz.sha256" uv.tgz
tar -xzf uv.tgz && install -m 0755 uv-x86_64-unknown-linux-gnu/uv /usr/local/bin/uv && rm -rf uv.tgz uv-x86_64-unknown-linux-gnu
# (cargo-nextest's release tarball, kept as is: ci.yml's "install cargo-nextest" step copies it from here when it exists
#  instead of downloading it, and checks it against the same pinned sha256 either way, so a worker's engine-rust doesn't
#  depend on reaching github.com's release assets mid-run (#9191's image-9 reds: the step's curl failed, nextest never ran))
NX=cargo-nextest-$NEXTEST_VERSION-x86_64-unknown-linux-gnu.tar.gz
curl -fsSL --retry 3 -o "$NX" "https://github.com/nextest-rs/nextest/releases/download/cargo-nextest-$NEXTEST_VERSION/$NX"
echo "$NEXTEST_SHA256  $NX" | sha256sum -c -
# (one command per line: set -e doesn't stop on a failure inside an && chain except its last (review on #12981),
#  and the installed copy is checked again, so a short or failed copy stops the bake instead of reaching every worker)
install -d -m 0755 /opt/pretest/tools/nextest
install -m 0644 "$NX" "/opt/pretest/tools/nextest/$NX"
echo "$NEXTEST_SHA256  /opt/pretest/tools/nextest/$NX" | sha256sum -c -
rm -f "$NX"
fetch "https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init" "https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init.sha256" rustup-init
chmod 0755 rustup-init

cat > /etc/profile.d/pretest.sh <<'P'
# (pr's toolchains: its own, so ci.yml's steps can install into them)
if [ "$(id -u)" = 2000 ]; then
  export RUSTUP_HOME=/opt/pretest/tools/rustup CARGO_HOME=/opt/pretest/tools/cargo
  export PNPM_HOME=/opt/pretest/tools/pnpm PLAYWRIGHT_BROWSERS_PATH=/opt/pretest/tools/ms-playwright
  export NPM_CONFIG_PREFIX=/opt/pretest/tools/npm
  export SAGEBRUSH_WASM_CACHE=/opt/pretest/tools/wasm-cache
  export PATH=/opt/pretest/tools/py/bin:/opt/pretest/tools/cargo/bin:/opt/pretest/tools/pnpm:/opt/pretest/tools/npm/bin:$PATH
fi
P
chmod 0644 /etc/profile.d/pretest.sh
# (the same, for worker-run: sudo resets the environment, so it reads these and passes them to its children)
cat > /opt/pretest/env.json <<'J'
{"RUSTUP_HOME": "/opt/pretest/tools/rustup", "CARGO_HOME": "/opt/pretest/tools/cargo", "PNPM_HOME": "/opt/pretest/tools/pnpm",
 "PLAYWRIGHT_BROWSERS_PATH": "/opt/pretest/tools/ms-playwright", "NPM_CONFIG_PREFIX": "/opt/pretest/tools/npm",
 "SAGEBRUSH_WASM_CACHE": "/opt/pretest/tools/wasm-cache",
 "PATH": "/opt/pretest/tools/py/bin:/opt/pretest/tools/cargo/bin:/opt/pretest/tools/pnpm:/opt/pretest/tools/npm/bin:/usr/local/bin:/usr/bin:/bin"}
J
chmod 0644 /opt/pretest/env.json
# (SEC E1: env.json reaches every PR job's environment, so it holds toolchain paths only: a closed set of names, each an
#  absolute path or a PATH of them, never a secret)
python3 - <<'PY'
import json, re
e = json.load(open("/opt/pretest/env.json"))
allowed = {"PATH", "RUSTUP_HOME", "CARGO_HOME", "PNPM_HOME", "PLAYWRIGHT_BROWSERS_PATH", "NPM_CONFIG_PREFIX",
           "SAGEBRUSH_WASM_CACHE"}
# (worker-run's own check: upper-case names only)
assert all(re.fullmatch(r"[A-Z_][A-Z0-9_]*", k) for k in e), sorted(e)
assert isinstance(e, dict) and set(e) <= allowed, sorted(set(e) - allowed)
path = re.compile(r"/[A-Za-z0-9._/-]*")
for k, v in e.items():
    assert isinstance(v, str), k
    assert all(path.fullmatch(x) for x in (v.split(":") if k == "PATH" else [v])), k
PY
asPr() { runuser -u pr -- bash -lc "$1"; }
asPr "/tmp/rustup-init -y --no-modify-path --profile minimal --default-toolchain $RUST_TOOLCHAIN -t wasm32-unknown-unknown -c clippy"
rm -f /tmp/rustup-init
asPr "UV_PYTHON_INSTALL_DIR=/opt/pretest/tools/python uv python install $PYTHON_VERSION \
  && UV_PYTHON_INSTALL_DIR=/opt/pretest/tools/python uv venv --seed --python $PYTHON_VERSION /opt/pretest/tools/py \
  && ln -sf python /opt/pretest/tools/py/bin/python3 && python3 -m pip install -q PyYAML"
asPr "npm i -g --no-audit --no-fund pnpm@$PNPM_VERSION"

# ---- the warm clone, at WORKER_SHA ----------------------------------------------------------------------------------
asPr "git clone -q --filter=blob:none $REPO /var/lib/pretest/repo && cd /var/lib/pretest/repo && git checkout -q --detach $WORKER_SHA"
# (worker-run and ci-local at that same commit, root-owned: pr runs them, can't change them)
install -d -m 0755 /opt/pretest
install -m 0755 /var/lib/pretest/repo/ci/pretest/worker-run.mjs /opt/pretest/worker-run.mjs
install -m 0755 /opt/pretest/src/ssh-entry.py /opt/pretest/ssh-entry.py
install -m 0755 /opt/pretest/src/check-rules.sh /opt/pretest/check-rules.sh
install -m 0755 /opt/pretest/src/boot.sh /opt/pretest/boot.sh
ln -sf /usr/local/bin/node /usr/bin/node
install -d -o pr -g pr -m 0755 /opt/pretest/tools/wasm-cache
asPr "cd /var/lib/pretest/repo && python3 -m pip install -q -r .github/requirements-ci.txt \
  && pnpm install --frozen-lockfile && npx --yes playwright@$PLAYWRIGHT_VERSION install chromium \
  && pnpm run -s build && node scripts/wasm-fetch.mjs --force \
  && (cd engine && cargo fetch --locked -q)"
# (playwright's system libraries need root: installed, not run as pr)
npx --yes "playwright@$PLAYWRIGHT_VERSION" install-deps chromium webkit firefox

# ---- the browsers on PATH, as CI's runner has them ------------------------------------------------------------------
# (google-chrome: Google Chrome stable from its pinned deb, its dependencies from Ubuntu's archive; the deb's own apt
#  source, which it adds for updates, removed, so nothing installs a newer one. chromium: Playwright's Chromium, the
#  build playwright installed above, linked root-owned under /usr/local/bin)
curl -fsSL --retry 3 -o /tmp/chrome.deb "https://dl.google.com/linux/chrome/deb/pool/main/g/google-chrome-stable/google-chrome-stable_${CHROME_DEB_VERSION}_amd64.deb"
echo "$CHROME_DEB_SHA256  /tmp/chrome.deb" | sha256sum -c -
apt-get install -y -qq --no-install-recommends /tmp/chrome.deb
rm -f /tmp/chrome.deb /etc/apt/sources.list.d/google-chrome.list /etc/apt/sources.list.d/google-chrome.sources /etc/cron.daily/google-chrome
[ "$(dpkg-query -W -f '${Version}' google-chrome-stable)" = "$CHROME_DEB_VERSION" ]
# (the deb's postinst names it google-chrome through update-alternatives; made sure of here)
command -v google-chrome >/dev/null || ln -sf /usr/bin/google-chrome-stable /usr/local/bin/google-chrome
# (the deb's chrome-sandbox is setuid root: no new escalation surface where PR code runs as pr, and nothing needs it,
#  every test starts Chrome with --no-sandbox. The bit dropped, the file kept (dpkg's): the security review on #6413)
chmod 0755 /opt/google/chrome/chrome-sandbox
pwchrome=$(find /opt/pretest/tools/ms-playwright -maxdepth 3 -path '*/chromium-*/chrome-linux*/chrome' -type f | sort | tail -1)
[ -n "$pwchrome" ] && [ -x "$pwchrome" ]
ln -sf "$pwchrome" /usr/local/bin/chromium

# ---- sshd: pretest only, key only, its keys from boot.sh --------------------------------------------------------------
cat > /etc/ssh/sshd_config.d/00-pretest.conf <<'D'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AuthenticationMethods publickey
AllowUsers pretest
AuthorizedKeysFile /etc/ssh/pretest/authorized_keys
AuthorizedKeysCommand none
PermitTTY no
AllowTcpForwarding no
AllowStreamLocalForwarding no
AllowAgentForwarding no
X11Forwarding no
PermitTunnel no
PermitUserEnvironment no
PermitUserRC no
HostKey /etc/ssh/ssh_host_ed25519_key
D
# (the config checked against a throwaway host key: the image keeps none)
ssh-keygen -q -t ed25519 -N '' -f /tmp/hk && sshd -t -o HostKey=/tmp/hk && rm -f /tmp/hk /tmp/hk.pub
cat > /etc/systemd/system/pretest-boot.service <<'U'
[Unit]
Description=Pretest worker first boot: host key, the controller's key, the pinned host key published
After=network-online.target netfilter-persistent.service
Wants=network-online.target
Before=ssh.service
[Service]
Type=oneshot
ExecStart=/opt/pretest/boot.sh
RemainAfterExit=yes
[Install]
WantedBy=multi-user.target
RequiredBy=ssh.service
U
systemctl enable pretest-boot.service

# ---- the proof, as pr ------------------------------------------------------------------------------------------------
install -m 0755 /opt/pretest/src/build-check.sh /opt/pretest/build-check.sh
# (this boot's lease predates both: each link reconfigured under the drop-ins, and its DNS cleared once more)
for n in /sys/class/net/*; do i=${n##*/}; [ "$i" = lo ] && continue; networkctl reconfigure "$i" 2>/dev/null || true; done
sleep 5
for n in /sys/class/net/*; do i=${n##*/}; [ "$i" = lo ] || resolvectl dns "$i" '' || true; done
resolvectl dns || true
runuser -u pr -- /opt/pretest/build-check.sh
/opt/pretest/check-rules.sh

# ---- versions, then nothing of the builder's own left behind --------------------------------------------------------
{
  echo "worker_sha=$WORKER_SHA"
  echo "node=$(node --version) bun=$(bun --version) deno=$(deno --version | head -1)"
  asPr "echo pnpm=\$(pnpm --version) python=\$(python3 --version) rust=\$(rustc --version) uv=\$(uv --version)"
} > /opt/pretest/VERSION
chmod 0644 /opt/pretest/VERSION
rm -f /etc/ssh/ssh_host_* /etc/ssh/pretest/authorized_keys
truncate -s 0 /etc/machine-id
rm -rf /tmp/* /var/tmp/* /root/.cache /home/pretest/.ssh /home/pr/.ssh
apt-get clean
sync
