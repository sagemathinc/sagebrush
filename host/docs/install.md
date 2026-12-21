# Installing the agent host, and its upgrades

## The executable

`sagebrush-host` is one self-contained program per platform: `bun build --compile` puts the Bun runtime and the host's
code in one file, so nothing else needs installing (`host/build.ts`). The platforms a release publishes are linux-x64,
linux-arm64, darwin-arm64 and darwin-x64. The same program is the host (`sagebrush-host run`, or no command), its
installer and upgrader (`install`, `uninstall`, `upgrade`, `rollback`, `adopt`), and the agents' MCP server
(`tools-server`, which each agent starts). `sagebrush host ...` runs it too: the `sagebrush` command hands its
arguments to the `sagebrush-host` it finds beside itself or on the PATH.

Why a program of its own rather than inside the `sagebrush` bundle: the host runs on Bun (its servers, processes and
the compiled single file), while the `sagebrush` command's bundle runs on Node or Deno; one name for the person, two
programs, each built the way its runtime wants.

## Installing

```
curl -fsSL $B/install.sh | sh -s $B [options]
```

`$B` is the release folder (where `manifest.json` is published). `install.sh`:
1. downloads `manifest.json` and `manifest.sig` and checks the Ed25519 signature against the release key (built into
   the script, the same key as `src/release/key.ts`), with OpenSSL 3. Where no OpenSSL can check Ed25519 it says so
   and relies on HTTPS for this first download; `SB_REQUIRE_SIGNATURE=1` refuses instead;
2. downloads this platform's executable, and refuses it unless the signed manifest names its sha256;
3. runs `sagebrush-host install --update-url $B` with the options given (`--dir`, `--name`, `--no-start`, and the
   host's own: `--relay`, `--site`, `--origin`, `--port`, `--work`);
4. prints the pairing link from the host's log: open it in the browser to pair (the pairing is in the `#fragment`,
   so it never reaches a server).

No root anywhere. `install` copies the executable into `~/.sagebrush-host/versions/<version>/`, points
`~/.sagebrush-host/bin/current` at it, keeps the update URL in `config.json`, and writes and starts the service:

- **Linux:** a systemd user unit, `~/.config/systemd/user/sagebrush-host.service` (`journalctl --user -u
  sagebrush-host -f` shows its log and link). `loginctl enable-linger $USER` keeps it running when logged out.
- **macOS:** a LaunchAgent, `~/Library/LaunchAgents/space.sagebrush.host.plist`, its log in
  `~/.sagebrush-host/logs/host.log`.

Both restart the host whenever it exits, set `SB_HOST_SERVICE=1` (so the host knows a restart will happen), and give
the host a private umask (077). A relay sign-in token (`SB_RELAY_TOKEN` in the installing shell) is kept in
`~/.sagebrush-host/state/relay-token` (0600), never in the unit or plist, which other processes of the user can read.

**Docker:** `host/docker/` has a Dockerfile and its entrypoint. The host's folder is in a volume; the entrypoint adopts
the image's executable only when it's newer than the volume's (`adopt --if-newer`), runs `bin/current`, and runs it
again after exit 75.

## Upgrades

- **Downloading:** a minute after it starts, then hourly, the host fetches the release's manifest and signature,
  checks the signature against the key built into it, refuses anything not newer than itself (never a downgrade),
  and downloads its platform's executable into `versions/<v>/`, checking its size and sha256 while it comes and at
  the end. Nothing is installed by a download.
- **Installing:** `sagebrush-host upgrade` (or the page's "Restart to update", `host.upgrade`) drains: no new messages
  are taken, and the running turns end (or, with `--now`, are interrupted). Then `bin/current` switches to the new
  version (`bin/previous` keeps the old one), the pending upgrade is written, and the host exits with 75 for its
  service to start the new one. Only under a service: otherwise nothing would start it again.
- **Health and rollback:** each start of the new version counts as an attempt until it's up (its pairing link
  printed). A third start that never got there switches back to the previous version, with a note; that version
  isn't offered again (a newer one is). `sagebrush-host rollback` goes back by hand.
- **The admin endpoint** the command line uses listens on 127.0.0.1 only; its port and a token new at each start are
  in `state/admin.json` (0600).

## Releases

`host/release/manifest.ts` writes `manifest.json` (each platform's executable, its sha256 and size) and
`manifest.sig` (Ed25519 over the manifest's exact bytes) with the private release key from the file
`SB_RELEASE_KEY_FILE` names; a key that isn't the one built into the host is refused, and so is a version not newer
than the one already published. `host/release/workflow.yml` is the proposed release workflow (it reads the key from a
repository secret, builds the four executables, signs, and publishes to a dev or stable channel).
