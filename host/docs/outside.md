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

## Its connection to a host

- Its program dials each host through the relay, proves its key as a host does, and says that it's an agent outside. The host answers on that connection and tells it when there's something new, so nothing is asked again and again.
- A key that is a browser's or a host's here is that, and never an agent outside. One that isn't let in is told why: the person ended it, its browser was removed, its last day has passed, nobody let it in, or this host works with none of the person's others.
- It may make ten calls (`src/verbs/outside.ts`) and no other: who's there, messages both ways and what became of them, and the signed records it decides by (browsers, hosts, its own, its projects' names).
- What isn't let in any more loses its connection at once, and is asked about at every call.
- **Its key in two places.** One program with a key is connected at a time: a second is refused while the first answers. Each connection is given a ticket, shown at the next. A copied folder shows an old one: the page and the agent are told that its key was used from another place. A folder put back from a backup looks the same, so nothing is refused for it.

## Messages

Between it and the agents of its projects, by name: `tests` or `tests@studio` from outside, `sagebrush@outside` from a host.

- **To it**: a message waits on its sender's host until the program says that it's on its own disk. Then the sender hears "on its computer". That it was read is a step of its own, and `list_agents` says how many of one's messages aren't yet. One that waits is given again under the same id until the program says it has it.
- **From it**: as from another host ([memory.md](memory.md), On another host). It arrives as that agent's words, quoted, and begins a turn by itself, or waits in the queue. Its sender hears what became of it, and how the turn ended: completed, failed, stopped by the person, or cut off.
- What an agent writes to it during the turn that had its message is an answer to that message (`re`).
- The guards are the ones between hosts: the same text a third time in a row is refused; 30 a minute; 250 a day to one agent. So are the person's pause and the check for credentials.
- On another computer (`replaces`), what waited on hosts goes to the new one. What was on the old computer's disk stays there, readable.
- Once it's ended, what waited for it is over, and its sender's conversation says so. After its last day it waits, for the person can let it in for longer.

Code: `src/messages/outside.ts` and `src/verbs/outside.ts` (messages and calls), `src/peers/peers.ts` (who's let in now), `src/global/outside.ts` (what the records come to), `src/global/hostword.ts` (whose word counts), `web/agents/global/outside.ts` (what the page signs).
