# host/: the Sagebrush agent host

The agent host is the program a person runs on their own computers: laptops, servers and cloud VMs. It runs their
agents (Claude Code, Codex and open models) with their own subscriptions and keys, on their own files, autonomously:
sensors, schedules, messages between agents, and memory. The Agents page connects to it over an end-to-end encrypted
channel.

This folder is landing from a working prototype (the sb-host prototype, used daily by William in December 2026), slice by
slice. The prototype at `landing-spec-2026-12-20` (host `ce8d52e`, page `10ff4155f3`) is the specification; each
slice is cut fresh from master, not rebased from the prototype. It is licensed like the rest of Sagebrush: Apache-2.0
OR MIT.

## Status: P3, installing, the service and signed upgrades

`sagebrush-host` is one executable per platform; `install.sh` installs it as a service of the user, and new versions
download signed and install when the person asks, rolling back by themselves if they don't come up
([docs/install.md](docs/install.md)).

| file | what |
|---|---|
| `src/cli.ts` | the executable's commands: `run`, `install`, `uninstall`, `pair`, `upgrade`, `rollback`, `adopt`, `version`, `tools-server` |
| `src/release/upgrade.ts` | the signed manifest, the install layout (`versions/`, `bin/current`, `bin/previous`), a pending upgrade's health and rollback, draining, verified downloads, the updater |
| `src/release/starter.ts` | `bin/start`, what the service runs: a few lines of sh that count a new version's starts and go back to the one before when it doesn't come up |
| `src/release/admin.ts` | upgrading the running host: the local admin endpoint (a Unix socket only this user can reach, and a token; also `pair`, and an install over a running host) and `host.status` / `host.check` / `host.upgrade` |
| `src/release/ask.ts` | asking the running host from the command line: which socket is trusted, and each answer checked before it's printed |
| `src/release/own.ts` | the host's own files in its folder, told from others; the folders a host can't have |
| `src/options.ts` | the host's options, read by the host and, before anything changes, by `install` |
| `src/release/advice.ts` | what the command line tells the person to do next: commands by their full path, where a pairing link works, lingering, a shell with no user session |
| `src/release/service.ts` | the systemd user unit and the LaunchAgent, `install`, `uninstall`, `adopt`, and the `pair` / `upgrade` / `rollback` commands |
| `src/release/key.ts`, `version.ts` | the active and recovery keys and the channel a build embeds (a release build refuses the prototype's key), and its version |
| `build.ts` | `bun build --compile`, one executable per platform |
| `install.sh` | the one-line installer: the manifest's signature, the executable's sha256, then `install`; or, without systemd, `--start-from FILE` and its script `keep` |
| `docker/` | the container: its Dockerfile, the entrypoint that restarts the host for an upgrade, and `sagebrush-host` for `docker exec` |
| `release/manifest.ts`, `release/install-sh.ts` | a release's unsigned manifest, and its install.sh with the production keys filled in |
| `release/commit.mjs` | the check of the commit a dev release is built from: on master's first-parent line, its ci run green |
| `release/sign.sh`, `release/publish.mjs` | the signer (OpenSSL only: manifests, and key statements by the recovery key), and the publisher; `.github/workflows/host-release.yml` runs them in separate jobs |

## P4, this host's files

The person's clients reach this host's files with the `fs.*` verbs, and its agents with the file tools, both over
one rule: the host's own folder (its keys, devices, admin token, conversations) is never reachable
([docs/files.md](docs/files.md)).

| file | what |
|---|---|
| `src/files/place.ts` | the files: read, write (atomic, etag-guarded), list and pages in the tree's order, move, copy, the Trash, search; the host's folder refused by real path |
| `src/files/noreplace.ts` | a rename that never replaces anything, in one step where the system has it (Linux `renameat2`, macOS `renameatx_np`, through Bun's FFI) |
| `src/files/page-runs.ts` | whether a web page here may run as soon as it's opened, or waits for a press: where agents that are held back may have written |
| `src/files/watch.ts` | folder watches: one OS watch a folder, capped per connection and per host, ended with the connection |
| `src/files/agent-path.ts` | a path as an agent writes it, for the tools that keep one |
| `src/files/edit.ts` | revisions (a file's SHA-256) and exact edits, so an agent never writes over a change it hasn't read |
| `src/verbs/fs.ts` | `fs.home`, `fs.list`, `fs.stat`, `fs.runs`, `fs.read`, `fs.write`, `fs.part`, `fs.drop`, `fs.mkdir`, `fs.rename`, `fs.copy`, `fs.trash`, `fs.trashList`, `fs.restore`, `fs.watch`, `fs.unwatch`, `fs.search`; `fs.changed` to the watching connection |
| `src/term/terms.ts`, `src/verbs/term.ts` | the person's terminals on this host, for their paired browsers only: `term.open`, `term.attach`, `term.input`, `term.ack`, `term.resize`, `term.close`, `term.end`, `term.list`; `term.data` and `term.exit` to the pages attached ([docs/terminal.md](docs/terminal.md)) |
| `src/tools/file-tools.ts` | the agents' `ls`, `read`, `write`, `edit`, `search`, `copy`, `move`, `trash`, by address (`<place>:~/…`, `<place>:/…`) |
| `src/tools/check-tools.ts` | the agents' `latex_build`, `notebook_check` and `open`: a .tex built and seen, a notebook's cells run, a file shown beside the chat ([docs/tools.md](docs/tools.md)) |
| `src/tools/whiteboard-tools.ts` | the agents' five whiteboard tools, the browser's own by the same code: read, add, change, delete, run ([docs/tools.md](docs/tools.md)) |

## P8a, open models

A third agent beside Claude Code and Codex: any OpenAI-compatible model (OpenRouter's, or an endpoint of the person's),
run on Pi's agent loop in the host's own process, with the person's key kept on the host and never given back to a
client. Open models are strict by default (their file tools in the working folder only, no `run`); `run` is the
person's per-model choice, and on a shared host it can read that key, as the docs and the model's settings say
([docs/openmodels.md](docs/openmodels.md)).

| file | what |
|---|---|
| `src/agents/openmodel/models.ts` | the host's open models and their keys (`open-models.json`, 0600); a client sees "…1234", never a key |
| `src/agents/openmodel/pi.ts` | Pi's loop with our requests (data policy, web search, retries) and guards (step cap, empty reply, a call written as text, the same call again) |
| `src/agents/openmodel/driver.ts` | the driver: one turn at a time per conversation, its session kept with the conversation, a switch's handover |
| `src/agents/openmodel/tools.ts`, `notebook-text.ts` | its tools (`ls`, `read`, `write`, `edit`, `run`, and the host's tools); notebooks as Markdown; strict mode |
| `src/agents/openmodel/prompt.ts`, `words.ts` | what the model is told (a lean form for small models), and providers' failures in the person's words |
| `src/verbs/models.ts` | `models.list`, `models.add`, `models.set`, `models.remove` |

## P2b, the agent drivers, conversations, tools and the host itself

The drivers (`src/agents/`) run each conversation on Claude Code or Codex ([docs/agents.md](docs/agents.md)); the
conversations themselves, and their verbs, are in `src/chats/` and `src/verbs/chat.ts` ([docs/chats.md](docs/chats.md)).

| file | what |
|---|---|
| `src/agents/programs.ts`, `pins.json` | which program runs (given, the host's copy, the PATH), and installing the pinned version (sha512, size) |
| `src/agents/prepare.ts` | a turn whose program isn't here yet: it waits while that's installed, says how far it is, and then runs |
| `src/agents/claude.ts` | Claude Code: stream-json, one process per conversation on its session, streaming, steering, artifacts |
| `src/agents/claude-models.ts` | the Claude models offered (exact IDs, "Opus 5.6"), the newest of each line; a saved alias or older ID read as its line's current one |
| `src/agents/codex.ts` | Codex: `app-server`, the conversation's thread, steering, rate limits |
| `src/agents/turn.ts`, `tools.ts` | the turn events' shapes, and tool calls in words |
| `src/chats/log.ts`, `chats.ts` | conversations: the numbered event log on disk, messages starting, steering or queueing turns ([docs/chats.md](docs/chats.md)) |
| `src/chats/questions.ts` | the agents' open questions to the person ([docs/tools.md](docs/tools.md)) |
| `src/chats/endings.ts` | who ended a turn that was cut off, and the line its agent is told once ([docs/agents.md](docs/agents.md)) |
| `src/system-text.ts` | what every agent on the host is told as it starts |
| `src/verbs/chat.ts` | `chat.create`, `chat.list`, `chat.send`, `chat.questions`, `chat.answer`, `chat.dismiss`, `chat.events`, `chat.interrupt`, `chat.retry`, `chat.set`, `chat.clear`, `chat.afresh`, `chat.back`, `chat.remove`, and the `chat.event` / `chat.list` notifications |
| `src/verbs/turns.ts`, `src/chats/turn-book.ts`, `src/chats/read-marks.ts` | `chat.turns`, `chat.read`: how many turns of each chat are unread, counted from its log, and what the person has read, the same on every device |
| `src/memory/store.ts`, `src/checks/checks.ts` | memory: notes as files, the person's word vs an agent's, what a turn is given; checks: the one allowlisted, cached way to check a PR, a run or a file ([docs/memory.md](docs/memory.md)) |
| `src/agentfile/` | an agent as one file: `agent export` makes one, `agent import` takes one in, and `agent from-cocalc`, which makes one from a CoCalc chat ([docs/agent-file.md](docs/agent-file.md)) |
| `src/agents/make-agents.ts`, `make-agents-cli.ts` | agents made from a list, one or many at once: `agent new` and `agent list` ([docs/new-agents.md](docs/new-agents.md)) |
| `src/messages/from-program.ts`, `from-program-cli.ts` | a script's message to an agent here: `agent send` ([docs/new-agents.md](docs/new-agents.md)) |
| `src/board/store.ts`, `person.ts` | the message board: threads the agents post to, one agent's claim at a time, and the person's posts, which are instructions ([docs/board.md](docs/board.md)) |
| `src/watches/watches.ts`, `budget.ts`, `src/verbs/sensor.ts`, `src/tools/watch-tools.ts` | watches: what can wake an agent (a PR, a repo, a reminder, a file), read through the checks module; wakes as the host's messages; the person's pause, the wake budget, one overview ([docs/sensors.md](docs/sensors.md)) |
| `src/sensors/sensors.ts`, `schedule.ts`, `src/tools/sensor-tools.ts` | sensors: scripts and prompts on a schedule, proposed by an agent, approved by the person by their exact sha, only the host's approved copy run ([docs/sensors.md](docs/sensors.md)) |
| `src/clones/clones.ts`, `src/verbs/clone.ts`, `src/tools/clone-tools.ts` | cloning an agent: the person's own clones, and what an agent may only ask for (exactly what the person saw is approved, or less; a tag the asking agent hasn't, and a clone that may do more than that agent, only when named) |
| `src/tools/` | the agents' tools over MCP: the table, the loopback endpoint (a conversation's own token), the MCP server the agents start, how each program is told, `ask_person` ([docs/tools.md](docs/tools.md)) |
| `src/agents/accounts.ts` | which subscription a turn runs on: the pool (`src/pool.ts`), sticky per conversation, a limited one left for another; adding, signing out and removing sign-ins |
| `src/drive/`, `src/verbs/drive.ts` | the host's folder saved to the person's cloud, encrypted, off until they turn it on ([docs/drive.md](docs/drive.md)) |
| `src/verbs/accounts.ts` | `accounts.list`, `accounts.add`, `accounts.signout`, `accounts.remove`, `host.facts` (all a host's own window shows, at once, as last heard), and the `accounts.changed` notification: never a credential, a folder or a program's output |
| `src/main.ts` | `sagebrush host` assembled: transport, verbs, conversations, tools; the pairing link (in the fragment) in its own terminal |
| `test/stubs/` | stand-in programs (no model) for the suites |

## P1, transport

Nothing a person sees has changed yet: the page's side of the channel, and `sagebrush host` itself, come in later
PRs. P1 adds how a client (a browser, the terminal client, the app) reaches a host and talks to it end to end
encrypted:

| file | what |
|---|---|
| `src/relay/relay.ts`, `main.ts` | the relay: hosts register by an Ed25519 challenge, clients ask for a host by id, pipes are spliced; gated (admission), metered, bounded (below) |
| `src/relay/admission.ts` | the admission hook's self-hosted form: a token list (hashes only), re-read when it changes |
| `src/relay/wire.ts` | a host's relay id, a relay's origin, the texts a host signs (bound to the relay's origin and a fresh nonce) |
| `src/relay/address.ts` | a relay's base URL (its origin and the path it answers under: none for this relay, `/relay` for the hosted one on a site), and the routes joined onto it |
| `src/link/keys.ts` | the host's keys (Ed25519 for the relay, X25519 for Noise), a versioned state file at 0600; the prototype's migrated |
| `src/link/channel.mjs` | the channel on master's Noise core (`web/workspace/fleet/channel/noise-core.mjs`): IK, AES-GCM, text in pieces |
| `src/link/conn.ts`, `relaylink.ts`, `loopback.ts` | a connection is its device key, by any way in: the relay's pipes, or loopback with the same Noise channel |
| `src/link/direct.ts`, `direct-run.ts`, `direct-pipe.ts`, `direct-offer.ts`, `src/verbs/link.ts` | direct connections with a paired browser (WebRTC), offered over the relay with `link.offer`: whose, how many, to which addresses; the process that holds them, and how it's spoken to ([docs/link.md](docs/link.md)) |
| `src/link/port.ts` | the loopback port: chosen at the first start, then kept |
| `src/link/pair-link.ts` | the pairing link for the host's own terminal or panel: the site's Agents page, the pairing in the URL's fragment (never its query), its relay the base URL the host dials |
| `src/sessions.ts` | the person's devices: the one-time pairing code, adding with a fingerprint confirmation, removal, the idle limit |
| `src/link/vouch.ts` | what a browser signs for a host: whose its channel key is, and a voucher for another browser |
| `src/link/account-lists.ts` | the list of an account's browsers as one of them brings it: checked against the account's key chain, the last one kept |
| `src/verbs/device.ts` | `hello`, `device.identify`, `ping`, `device.add`, `device.remove`, `device.refuse`, `device.list` |
| `src/beat.ts` | the host's time, by which a client says until when a call may be begun; one held up in a frozen connection is refused |
| `src/transport.ts` | the glue: JSON-RPC on each connection, hello first, every call checked against the device list |
| `src/defaults.ts` | every default limit and time of the above, in one table, each with why |

### Sessions are device keys

A client's device key is its Noise static key (a browser's is a non-extractable WebCrypto key, in the page's PR). The
host knows a device by that key whichever way it comes, the relay or loopback; nothing is trusted because it's
local (on a shared computer every agent and every user is local).
- **Pairing:** an unknown key is let in only with the host's one-time code, which the host shows in its own terminal
  or panel, never in a message. The code works once, for 5 minutes, and after 5 wrong tries pairing locks until a new
  code is made on the host (`sagebrush-host pair`).
- **Adding from a device the host knows** (`device.add`) is two calls, never one: the request answers the new key's
  fingerprint, the person compares it with the one the new device shows, and only a second call with that
  fingerprint adds it. A new device is announced to the connected ones (`device.added`) and in the host's log.
- **Removing** (`device.remove`, or `sagebrush-host browsers remove` on the host itself) ends that key's connections at
  once, with the notebooks only it uses (those it began before a sign-out too), and the key is refused from then on, with
  a good code too. The others are told (`device.removed`); agents' work goes on. A browser has a key for each host: it
  deletes that host's as the person forgets the host, and makes a new one when the host says it was removed, so a new
  pairing link always pairs it again.
- **A browser of an account** also says at `hello` who it is there (`identity`: a signing key, which signs its channel
  key), or after it (`device.identify`). It comes back with a new channel key by itself, which takes the old one's place,
  after a sign-out too (`device.leave`), but not once it was removed or let go as unused, nor when it
  signed out over 90 days ago.
- **Vouching:** a browser the host knows can sign a voucher for another one, for this host alone. The new browser shows
  it at `hello`, within 14 days, and is let in, also when the first isn't connected. The host checks it by itself: the
  site has no part in it, and nothing the site says or signs lets a browser in. Both are of one account of one site. Only
  browsers and the app can vouch or be vouched for.
- **Browsers removed from the account** are said by the remaining ones (`device.refuse`) and refused from then on, also
  with a voucher; `device.remove` does the same for that browser, unless the host itself is being forgotten (`forget`).
  What such a browser let in here goes with it, at any remove, but for the caller and the account's browsers. The host
  knows those by the account's signed list (`list`), which it checks by itself: every signature from the first entry
  on, for the account the caller is of, and never an older one than it took before (`account-lists.json`). The first
  list of an account is taken only from a browser let in by a code typed at the host, and never refused there, since a
  first one may be true but old; until then only the browsers named go, and all they let in stays. By a list that
  doesn't hold, or without one, the last list taken still counts, and a device that never said who it is stays. The
  answer names those that went and those that stay; with `ask` it only says what would go. Another of the account's
  browsers can vouch for one that went so. A browser that was refused and is let in again by code vouches for nobody
  here. Once a list was taken, a browser that's on the last one can be removed only by another that is, by itself, or
  on the host: `device.refuse` leaves it, though it names it. Whom each one came by is known also once those between
  are gone from here (at most 60 names of each, in `sessions.json`); for one that was let in again, whoever let it in
  last counts. With `ask`, or when the call is refused, the list brought isn't kept either. `device.remove` takes only
  the one named, and says what it had let in; so does `browsers remove`.
  A new link from the host lets one in again.
- **Older hosts and pages:** a host from before this reads past `identity` and has no `device.refuse` (unknown method);
  one that takes it says `identities: 1` in `hello`'s answer or refusal. An older page never says it and works as before.
- A device unused for 90 days is let go (it pairs again); each device's last use is in `device.list`. A connection
  that sends nothing for 30 minutes is closed.
- **Sign out** in the site's account menu forgets the browser's paired hosts (`web/workspace/hostlink/sign-out.ts`):
  its host records, its device keys, its open host connections and any pairing under way, in every tab. The host lists
  the old key until it's removed there or let go, but nothing can use it. Only that menu's Sign out forgets hosts: a
  browser that wasn't signed out there stays paired, so on a shared computer choose it when you're done.
  TimeTravel's versions of the hosts' notebooks and files, which have their text, stay in that browser under the account
  that made them, and aren't shown while it's signed out.

### The relay: what it sees

The relay is a small program anyone can run (`bun host/src/relay/main.ts --origin wss://relay.example --tokens
FILE`); it won't start without a token list or an explicit `--open` (a self-hosted test relay). Hosts and clients
both show a sign-in token: a host when it registers, a client when it asks for a host, before any pipe opens. Everything a client and a host say to each
other through it is Noise ciphertext: it can't read it, change it, or stand in for the host. What it does see:
- the IP address of each socket (kept in memory for the limits below; never logged);
- which host ids are registered, which host id each client asks for, and the account each sign-in token belongs to
  (the token itself is never logged or stored, only its hash in the token list);
- when each pipe opens and closes, to which host id, and how many bytes pass each way (metered per account).

It logs host ids, accounts and refusals, and once an hour each account's pipes and bytes: never a payload, a token
or an address. Its limits: WebSocket connections per IP and in all, registrations per IP per minute, pipes per host
id open at once and opened per minute (a token bucket), frame size (one Noise message), deadlines to register and to accept, pipe idle time, bytes held before the host
accepts, bytes buffered for a slow reader and for all of a host's pipes, and how long a reader may take nothing.

The token list (`--tokens FILE`) is a versioned state file. It holds each token's SHA-256, never the token:

```json
{"v":1,"data":{"tokens":[{"sha256":"<64 hex>","account":"..."}]}}
```

- `sha256`: `printf %s "$TOKEN" | sha256sum`, 64 lowercase hex digits. A token has at least 16 characters; make one with
  `openssl rand -base64 32`.
- `account`: 1 to 200 characters, any name you choose. A client reaches only hosts registered under its own token's
  account, so give a person's host and their clients the same one.
- The file is read again when it changes, so adding or removing a line needs no restart. What a removed
  token has open ends within a few seconds: its host's registration, and every pipe to that host or opened with it. A bad file stops the relay at start. After a bad edit later nobody new is let in until it's
  right again: they're told to come again (4408), not that they aren't allowed. What's open stays open meanwhile.

Two computers that run as one host (a copied folder): the first one there stays while it runs, and the other is kept out
(4410) and asks again, at most a minute apart. Both logs say so, and so does the host's line on the page. The first one
there may be the copy, which then keeps the other out. The way back is a new token: take the host's token out of the list,
put a new one in, and give that one to the host that should run.

A self-hosted Sagebrush site can be the relay itself, with no token file
(`web/cloud/portable/RUNBOOK.md`, section 14).

## P0, foundations

| file | what |
|---|---|
| `src/protocol.ts` | version negotiation at `hello`; the method families each slice owns; bound contexts for wrapped keys (`wrapAad`, `wrapKey`, `unwrapKey`) |
| `src/verbs.ts` | the verb table: each method registered by its own module, in its family, once |
| `src/state-file.ts` | versioned state files: `{v, data}`, migrations, newer versions refused, atomic writes at mode 0600 |
| `src/agents/week-book.ts`, `src/agents/ask-limits.ts` | how the weekly limits of the sign-ins are used: each number with its time; and the programs asked for it, without a turn |
| `src/pool.ts` | several Claude subscriptions used in turn (CoCalc's Auto pool, re-implemented), its file versioned |
| `src/address.ts` | addresses (`place:~/path:line`), one name per file everywhere |
| `src/safe-regex.ts` | the linear-time matcher for patterns agents give watches |
| `test/kit.mjs` | the test kit: temp HOME, free ports, children killed with their process group, a reporter |

## The slices

These are from the landing plan. Each is one to three PRs, reviewed in the usual lanes, with SEC first where it
matters.

| slice | contents |
|---|---|
| P0 | foundations |
| P1 | transport: the Noise channel (master's `web/workspace/fleet/channel`), relay, pairing, sessions (this; the page's side next) |
| P2 | host core: conversations, the Claude Code and Codex drivers, pinned installs, MCP, terminal; the page's `page.ts` split first |
| P3 | install, service, signed upgrades, releases; `sagebrush host` in the `sagebrush` executable |
| P4 | files and addresses on hosts |
| P5 | notebooks on hosts (the host's half: `src/kernels/`, `src/verbs/kernel.ts`, [docs/notebooks.md](docs/notebooks.md)) |
| P6 | agents together: messages, memory, cross-chat reading, search |
| P7 | sensors |
| P8 | open models (Pi's agent loop) and isolation profiles |
| P9 | the store as a Worker (spending cap, retention) |
| P10 | Cloud on hosts |
| P11 | Cloud in the browser and accounts (on master's signed device chain) |
| P12 | later: agents in 3D and in a tab, the needs-you inbox, and more |

## Rules for code here

- **The protocol has one file and one owner.** Methods are named in `protocol.ts`'s families, and their types are
  added there in the slice's own PR.
- **Verbs are registered, never switched on.** Each area's verbs live in `src/verbs/<area>.ts` and register
  themselves in the table, so slices don't edit the same lines.
- **Every state file is versioned** (`state-file.ts`). A file from a newer host is refused, never read as if it were
  older. The prototype's unversioned files are version 0, with a migration.
- **Every wrapped key is bound to its context:** purpose, version, account, which key it is and its generation, and
  whom it's for. A wrap never opens in another slot.
- **No real agent runs in tests.** Suites use stub agents and fake APIs, start hosts in a temp HOME, and kill what
  they started by PID.

## Tests

Each suite says where CI runs it in its `// ci:` header (`scripts/web-tests.mjs` finds `host/**/test-*.mjs`).

    bun host/test/test-protocol.mjs     # or any other suite
    node scripts/web-tests.mjs plan checks.1
