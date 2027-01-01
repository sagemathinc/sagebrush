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

**What it needs.** Linux (x86-64 or arm64) with systemd, or a Mac; `curl`; a real login of the user it's for (over ssh is
fine; see "No user session" below for `su`); about 105 MB of disk per version, plus about 300 MB for each of Claude Code
and Codex, which the host installs itself when they aren't there (over HTTPS from registry.npmjs.org). OpenSSL 3 is
recommended: it checks the first download's signature.

```
B=https://ADDRESS-OF-THE-RELEASE-FOLDER
curl -fsSL $B/install.sh | sh -s $B
```

Options go at the end of that line, after `$B`: `curl -fsSL $B/install.sh | sh -s $B --port 20500`.

A site's Agents page shows this line whole, with `$B` and the site's own `--relay`, `--site` and `--origin`, under "Add a
host". Its `$B` is the site build's `SAGEBRUSH_HOST_RELEASE` (`web/workspace/hostlink/install-line.ts`): an `https:` folder,
or a path of the site's own, such as `/agent-host`; `HOST=folder` names it for one site only, and several go with commas
between them, as one build can serve several sites. A page whose build names none for it says hosts can't be added from it.

`$B` is the release folder: the HTTPS address where `manifest.json` and the executables are published. A public
release's is `https://get.sagebrush.space/host/stable` or `.../host/dev` ("Releases" below). None is published yet, so
today it's a folder you or your site made (a build with its own keys: `host/build.ts --keys`). The release's own `install.sh` has the release keys filled in (the repository's copy has none, and
installs nothing). `install.sh`:
1. checks the release keys: a key statement (`keys.json` + `keys.sig`) served there must be signed by the recovery key,
   and then names the accepted active keys (and the revoked ones); without one, the built-in active key is the one;
2. downloads `manifest.json` and `manifest.sig`, checks the Ed25519 signature against the accepted active keys (with
   OpenSSL 3), and refuses an expired manifest (`valid_until`). Where no OpenSSL can check Ed25519 it says so and
   relies on HTTPS for this first download; `SB_REQUIRE_SIGNATURE=1` refuses instead;
3. downloads this platform's executable, and refuses it unless its sha256 and size are the ones in the manifest's own
   entry for this platform (another entry naming the same bytes doesn't count);
4. runs `sagebrush-host install --update-url $B --channel C`, C being the channel the signed manifest names (`dev` or
   `stable`: "Releases" below), with the options given (`--dir`, `--name`, `--no-start`, `--now`,
   `--wait SECONDS`, `--allow-downgrade`, `--new-path`, and the host's own, below); a relative `--dir` or `--work` is from the folder `install.sh` was run in. That starts the
   service, waits until the host itself answers, and only then says "Started" and prints a pairing link: open it in the
   browser to pair (the pairing is in the `#fragment`, so it never reaches a server). If the host doesn't come up it says
   NOT STARTED, with the end of its log, and exits 1, and so does `install.sh`.

Everything that can be is checked before anything changes: the final options (by the host's own parser), the port
(listened on for a moment), the work folder, and the host's folder, which can't be your home folder, `/`, or one that has
other things in it. Installs on the same folder at the same time run one after the other.

| option | what |
|---|---|
| `--relay URL` | a relay (`wss://`) this host and your browsers can both reach; its sign-in token goes in the environment, `SB_RELAY_TOKEN` |
| `--site URL` | the site whose Agents page the pairing link opens: `https://` and a host, no path (default https://sagebrush.space) |
| `--origin O` | a page origin (`https://` and a host, no path) that may connect to the host over loopback; repeat it for several (default sagebrush.space's) |
| `--port N` | the loopback port (default: one the host picks at its first start) |
| `--direct on\|local\|off` | direct connections with your browsers, beside the relay ([link.md](link.md)): `on` (default); `local`, only over a network both are on; or `off` |
| `--work W` | the folder the agents work in (default: your home folder) |
| `--name-host N` | the host's name, as the page shows it (default: the computer's) |
| `--dir D`, `--name N` | the host's own folder (new, empty, or a host's already; its `bin`, `versions` and `state` can't be links to other folders), and its service's name (for a second host on one computer) |

For a self-hosted site give both `--site` and `--origin`, each with the site's address:
`--site https://sage.example.edu --origin https://sage.example.edu`. With `--site` alone, `install` warns that its page would
be refused over loopback.

All downloads are HTTPS, and so are their redirects (`--proto-redir`); plain HTTP only for a release folder on the
same computer.

**What a first install trusts.** `install.sh` itself, and the keys in it, come from the site over HTTPS: the first
install trusts the site's certificate, as every `curl | sh` installer does. For people who check by hand, each release
publishes `install.sh`'s sha256 and a signature of it by the active key beside it; once installed, the host checks
every later version itself, against the keys built into it.

**Running the commands.** The installer doesn't put `sagebrush-host` on the PATH: every command it prints has the
executable's full path, `~/.sagebrush-host/bin/current`, which works in any shell at once and always names the right
host. (A link in `~/.local/bin` is often not found until the next login, or at all, and one name couldn't serve two host
folders.) So below, `sagebrush-host pair` is `~/.sagebrush-host/bin/current pair`. A host in another folder has its own, `D/bin/current`,
which acts on that host unless `--dir` says another.

No root anywhere. `install` copies the executable into `~/.sagebrush-host/versions/<version>/`, points
`~/.sagebrush-host/bin/current` at it, keeps the update URL in `config.json`, and writes and starts the service:

- **Linux:** a systemd user unit, `~/.config/systemd/user/sagebrush-host.service` (`journalctl --user -u
  sagebrush-host -f` shows its log). **Without lingering, systemd stops the host when you log out, and doesn't start it
  at boot.** `install` checks, and says which it is; `loginctl enable-linger $USER` turns lingering on (`disable-linger`
  off again).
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

**No user session.** In a shell from `su` or `sudo -u` there's no systemd session for the user, and `systemctl --user`
fails ("Failed to connect to bus"). `install` puts everything in place, says NOT STARTED and what works, and exits 1:
log in as that user directly, or, once and from an account with sudo, turn lingering on and start the user's systemd (it
prints that command), then, in that shell, paste the rest it printed (`export XDG_RUNTIME_DIR=…` and the start commands).

**The PATH.** The service keeps the PATH (and LANG) of the shell of its first install, where it looks for `claude`, `codex`
and what they run. Installing again from another shell doesn't change it; `install` says when they differ, and
`install --new-path` takes the present shell's.

**Signing in to Claude Code and Codex.** The host runs them with your own sign-in on that computer, and a turn says so if
there's none. Sign in once there, as the same user: `claude auth login --claudeai`, or `codex login --device-auth`
([agents.md](agents.md)).

## Linux without systemd

**In a container** where systemd isn't running (a plain `docker run -it ubuntu`, say), the ordinary line stops at once, before
anything is downloaded: nothing there would keep the host running, and installing systemd's package doesn't change that. It says so
once, and names the page that shows how to add the computer itself. A container that systemd runs is installed in as any
computer, and `--no-start` and `--start-from` work in every one.

Where nothing keeps a user's services (a CoCalc project, some containers), `--start-from FILE` at the end of the install
line has FILE start the host. FILE is a shell script that computer runs whenever it starts; in a CoCalc project that's
`~/project_init.sh`:

```
curl -fsSL $B/install.sh | sh -s $B --relay wss://RELAY --start-from ~/project_init.sh
```

It puts one line in FILE, at its top, and leaves the rest; a FILE that isn't there is made. The line runs
`~/.sagebrush-host-start/keep start`, which goes on in the background: `keep` starts the host, and starts it again when it
ends (after an update at once, otherwise after a pause that grows to a minute). However often it's started, one host runs.
`flock` and `setsid` (util-linux) have to be there. The folder `~/.sagebrush-host-start` also has the log, `host.log`; one
over 5 MB is put aside (`host.log.1`) when the host next starts.

- `keep pair` shows a pairing link on a screen of its own, and clears it when you press Enter. The link ends then, and the browsers paired with the host are listed: somebody else who
  sees that terminal could have used the link first. Without a
  terminal the install makes no link, and says the command: a link is for the person, not for an agent's transcript.
- `keep stop` stops the host until FILE runs again, or `keep start`.
- `keep remove` stops it, takes the line out of FILE and removes `keep` with its log. The host's folder stays, and it says
  how to delete that.
- **Installing again** needs all the options on the line each time: none is kept from before. The same line again changes
  nothing. Another option or relay token is refused while the host runs, unless `--now` is given, which stops its running
  turns. If the host doesn't come up, what was there before runs again. A host that's there keeps
  its version: new ones come by its own updates, below.
- The options are `--dir`, `--work`, `--name-host`, `--relay`, `--site`, `--origin` (one or several), `--port` and `--direct`. Updates and
  rollbacks work as below; `install` and `uninstall` of `sagebrush-host` itself are for services.

## Pairing a browser, and where the link works

`sagebrush-host pair` prints a new link from the running host, with no restart. Each link works once, for 5 minutes, and
each new one ends the one before. After 5 wrong codes pairing locks, for every link, until a new one is made this way:
only on the host's computer, by its user (the admin endpoint below), never from a browser. Right after a start it waits up to
20 seconds for the host to be up. Under the service the host writes no link to its log, which others may be able to read;
run in a terminal (`sagebrush-host run`) it prints one there. Whoever gets a link, or reads the host's `state/` folder, can
reach every conversation: think of `pair` that way when an agent on that computer asks to run it.

**A new browser waits for your yes.** One that comes with a link while another of yours is paired here sees nothing of this
host (no chats, no files, no terminal) until you say that it's yours: type the twelve characters it shows on another of your
browsers, or on the host itself after `sagebrush-host browsers yes`. It asks for ten minutes, or until five wrong codes were
typed; then press Ask again in it. A host's first browser needs no yes, nor does one whose six digits you compared on a
browser of yours.

**Ending a pairing.** A browser that shouldn't reach this host any more (a computer you no longer have, say) is removed in
another browser: the host's page, under Details, Paired with. With no other browser left, on the host itself:
`sagebrush-host browsers` lists them, each with a code, when it was paired and when it was used last, and says which is the
newest; `sagebrush-host browsers remove CODE` shows that one again, asks, and ends its pairing (`--yes`: without asking, for a
script).
Either way it's disconnected at once, the notebooks only it uses end, and it has to be paired again to come back. Agents'
work that runs goes on.

**The port.** At its first start a host picks a free port on 127.0.0.1 (from 20000 to 32767, below the ones the system
uses for outgoing connections), and keeps it in `state/loopback-port.json`: restarts, upgrades and reboots don't change
it, so paired browsers find the host again. `--port N` chooses it instead, and is kept too. If the port is taken when
the host starts, the host never moves by itself: under its service it waits, says so once in its log (then once an hour),
tries every few seconds and starts once the port is free. Waiting isn't counted against a new version (see "Health and
rollback"). `pair`, `install` and `upgrade --status` say so too. Any user of the computer can take a free port, so on a shared
one another user could keep a host from starting this way; `install --port N` moves it. After that, open a new link in
each browser that used the old one.

**The browser's own question.** Without a relay, the page connects to 127.0.0.1, and Chrome asks first whether the site may
reach apps or services on this device. Allow it, or the page can't reach the host (checked with Chrome 157; the
permission is in the site's settings, beside the address). The host itself takes connections only from the pages named by
`--origin`.

**From another computer.** A host with no relay is reached only through its own 127.0.0.1, so its link works only in a
browser on that same computer. For a server, or any computer you use over ssh, either:
- **forward the port over ssh.** On the computer with the browser, `ssh -L PORT:127.0.0.1:PORT YOU@SERVER`, with the
  host's port (it's in the link, and `install` and `pair` print the whole command), then open the link there. The number
  must be the same on both sides, since the page looks for the host at that port of its own computer. The page reaches
  the host while that ssh is open; or
- **use a relay** both computers can reach: `install --relay wss://RELAY`, with `SB_RELAY_TOKEN` set.
  If the relay refuses the host (no token, or one it doesn't take) or can't be reached, `install` and `pair` say so with
  the link.

## Installing again, over a host already there

Run the same command again, with or without options at its end. What it had stays unless you give it again: `--relay`, `--site`,
`--origin` (new ones replace all the old), `--port`, `--work`, `--name-host`, `--direct`, `--name` and the update URL. An empty value
drops one: `--relay=`. If nothing changed, the running host isn't restarted; a new update URL is used from its next check
on, without one either. Otherwise it restarts as for an upgrade (below): its running turns
end first, and what's sent to it meanwhile goes after. While it waits, `install` says for how many turns, and how to stop them (`upgrade --now`) or leave the host as
it was (`upgrade --cancel`: `install`, if it's still waiting, puts the options back too); Ctrl-C only stops the waiting, and
the host still restarts (on a Mac, new options then need the same install again). The same install run once more meanwhile
says what the host waits for, and ends well (with `--new-path` too, where the PATH is the one it has): there's nothing more to do (with `--now`, it stops the waiting). One that asks
for something else changes nothing, and says to run it again after. `install --now` stops running turns at
once. It exits 0 only if the version installed is the one running.

If the host doesn't come up as asked, the options from before are put back: a new version that won't start is rolled
back, and with options the host won't start with after all, the version and options from before run again. `install`
says which, shows the end of the log, and exits 1.

An older version than the one installed is refused (a release folder that serves an old release again, say), unless
`--allow-downgrade` is given. A version that was rolled back isn't offered by the updater again, but running `install.sh`
installs it. A host from before the admin endpoint was a socket (below) can't be asked to restart: it's left alone unless
`--now` is given, and `install` says how to upgrade it with its own command instead, letting its turns end. (That
old command can't see the new host come up, so it's run with `--no-wait`.)

## Uninstalling

`sagebrush-host uninstall` stops and removes the service. It deletes nothing of yours, and names what stays:
- `~/.sagebrush-host`: conversations, messages between agents, memory, paired devices, the host's keys, its relay token, the installed versions,
  and its copies of Claude Code and Codex;
- `~/.sagebrush-host-private`: each conversation's private settings, for every host of yours on this computer;
- `~/sagebrush-open-models`: the files open models worked on (look through it first);
- `~/sagebrush-agents`: the files agents made in chats where you limited what they may do (look through it first).

It prints the command that deletes the first two for good. Only the host's own entries are in it: if the host's folder
holds anything else, they're named one by one, and the private folder is left out while another host of yours is
installed. Claude Code's and Codex's own folders (`~/.claude`, `~/.codex`) aren't the host's.

## Licences

`sagebrush-host licenses` prints the licences of what is in the program besides Sagebrush's own code (the Bun runtime and what it
links, the npm packages, and the crates of the module that saves a folder), the commit it was built from, and how to make it
again with a Bun of your own.

## Docker

`host/docker/` has a Dockerfile and its entrypoint. Beside this platform's release executable:

```
cp sagebrush-host-<version>-linux-x64 sagebrush-host && docker build -t sagebrush-host .
docker run -d --name sagebrush-host --restart unless-stopped --network host -v sagebrush-host-home:/home/agent sagebrush-host
docker exec sagebrush-host sagebrush-host pair
```

The last line waits for the host to come up, and prints its pairing link. (`sagebrush-host` in the container is a small script,
`docker/cli.sh`, that runs the version in the volume.)

`--network host` (Linux) is needed for a browser on the computer, or an ssh forward to it, to reach the host: it listens on
127.0.0.1 only, and `-p` can't reach a container's own 127.0.0.1. It also lets the agents in the container reach what
listens on the computer's 127.0.0.1. With a relay it isn't needed: leave it out, add `-e SB_RELAY_TOKEN`, and put `--relay
wss://RELAY` after the image's name, where every host option goes. For updates, add `--update-url $B` there too, and
`--channel stable` where `$B` is stable's folder (without it a host follows dev).

The host's folder is in the volume, with its port, chats and paired devices. The entrypoint adopts the image's executable
only when it's newer than the volume's (`adopt --if-newer`), runs `bin/start`, and runs it again after exit 75.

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
- **Channels:** a manifest names its channel, dev or stable, and a host refuses the other channel's. Which one a host
  follows is its install's, not its program's: `install.sh` passes on the channel its signed manifest names, `install
  --channel` keeps it in `config.json`, and only another install changes it, never a manifest, a page or a paired
  browser. One with none (from before installs said it) follows dev. To change a host's channel, run the other channel's
  install line on it. The running host needs no restart for that, and drops a version it had downloaded from the channel
  before. From dev to stable, stable's version may be older than the one running: then the install is refused and the
  host stays on dev. Run the same line again once stable has that version or a newer one, or add `--allow-downgrade`.
- **Expiry:** a manifest names a `valid_until` too, and a host refuses an expired one. Releases are re-signed before they expire (`sign.sh manifest DIR --renew
  DAYS`: the same release, a new validity), so a replayed old manifest, or a host frozen on one by someone between it
  and the site, shows up as "expired" instead of "up to date".
- **Downloading:** a minute after it starts, then hourly, the host checks the key statement, then the manifest, refuses
  anything not newer than itself (never a downgrade), and downloads its platform's executable into `versions/<v>/`,
  checking its size and sha256 while it comes and at the end. Nothing is installed by a download.
- **Installing:** `sagebrush-host upgrade` installs the version downloaded; right after an install, or to not wait for the
  hourly check, run `sagebrush-host upgrade --check` first, which looks for one and downloads it. `upgrade` (or the page's "Update", on the host's page there and in "Your hosts"; its "Check now" is `host.check`) drains: no other turn
  begins, and the running ones end (or, with `--now`, are cut off, and go on once the host is back: each agent is told that
  the host did it, and to check what its commands did; not one the person had stopped). What's sent meanwhile, by the
  person, an agent or a watch, is kept on disk and begins once the host is back, in its order (chats.md); the person can
  take a message back until then. `host.status` says so (`keeps`). Before an older version is put back nothing is taken:
  that one may not know what waited. Then `bin/current` switches to the new
  version (`bin/previous` keeps the old one), the pending upgrade is written (first: if it can't be, nothing is
  switched), and the host exits with 75 for its service to start the new one. Only under a service: otherwise nothing
  would start it again. While it drains, the version it's going to isn't pruned; an upgrade and a rollback never turn
  into each other (cancel one first: `upgrade --cancel`); `upgrade` waiting for the restart says so at once if the
  upgrade is cancelled. A version `bin/current` or `bin/previous` runs is never replaced in place by a download.
- **Health and rollback:** a new version is on trial until it has been up for 30 seconds. The service doesn't run it
  directly but through `bin/start`, a few lines of sh written by `install` and never changed by an upgrade, so a version
  that can't run at all, or that hangs, is gone back from too. (A `bin/start` that isn't the host's own is never replaced
  nor run: the service then runs `bin/current`, and a new version counts its own starts.) It counts each start before it runs the program (a start
  that only waits for its port, or that was stopped when asked to, isn't counted), ends one that isn't up after 2 minutes,
  and after two failed starts the third runs the previous version, which writes a note that says why the last start failed
  when the new one could tell; every version rolled back this way is remembered (`state/failed-versions.json`, with
  no cap) and isn't offered again (a newer one is, and running `install.sh` again installs it anyway). A failed-versions file this host can't read (malformed, or a newer
  host's) is left as it is: the rollback still happens, and its note says the failure wasn't recorded. `sagebrush-host rollback` goes back by hand; with no host running it switches
  the links only (`rollback --status` just says what's there). A service installed before `bin/start` is made to run it by
  the first version that has it, once its own trial is over (on a Mac from the next login, or `install`, on).
- **State files:** a version may keep a state file in a newer format, which the one before can't read. While it's on trial, a
  copy of each is kept first (`state/before-<version>`), and if it's gone back from they're put back as they were, by the new
  version itself before it switches (the one before may be from before there were copies); what the new version had written
  is kept in `state/newer-<version>` (`newer-<version>+2` and so on if there's one already: each trial's stays). After the
  trial the copies go, so a rollback by hand later doesn't change the files. The host writes down each file it keeps there
  (`state/kept-files`) before it makes it, and only ever deletes those: anything else with such a name stays. Removing a device ends the trial at once: no older copy may bring one back.
- **The admin endpoint** the command line uses (`upgrade`, `rollback`, `pair`, and `install` over a running host) is a Unix
  socket in `state/`, a folder only the user can enter; its name and a token new at each start are in `state/admin.json`
  (0600). It's never a TCP port, which another user of the computer could take while the host restarts, to answer in
  its place. A socket's path can't be longer than about 100 bytes: for a longer folder it goes in
  `$XDG_RUNTIME_DIR/sagebrush-host`, or `~/.sagebrush-host-run` (removed with the last socket in it); with no private place for
  it the host has no endpoint, and says so in its log. The command line uses a socket only if it and its folder are the
  user's own, private, and no symlink, and checks each field of an answer before it prints any. A host from before this,
  with a TCP port in its file, is never asked anything. A second host started on the same folder while the first runs
  leaves the first's file alone (`upgrade` keeps reaching the first), and a host removes the file at exit only if it's
  still its own.

## Releases

`.github/workflows/host-release.yml` makes a release: started by hand, on master only. The channel says which way.
**dev** builds one. **stable** never builds: it takes the release dev has now, once people have tried it there, the same
files byte for byte. The signing key, the bucket's credential and the build's dependencies are never in one job.
A dev release is built from the commit of master that the person starting it names, in full, so what was tried is what is
built, whatever has landed since. A job of its own (`release/commit.mjs`; no secret, nothing installed) refuses it first
unless it's on master's first-parent line, master's own ci run for it succeeded, and it has master's release keys. The
run's name says the commit to the person who approves the signing. The signer and the publisher are always master's own.
The manifest names the commit too, and a commit older than the one of dev's present release is refused unless the person
starting it says that's meant (`older`): what was repaired since would come back. For stable no commit is named. Then
three jobs:
1. for dev, **build** (no secret): the four executables (`host/build.ts`, the production keys built in), each named by its version
   (`sagebrush-host-<version>-<platform>`), the release's `install.sh` (`release/install-sh.ts`), and the UNSIGNED
   manifest (`release/manifest.ts`: channel, version, created, valid_until, each executable's sha256 and size, `install.sh`'s
   sha256, and that these programs follow the channel their install names), uploaded
   as an artifact. It refuses unless the version is newer than the one published in dev's folder
   (`HOST_RELEASE_BASE/dev`; the repository variable is `https://get.sagebrush.space/host`), and that version can be
   read: only a 404 counts as "nothing published yet";

   for stable, **promote** instead (no secret, nothing installed or built): `release/promote.mjs` downloads dev's
   release and checks it as a host does (the key statement, the manifest's signature, channel and date, every
   executable's sha256 and size, `install.sh`'s signature and that it's the one the manifest names), and writes the UNSIGNED stable manifest, naming the same files
   with the same sha256s. The version asked for must be the one dev has now, and newer than stable's;
2. **sign** (the `host-release` environment, with required reviewers): checks out `release/sign.sh` and
   `src/release/key.ts` alone (the key the hosts trust, read as plain text), downloads the artifact, and signs with
   OpenSSL: `sign.sh` recomputes each executable's sha256 and size against the manifest first. The key is written from
   the environment's secret into a 0600 file for that one step, and removed by a trap. No Bun or npm code runs in this
   job;
3. **publish** (the `wasm-publish` environment, which holds the bucket's credential): `release/publish.mjs`, with plain
   Node and nothing installed, checks the signature and every sha256 again, for stable also that dev's folder has these
   same files, then writes `host/<channel>/`, reading each object back. A run that stopped half way is finished by running this
   job again: for stable too, whatever dev has by then, once the first executable is written. For dev it's refused if
   another release was published there since: the commit was checked against the one before, so a new run is started.

A release's folder, `https://get.sagebrush.space/host/<channel>/` (`dev` or `stable`), is the `$B` of "Installing":

| file | what |
|---|---|
| `sagebrush-host-<version>-<platform>` | the executables, four for each version. They're never replaced or deleted, so an earlier version's stay |
| `install.sh`, `install.sh.sig`, `install.sh.sha256` | the installer, its signature by the active key, and its sha256 |
| `manifest.json`, `manifest.sig` | the current version, written after all the others |
| `keys.json`, `keys.sig` | the key statement, once there is one |

So a published manifest always has its files. `manifest.json` and `manifest.sig` are two objects: between those two
writes the pair doesn't match, which a host refuses, and asks again at its next check. If publish stops halfway, re-run
that job alone: it goes on with the same signed files (kept 30 days), or release a newer version instead. Building the same version again gives other bytes,
which publish refuses once an executable of that version is there: use the next version.

Key statements are signed offline with the recovery key (`sign.sh keys keys.json`), never in CI. To publish one, put
`keys.json` and `keys.sig` in `host/release/keys/`: the next release carries them, if the statement is newer than the one
published. Otherwise the published one is left as it is. A release signed by a new active key needs one: publish refuses a
release that the hosts installed from that folder wouldn't accept. The recovery key can't be changed yet: hosts stop at a
statement theirs didn't sign, so publish refuses a release with another one.
