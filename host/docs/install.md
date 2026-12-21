# Installing the agent host, and its upgrades

## The executable

`sagebrush-host` is one self-contained program per platform: `bun build --compile` puts the Bun runtime and the host's
code in one file, so nothing else needs installing (`host/build.ts`). The platforms a release publishes are linux-x64,
linux-arm64, darwin-arm64 and darwin-x64. The same program is the host (`sagebrush-host run`, or no command), its
installer and upgrader (`install`, `uninstall`, `upgrade`, `rollback`, `adopt`), and the agents' MCP server
(`tools-server`, which each agent starts). `sagebrush host ...` runs it too: the `sagebrush` command hands its
arguments to the `sagebrush-host` it finds beside itself, on the PATH, or where the installer put it
(`~/.sagebrush-host/bin/current`, or `$SB_HOST_DIR/bin/current`); only a file that can run counts.

Why a program of its own rather than inside the `sagebrush` bundle: the host runs on Bun (its servers, processes and
the compiled single file), while the `sagebrush` command's bundle runs on Node or Deno; one name for the person, two
programs, each built the way its runtime wants.

## Installing

```
curl -fsSL $B/install.sh | sh -s $B [options]
```

`$B` is the release folder (where `manifest.json` is published); the release's own `install.sh` has the release keys
filled in (the repository's copy has none, and installs nothing). `install.sh`:
1. checks the release keys: a key statement (`keys.json` + `keys.sig`) served there must be signed by the recovery key,
   and then names the accepted active keys (and the revoked ones); without one, the built-in active key is the one;
2. downloads `manifest.json` and `manifest.sig`, checks the Ed25519 signature against the accepted active keys (with
   OpenSSL 3), and refuses an expired manifest (`valid_until`). Where no OpenSSL can check Ed25519 it says so and
   relies on HTTPS for this first download; `SB_REQUIRE_SIGNATURE=1` refuses instead;
3. downloads this platform's executable, and refuses it unless its sha256 and size are the ones in the manifest's own
   entry for this platform (another entry naming the same bytes doesn't count);
4. runs `sagebrush-host install --update-url $B` with the options given (`--dir`, `--name`, `--no-start`, and the
   host's own: `--relay`, `--site`, `--origin`, `--port`, `--work`); a relative `--dir` or `--work` is from the folder
   `install.sh` was run in;
5. prints the pairing link from the host's log: open it in the browser to pair (the pairing is in the `#fragment`,
   so it never reaches a server).

All downloads are HTTPS, and so are their redirects (`--proto-redir`); plain HTTP only for a release folder on the
same computer.

**What a first install trusts.** `install.sh` itself, and the keys in it, come from the site over HTTPS: the first
install trusts the site's certificate, as every `curl | sh` installer does. For people who check by hand, each release
publishes `install.sh`'s sha256 and a signature of it by the active key beside it; once installed, the host checks
every later version itself, against the keys built into it.

No root anywhere. `install` copies the executable into `~/.sagebrush-host/versions/<version>/`, points
`~/.sagebrush-host/bin/current` at it, keeps the update URL in `config.json`, and writes and starts the service:

- **Linux:** a systemd user unit, `~/.config/systemd/user/sagebrush-host.service` (`journalctl --user -u
  sagebrush-host -f` shows its log and link). `loginctl enable-linger $USER` keeps it running when logged out.
- **macOS:** a LaunchAgent, `~/Library/LaunchAgents/space.sagebrush.host.plist`, its log in
  `~/.sagebrush-host/logs/host.log`.

Each unit or plist names the host folder it was written for (a comment). `install` refuses to overwrite one that names
another folder, or one it didn't write (choose another `--name`). A host folder has one service: installing it again
under another name while the first is installed is refused. `uninstall [--dir D]` removes only the service of the
host installed from D (a `--name` other than the one it's installed as changes nothing), and if that service won't stop
it removes nothing and says how to go on (`--force` removes it anyway). `config.json` is a versioned state file: one that isn't, or one a newer host wrote, is refused and left as it
is.

Both restart the host whenever it exits, set `SB_HOST_SERVICE=1` (so the host knows a restart will happen), and give
the host a private umask (077). A relay sign-in token (`SB_RELAY_TOKEN` in the installing shell) is kept in
`~/.sagebrush-host/state/relay-token` (0600), never in the unit or plist, which other processes of the user can read.

**Docker:** `host/docker/` has a Dockerfile and its entrypoint. The host's folder is in a volume; the entrypoint adopts
the image's executable only when it's newer than the volume's (`adopt --if-newer`), runs `bin/current`, and runs it
again after exit 75.

## Upgrades

- **Keys:** a host has two keys built in (`src/release/key.ts`). The **active** key signs release manifests. The
  **recovery** key, kept offline, signs only key statements (`keys.json`: which active keys are accepted from now on,
  and which are revoked, with a sequence number), served beside the manifest and checked before it. A planned
  rollover is a statement `active: [K2]`; after it, K1 is no longer accepted. A statement with a lower sequence
  number than the one a host keeps changes nothing (no replaying an old statement). A release build refuses to build
  while the production keys are unset, and refuses the prototype's key: no released host trusts it.
- **The honest limit:** a leaked active key can sign a malicious release, and the recovery key's statement only
  rescues hosts that haven't INSTALLED that release yet. A release that's downloaded but not installed is covered:
  each download keeps its manifest beside it, and is checked again against the keys accepted now (at start, after
  a key statement, and just before an upgrade switches to it); one whose signer was revoked, whose manifest expired
  or that's for another channel is removed instead. The real guard is the protection of the environment that
  holds the active key (required reviewers, a signing job that runs nothing but OpenSSL).
- **Channels and expiry:** a manifest names its channel (dev or stable) and a `valid_until`; a host refuses the other
  channel's manifests, and expired ones. Releases are re-signed before they expire (`sign.sh manifest DIR --renew
  DAYS`: the same release, a new validity), so a replayed old manifest, or a host frozen on one by someone between it
  and the site, shows up as "expired" instead of "up to date".
- **Downloading:** a minute after it starts, then hourly, the host checks the key statement, then the manifest, refuses
  anything not newer than itself (never a downgrade), and downloads its platform's executable into `versions/<v>/`,
  checking its size and sha256 while it comes and at the end. Nothing is installed by a download.
- **Installing:** `sagebrush-host upgrade` (or the page's "Restart to update", `host.upgrade`) drains: no new messages
  are taken, and the running turns end (or, with `--now`, are interrupted). Then `bin/current` switches to the new
  version (`bin/previous` keeps the old one), the pending upgrade is written (first: if it can't be, nothing is
  switched), and the host exits with 75 for its service to start the new one. Only under a service: otherwise nothing
  would start it again. While it drains, the version it's going to isn't pruned; an upgrade and a rollback never turn
  into each other (cancel one first: `upgrade --cancel`); `upgrade` waiting for the restart says so at once if the
  upgrade is cancelled. A version `bin/current` or `bin/previous` runs is never replaced in place by a download.
- **Health and rollback:** each start of the new version counts as an attempt until it's up (its pairing link
  printed), counted before the host even reads its options. A third start that never got there switches back to the
  previous version, with a note; every version rolled back this way is remembered (`state/failed-versions.json`, with
  no cap) and isn't offered again (a newer one is). A failed-versions file this host can't read (malformed, or a newer
  host's) is left as it is: the rollback still happens, and its note says the failure wasn't recorded. `sagebrush-host rollback` goes back by hand; with no host running it switches
  the links only (`rollback --status` just says what's there).
- **The admin endpoint** the command line uses listens on 127.0.0.1 only; its port and a token new at each start are
  in `state/admin.json` (0600). A second host started on the same folder while the first runs leaves the first's
  file alone (`upgrade` keeps reaching the first), and a host removes the file at exit only if it's still its own.

## Releases

`host/release/workflow.yml` is the proposed release workflow, in two jobs so no build or dependency process is alive
when the key appears:
1. **build** (no secret): the four executables (`host/build.ts`, the production keys built in), the release's
   `install.sh` (`release/install-sh.ts`), and the UNSIGNED manifest (`release/manifest.ts`: channel, version,
   created, valid_until, each executable's sha256 and size), uploaded as an artifact. It refuses unless the version is
   newer than the one published in the channel's folder (`HOST_RELEASE_BASE/<channel>`), and that version can be read:
   only a 404 counts as "nothing published yet";
2. **sign** (the `host-release` environment, with required reviewers): checks out `release/sign.sh` and `src/release/key.ts` alone (the key the hosts trust, read as plain text), downloads the
   artifact, and signs with OpenSSL: `sign.sh` recomputes each executable's sha256 and size against the manifest
   first. The key is written from the environment's secret into a 0600 file for that one step, and removed by a trap.
   No Bun or npm code runs in this job.

Key statements are signed offline with the recovery key (`sign.sh keys keys.json`).
