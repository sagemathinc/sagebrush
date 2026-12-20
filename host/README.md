# host/: the Sagebrush agent host

The agent host is the program a person runs on their own computers: laptops, servers and cloud VMs. It runs their
agents (Claude Code, Codex and open models) with their own subscriptions and keys, on their own files, autonomously:
sensors, schedules, messages between agents, and memory. The Agents page connects to it over an end-to-end encrypted
channel.

This folder is landing from a working prototype (fleet2's sb-host, used daily by William in December 2026), slice by
slice. The prototype at `landing-spec-2026-12-20` (host `ce8d52e`, page `10ff4155f3`) is the specification; each
slice is cut fresh from master, not rebased from the prototype. It is licensed like the rest of Sagebrush: Apache-2.0
OR MIT.

## Status: P0, foundations

Nothing here runs a host yet, and nothing a person sees has changed. P0 adds:

| file | what |
|---|---|
| `src/protocol.ts` | version negotiation at `hello`; the method families each slice owns; bound contexts for wrapped keys (`wrapAad`, `wrapKey`, `unwrapKey`) |
| `src/verbs.ts` | the verb table: each method registered by its own module, in its family, once |
| `src/state-file.ts` | versioned state files: `{v, data}`, migrations, newer versions refused, atomic writes at mode 0600 |
| `src/pool.ts` | several Claude subscriptions used in turn (CoCalc's Auto pool, re-implemented), its file versioned |
| `src/address.ts` | addresses (`place:~/path:line`), one name per file everywhere |
| `src/safe-regex.ts` | the linear-time matcher for patterns agents give watches |
| `test/kit.mjs` | the test kit: temp HOME, free ports, children killed with their process group, a reporter |

## The slices

These are from fleet2's landing plan. Each is one to three PRs, reviewed in the usual lanes, with SEC first where it
matters.

| slice | contents |
|---|---|
| P0 | foundations (this) |
| P1 | transport: the Noise channel (master's `web/workspace/fleet/channel`), relay, pairing, sessions |
| P2 | host core: conversations, the Claude Code and Codex drivers, pinned installs, MCP, terminal; the page's `page.ts` split first |
| P3 | install, service, signed upgrades, releases; `sagebrush host` in the `sagebrush` executable |
| P4 | files and addresses on hosts |
| P5 | notebooks on hosts |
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
