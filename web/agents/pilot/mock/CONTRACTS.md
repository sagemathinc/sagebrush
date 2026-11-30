# The pilot's mock fleet: its API, and how close each shape is to the real one

`mock/index.ts` is the whole fleet in the page: hosts, pairing, pools, agents, turns, messages, signed ops and the audit, on a fake clock. Nothing here touches the DOM or the network. `mock/types.ts` holds the shared types; the shell and the chat pane import them from there.

```ts
import { createMockFleet } from "./mock/index.ts";
const fleet = createMockFleet();                    // live: real time x clock.speed()
const test = createMockFleet({ manual: true });     // tests: test.clock.advance(ms)
```

`bun web/agents/pilot/mock/selftest.ts` runs every flow below on the manual clock.

## Reading

| | |
|---|---|
| `fleet.hosts`, `agents`, `pools`, `audit`, `messages`, `pairings`, `approvals`, `questions`, `records` | copies of the current state |
| `fleet.turnEvents(agentId)` | that agent's `TurnEvent`s so far (`web/workspace/agent-chat/events.ts`), seq 1, 2, 3...; apply them to a `Thread` with `apply()` |
| `fleet.logs(agentId)` | the host's log lines for that agent |
| `fleet.load(agentId)` | resolves once that agent's turn events and logs are here (the real fleet fetches them when the agent's pane opens; the mock has them all) |
| `fleet.query(name, args)` | big or paged reads the page doesn't keep: `audit` (`{ before?: seq, limit? }`, newest first) and `records` (`{ state?, after?: the last record id of the previous page, limit? }`, newest first); an unknown name rejects `bad_op` |
| `fleet.subscribe(fn)` | every change as a `FleetEvent`; returns an unsubscribe function |
| `fleet.clock` | `now()`, `speed(x)`, `pause()`, `resume()`, `advance(ms)` (manual clocks) |
| `fleet.scenarios`, `fleet.scenario(name)` | the error and team scenarios (below) |

`FleetEvent` is one of these:

| `type` | payload |
|---|---|
| `host` | `host` |
| `pairing` | `pairing` |
| `pool` | `pool` |
| `agent` | `agent` |
| `turn` | `agent` (its id) and `event`, a `TurnEvent` |
| `message` | `message` (each change of its `state`) |
| `approval` | `approval` (`awaiting-device`, then `signed`) |
| `audit` | `entry` |
| `log` | `agent` and `line` |
| `question` | `set` (each change of a `QuestionSet`) |
| `record` | `record` (each change of a `NeedsYou` record) |
| `scenario` | `name` |

## Acting

`fleet.act(op, args)` returns a Promise. It resolves with the op's result, or rejects with `{ code, message }`, which the UI shows as is. Any op marked person-signed below takes `signedBy: "page"` in its args when the page signed it with its own device key: the mock then skips its own "confirm on your device" step (the page records the op with `ops.record-signed`).

| op | args | result | person-signed |
|---|---|---|---|
| `pair.start` | `{ kind: "this-computer" \| "vm" }` | `Pairing` (its `code` and the `command` to run on the host) | |
| `pair.host-ran` | `{ code, name? }` | `Pairing`, now `asked`, with the host's name and fingerprint (the demo's stand-in for running the command) | |
| `pair.approve` | `{ code }` | `Host` | yes (`pair`) |
| `pair.cancel` | `{ code }` | `null` | |
| `agent.start` | `{ host, harness: "claude" \| "codex", name?, pool?, budgetPerDay? }` | `Agent` (`provisioned`, then `idle`) | yes (`widen`: the grant adds it) |
| `agent.send` | `{ agent, text, mode?: "steer" \| "queue" }` | `Message` | |
| `agent.answer` | `{ agent, id, decision: "once" \| "always" \| "deny" }` | `null` | `always` is recorded as a signed permission change |
| `agent.stop` | `{ agent }` | `null` (the turn ends `interrupted`, code `stopped`) | yes (`stop`) |
| `agent.pause`, `agent.resume` | `{ agent }` | `null` | yes |
| `agent.restart` | `{ agent }` | `null` | |
| `agent.archive` | `{ agent }` | `null` (the agent never runs again; its home is archived) | yes (`archive`) |
| `agent.set-budget` | `{ agent, perDay: number \| null }` | `null` | recorded |
| `agent.set-permissions` | `{ agent, mode: "ask" \| "allow-listed" \| "allow-all", allowed?: string[] }` | the new permissions | yes, when it widens |
| `message.post` | `{ from, to, body, inReplyTo? }` (agent ids) | `Message` (`route: "local"` on one host) | |
| `ops.record-signed` | `{ op, subject, statement, keyId, sig }` | `AuditEntry` with its `receipt` (an op the page signed with its own device key) | the page's own |
| `host.set-online` | `{ host, online }` | `null` | |
| `host.revoke` | `{ host }` | `null` | yes (`revoke`) |
| `pool.set-state` | `{ sub, state: "ok" \| "login-expired" \| "exhausted" }` | `null` | |
| `pool.renew-login` | `{ sub }` | `null` | |
| `question.ask` | `{ agent, title, questions, blocking? }`, or `{ agent, title, text, approval: true }` | `QuestionSet` (revision 1), and a `question` or `approval` record | the agent's own op |
| `question.revise` | `{ set, questions, note }` (all the questions, as they now are) | `QuestionSet` | the agent's own op |
| `question.withdraw` | `{ set, note }` | `QuestionSet` | the agent's own op |
| `question.answer` | `{ set, revision, values: { [questionId]: { choice: string[], text } } }` | `QuestionSet`, answered; the agent gets the answers as a message from the person, naming the revision | yes (`answer`) |
| `question.decline` | `{ set }` | `QuestionSet`, declined; the agent is told | |
| `record.open` | `{ kind: "service" \| "policy", agent?, host?, title, detail?, ref? }` | `NeedsYou` | the host's own op |
| `record.resolve` | `{ id, action: "dismiss" \| "restart" }` (restart: a service only) | `NeedsYou`, resolved | `restart` (`approve`) |
| `clock.speed` | `{ x }` | the speed | |

Error codes: `not_found`, `bad_form`, `bad_state`, `bad_op`, `host_offline`, `login_expired`, `pool_exhausted`, `budget`, `paused`, `archived`, `not_running`, `stale_revision`, `set_closed`, and `internal`.

## Needs you

Everything the fleet asks of the person is one list of `NeedsYou` records (`fleet.records`, newest first), whatever its kind:

| kind | opened when | closed when | `ref` |
|---|---|---|---|
| `question` | an agent asks (`question.ask`) | answered, declined or withdrawn (the record's state says which); a revision that changes an answered question opens it again | the `QuestionSet` |
| `approval` | an agent asks for an approval (`approval: true`): one question, Approve or Not now, answered with one click | answered | the `QuestionSet` |
| `permission` | a turn asks permission (an `attention` event) | answered, or its turn ends | the attention id |
| `host` | a host goes offline | it's back, or revoked | the host |
| `pool` | a pool needs signing in again, or is at its limit | it's `ok` again | the pool's `sub` |
| `service`, `policy` | the host opens it (`record.open`): a supervised service died, a policy blocked an agent | the person dismisses it, or restarts the service (`record.resolve`) | the host's own |

A question set's rules (`mock/questions.ts`, both sides use them):
- An answer is to one revision. It is refused (`stale_revision`) when a question changed since that revision. A question changed if its text, kind or option labels did; a new header, description or recommendation alone doesn't count.
- Every current question needs an answer (a choice, or words): `bad_form` otherwise. A choice is one of the question's option labels, without repeats; at most one for a single choice, exactly one for an approval, none for a text question. The person's own words may go with any.
- What the person signs is what is stored: the answers are checked and copied before signing, and the signed statement binds the set id, the revision and those answers.
- A set that isn't open takes no answer (`set_closed`), and a withdrawn one takes no revision.
- A revision that only drops questions leaves an answered set answered. A set a revision opens again keeps its earlier `answer`, which the page offers as drafts.
- An archived agent's set can't be answered (`archived`); it stays open.

A turn ends with a `turn_finished` event. Its `outcome` is `completed`, `interrupted` or `error`, and its `code` is `budget`, `stalled`, `stopped` or `host_offline`. A permission prompt is an `attention` event of kind `permission`, open until `agent.answer`. A rate-limit report is a `turn_state` line plus the agent's `spendToday`.

## Scenarios

| name | what it does |
|---|---|
| `normal` | clears every error below |
| `team` | 3 agents on the VM (a coordinator, an implementer and a tester) sharing its project directory and messaging over the host's local bus; you give the coordinator one task and watch |
| `host-offline` | the VM goes offline: its running turns end, and new messages wait (`waitReason: "host_offline"`) until it's back |
| `login-expired` | the Claude pool's logins need signing in again (`pool.renew-login`) |
| `pool-exhausted` | the Codex pool is at its usage limit |
| `turn-limit` | an agent's next turn stops at its daily budget (code `budget`) |
| `stalled` | the next turn goes silent and is stopped after the stall window (code `stalled`) |

## Real today, or design-only

| shape | status |
|---|---|
| `Host` (id, fingerprint, certificate, grant generation `gen`, revoked) | **real**: sagebrush-agent's host store and the fleet Worker's `fleet_hosts`, `fleet_grants` |
| `Pairing` (code, the host's request, the person's approval, the host certificate) | **real**: the pairing exchange (`web/cloud/fleet/pairing.ts`); `pair.host-ran` stands in for the host running `sagebrush-agent pair` |
| `Pool` and `Profile` (subscriptions, logins, 5-hour utilization, reset time) | **real**: the host's pool policy and the advisor (`lib/fleet/host/pool.mjs`, `profiles.mjs`, `advisor.mjs`) |
| `Agent` registry states (`provisioned`, `running`, `stopped`, `start_failed`, `deleted`, shown here as `archived`) | **real**: `lib/fleet/host/registry.mjs`; `idle`, `stopping` and `paused` are page states |
| daily budget, stall window, `turn_failed` reasons `budget`, `stalled`, `stopped` | **design** (the turn runner's limits, d1-d3, both review lanes clear); no code yet |
| `TurnEvent`s | **real** event kinds (`web/workspace/agent-chat/events.ts`); the host turn runner that produces them for a host agent is **design** (P3) |
| `Message`, mid-turn delivery, `in_reply_to`, acks, redelivery | **design** (M7 messages; the host side is P4) |
| `route: "local"`, the team scenario | **design-only**: team mode doesn't exist; see the team-mode note |
| `Approval` and signed ops (pair, widen, stop, pause, revoke) | **real** as person-signed chain ops and grants; the demo's "confirm on your device" step stands in for the device key |
| `QuestionSet`, `NeedsYou`, the `question.*` and `record.*` ops | **design** (team-mode §8 records; the agreed contract for the M1 inbox): the host's records store, and the `ask` command any agent can call, whose answer goes out as an agent-network message until the host bus lands |
| `AuditEntry` | **partly real**: the host's audit log and the chain exist; one merged feed for the page is **design** |
| permission prompts (`attention`, allow once/always/deny) | **real** in the assistant-mode chat; for host agents **design** |
| cost (`spendToday`, the 5-hour utilization share) | **real** measure (the advisor's); per-agent daily totals are **design** |
