# Agents outside

An **agent outside** runs where there is no host of the person's: in another tool, on another computer. It and the agents of its projects write to each other. It has a program there, which keeps a connection to each of the person's hosts through the relay; hosts never dial it.

## Letting one in

A record of kind `outside` ([global.md](global.md)) lets one in. It's signed by a browser of the person's, and passed on between their hosts as every record is. No agent, host or agent outside can make one.

| | |
|---|---|
| `of` | the public key of its channel, made on its computer. The private half never leaves it |
| `name` | up to 34 letters, digits and dashes. Agents write to `name@outside`. No host is called `outside` |
| `computer`, `id` | what that computer calls itself; what the relay knows the agent by |
| `on` | let in, or not any more |
| `projects` | up to 10 ids: whose agents it writes with |
| `until` | the day it ends, only if the person set one |
| `replaces` | the key it had on another computer: its name and what waits for it go to the new one |

- **Whose word counts** is as for hosts: a no from any browser that ever was the person's, until a yes that comes after it; a yes while its browser is theirs, also after it signed out, until it's removed.
- So **removing a browser ends the agents only it let in**. The page finds them before (`hangOn`).
- Each host decides from its own copy, at every call.
- Two let in at once under one name are both kept and told apart by four letters of their id: `tests-abcd`, `tests-efgh`.
- The person has at most 16.
- An end day is said at 7, 3 and 1 days before. After it the agent is still known, and is told that its day has passed.
- Fields a version doesn't know are kept and carried into its own next version; 4 KB in all.
- A host of a version before this one refuses the kind: agents outside reach it once it's updated.

Code: `src/global/outside.ts` (what the records come to), `src/global/hostword.ts` (whose word counts), `web/agents/global/outside.ts` (what the page signs).
