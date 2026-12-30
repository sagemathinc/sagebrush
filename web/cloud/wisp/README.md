# The network relay for Linux in a tab

A page that runs Linux in the browser (unkernel) has no TCP of its own. It opens one WebSocket to this relay, and the
guest's TCP connections travel inside it, in the [Wisp v1](https://github.com/MercuryWorkshop/wisp-protocol) framing.
The relay connects only to the hosts and ports on its list, and only to public addresses. The guest's TLS is end to end:
the relay copies bytes and can't read them.

- `server.mjs`: the relay (Node 24 or later, and `ws`). One source for a VM and for a container.
- `usage.mjs`: the day's byte counts, behind three functions (`read`, `add`, `save`).
- `test-wisp.mjs`: its tests, with nothing outside the machine.
- `ledger.mjs`: the limits counted over several instances together (below); `asks.mjs`: how the relay asks it.
- `test-ledger.mjs`: the ledger's tests, in a database in memory; `test-asks.mjs`: two relays with one ledger.
- `ledger-do.mjs`: the ledger as a Durable Object; `test-ledger-do.mjs`: it, in the Workers runtime.
- `test-held.mjs`: many clients that don't read, at once.
- `test-floods.mjs`: many tiny frames at once from one client.
- `test-many.mjs`: more than 1,024 busy streams at once.
- `test-ledger-worker.mjs`: the ledger's server, and a relay with its address and key.
- `front.mjs`: what stands in front of a relay in a container (below); `test-front.mjs`: its tests, in the Workers runtime.
- `test-last-bytes.mjs`: a stream that is closed right after its last bytes.
- `load.mjs`: many clients at once, some of which don't read; it reports the relay's memory.

Nothing here is deployed by a workflow.

## Settings (environment)

| Name | Default | What |
| --- | --- | --- |
| `ORIGINS` | none: required | the pages that may connect, comma-separated, each compared whole |
| `KEY_FILE` or `RELAY_KEY` | `/etc/sagebrush-relay/hmac.key` | the key its tokens are signed with, 32 bytes or more, base64. Never both |
| `HOST`, `PORT` | `127.0.0.1`, `8787` | where it listens (a container usually needs `0.0.0.0`) |
| `PRODUCTION` | none | 1 refuses to start with any setting for tests or DEV, or without a name, a key file, a usage file and an accounts' file or `ACCOUNTS=site`; it listens only on a socket systemd holds (`LISTEN_FDS`) |
| `CONNECTIONS` | 32 | open at once, in all, 100 at most: allow 12 MiB of memory for each, beside `HELD_MIB` |
| `HELD_MIB` | 512 | what may wait, unsent, for all clients together (below) |
| `CONNECTIONS_PER_ACCOUNT` | 4 | |
| `MIB_PER_ACCOUNT_PER_DAY` | 2048 | both ways together, UTC days |
| `MIB_PER_DAY` | 0: no limit | all accounts together. The first time a day passes half of it, the log says so |
| `USAGE_FILE` | none | keeps the day's counts over a restart; its folder must be writable |
| `DRAIN_S` | 0 | how long a stopping relay waits for its open connections |
| `ACCOUNTS_FILE`, `ACCOUNTS=site` or `ACCOUNTS=any` | none: one is required | who may connect: account ids, one a line, `#` for remarks; or whoever the site says (below). `any` is DEV's: whoever has a token |
| `ASK_URL`, `ASK_KEY_FILE`, `BLOCKED_FILE` | none: `ACCOUNTS=site` needs all three, and `MIB_PER_DAY` | the site's https origin; the key the relay asks it with, 32 to 1,024 bytes, base64, never the tokens' key; the accounts shut out. Both files 0400, the relay's own |
| `LEDGER_URL`, `LEDGER_KEY_FILE`, `LEDGER_NAME` | none: all three or none | the ledger that counts for several relays together (below): its https origin; its key, 32 to 1,024 bytes, base64, no other key; this instance's own name, which no other may have (letters, digits, - and _) |
| `RELAY_NAME` | none | this relay's host name, which its tokens are signed for. Always set in production |
| `TOKEN_IN_URL` | 0 | 1 also takes the token as `?t=`, for DEV's older page. Never in production |
| `LOG_BLOCKED` | 0 | 1 logs the names of refused hosts, for tests: they say where a person's programs wanted to go. Off in production |
| `INSTALL_HOSTS` | 0 | 1 also lists the hosts for installing software in the guest (npm, Node, GitHub, PyPI, Debian, Claude's downloads). Never in production |
| `PROTO_KEY_FILE`, `PROTO_ORIGIN`, `PROTO_EXPIRES` | none | DEV's prototype page: a second key, for its origins, for at most 7 days. Never in production |

A setting it can't read stops the start. The limits count one instance: two relays count apart, unless they have a ledger.

## The door

A WebSocket to `/`, from a page of `ORIGINS`, offering two subprotocols:

    new WebSocket("wss://RELAY/", ["sagebrush-wisp.v1", "t." + token])

The relay answers with the first and never repeats the second, so the token is in no address. The token is `account.expiry.signature`: the expiry in Unix
seconds, at most 15 minutes ahead, and `base64url(HMAC-SHA256(key, RELAY_NAME + "\n" + "account.expiry"))`. It is checked once, at the door;
a connection then lives at most 6 hours. It is good for one relay only, because each has a key of its own and its name
is in the signed text (without `RELAY_NAME`, DEV's older form: `account.expiry` alone).

The account must also be in `ACCOUNTS_FILE`, which the relay reads again at every new connection.

With `ACCOUNTS=site` the relay asks the site instead: `POST /api/relay/may` with the account's id and the key of
`ASK_KEY_FILE`. So the tokens' key alone lets nobody in whom the site wouldn't. An answer is good for 10 seconds. While
connections are open it asks again every 5 minutes, and an account that may no longer is let go with **4402**:
"no plan, or it ended"; so is one that dials without. Without an answer
nobody new gets in (503); an open connection goes on until the last yes is an hour old, and then ends with 4503. Every
answer counts for all of the account's open connections, whichever of them it was asked for.

Refusals: 401 (token), 403 (origin), 429 (the account's connections or bytes), 503 (the relay's own limits).

## The off switch

`ACCOUNTS_FILE`, on the relay's own machine: it works when the site is down, and it holds over a restart.

- **One account off:** take its line out. A new connection is turned away at once; its open ones close within 2 seconds.
- **Everybody off:** empty the file, or remove it.
- A file that can't be read, or with a line that is no account id, means nobody.

With `ACCOUNTS=site` the file is `BLOCKED_FILE`, the other way round: a line shuts that account out, whatever the site
says, and the one word `everybody` all of them. Empty, it shuts out nobody. It must exist: gone, unreadable or with a line that is no account id,
it still means nobody gets in.

Both a connection that is closed this way and a new one from an account that is off, with a good token, end with **4403**:
"off for this account, don't dial again".

### In front of a container

`front.mjs` lets three things through to the relay: a WebSocket on `/`, and `GET` of `/health` and `/ready`, all without a query. Everything
else is 404 and doesn't reach the container. Of a WebSocket's headers, the relay gets the page's origin and the protocols, with the
token in them; so `TOKEN_IN_URL` has no use there. When the relay can't be reached the answer is 503. **Whatever starts the
containers has to send every request from outside through it**, but for the switch's own way in, which goes to no container. The switch
asks `/list` from within.

### The off switch in containers

A container's disk is empty at each start, so there the list lives in one place, the switch (`switch.mjs`, `switch-worker.mjs`), and
is brought to every relay as its `BLOCKED_FILE`. Neither the ledger nor the site is asked. **Written and tested, not deployed; what
starts the containers isn't written yet.**

- The list has a number, the file's first line: `# list 17`. It only rises. Neither a container nor the relay takes a lower one, and
  what is malformed or empty changes nothing. Once a relay has read a list with a number, a file without one means nobody.
- A list counts as there when **the relay** says so: `GET /list` reads the file, ends the connections that it shuts out, and answers
  its number and the file's SHA-256, so that another list of the same number isn't taken for it.
- The image's file says `everybody`. So a new container lets nobody in until it has a list.
- A relay that doesn't confirm in time is **stopped** if the change shuts somebody out whom it may still let in. A change that only
  lets somebody in is tried again instead, every 20 s. (How long "in time" is has to be measured on a real container.)
- The switch is away: containers go on by their copies, however long, also those that start again. One without a copy lets
  nobody in. After two answers missing in a row, within a minute, a person is told; how that reaches them has to be decided.
- A container whose own object doesn't answer is named to the person, and compares its list by itself within 20 s of being back.
- The switch remembers the lists that it gave out. If a container has one that it doesn't know, the switch was set back or has lost its
  storage. It then joins every such list with its own, whatever its number and whichever comes first: who is off in any of
  them stays off, under a number above all. Somebody may have been let in again on purpose in a list that was lost; that can't be
  told, so the accounts in which the lists differ stay off, and `shut.mjs` names them until a person says `off` or `on` of each. A person is
  answered after that, with the list that the relays confirmed.
- A container replaces its list only by the switch's answer to its own question, in which it says which one it has. The switch
  has kept that one by then, so nothing is forgotten, whichever message is lost and whatever starts again meanwhile. What a person
  says only makes the containers ask at once.

A person changes it from their own computer, with `SWITCH_URL` and `SWITCH_KEY_FILE` (the switch's own key, which no program holds):

    node shut.mjs look
    node shut.mjs off ACCOUNT        node shut.mjs on ACCOUNT
    node shut.mjs off everybody      node shut.mjs on everybody
    node shut.mjs forget CONTAINER   (one that is no more)

It prints the list and what each container says: `has it`, `not running`, `stopped`, or, with exit code 1, `not yet`, `no answer`, `couldn't ask the switch`,
`could not be stopped`, `has another list`, `no list yet`. The same word again tells the list again. `on everybody` leaves those off that are off by themselves. At most 1,000
accounts. The key is changed as the ledger's is, with `SWITCH_KEY_NEXT`.

If the switch itself is away and somebody has to be shut out, stop the containers at Cloudflare and take away the Worker's route: that
ends everybody's connections. The exact steps belong here once they were tried on a test container.

## `/health` and `/ready`

- `/health`: 200, `ok`, while the relay runs; 503, `draining`, while it stops (below). Something else means that it has to be started again.
- `/ready`: 200 when somebody new can get in, else 503, `not ready`. Why is only in the log (`ready`), a line for each change that it
  is asked about: `draining`, `switched off` (everybody, or the list can't be read), `no answer from the ledger`, `no answer from the site`, `busy`
  (all places taken), `daily bytes of all accounts`, `full` (the ledger has no place left for all relays together). `no answer from the ledger`
  lasts until it answers; the ledger is asked all the time. What the site said, and the ledger's `full` or `daily bytes`, count for
  a minute: with nobody connected, both are asked about people only when somebody dials. It speaks for this relay alone. A person has
  to hear of it, but a restart helps with none of them, and would end the open connections.
- `/list`: the off switch's list that is in force, its number and hash (above), or 503. For the switch alone: `front.mjs` lets nobody else ask it.

## Stopping

On SIGTERM with `DRAIN_S`, the relay takes no new connections, `/health` answers 503, and the open ones go on until they
end or the time is up. Then it closes those left with **4503**. A new connection with a good token during that time is
closed with 4503 at once. No other end uses this code: it means "ask for a new token and dial again". A second signal
ends the wait. Without `DRAIN_S` it is the same, with no wait.

## The ledger

`ledger.mjs` counts connections and bytes for several instances as one, so that a person's limit is the same however many
there are. It is written for one Durable Object and needs only SQL and a transaction. `asks.mjs` is the relay's side of it.
**No deployed relay has one yet.** Without `LEDGER_URL` the relay counts for itself.

- An instance sends one message at a time: the connections it holds, with the bytes of each since it opened, and those
  that closed. A message sent twice counts once; one that comes late changes nothing.
- The answer says up to how many bytes each connection may go before the relay asks again (a portion), or why it must end.
- What it allows is good until the UTC day ends, and the answer says how long that is; the relay counts it from when it
  sent the message. At midnight an open connection waits until the relay has asked again, so nothing allowed on one day is
  used on the next. What was used before midnight doesn't count for the new day, except what moved while a message was
  on its way over midnight: at most one portion for each connection.
- The site licences together have fewer places than there are, and each licence no more than its own limit, so whoever pays
  for themselves still finds a place.
- An instance that says nothing for the length of a lease loses its places. What they had been allowed counts as used, so
  the day's count is never too low, and too high by at most one portion for each lost connection. If it was only cut off and tells
  later that day what a connection used, that counts instead.
- **It decides nothing else.** The host list, the tokens and the off switch stay in the relay, which asks nobody for them:
  they work while the ledger is away.
- **While the ledger is away** nobody new gets in (503, "no answer from the ledger"). An open connection moves what it was
  still allowed and then waits, without losing a byte, until the ledger answers. One that waits for 15 minutes is idle, and
  ends.
- This instance's own limits, in the table above, hold as well.
- As a Durable Object it reads its limits from `LEDGER_LIMITS`, one JSON text with every limit that `ledger.mjs` names. With
  one missing or malformed it answers nobody, so nobody new gets in. It doesn't check who calls it: the Worker in front does.

### The ledger's server

`ledger-worker.mjs` is a Worker of its own (`wrangler.jsonc`) with one route, `POST /`, and the one Durable Object. It answers
only who sends its key, `LEDGER_KEY`, and refuses pages. Key and length are checked before the message is read and before
the object wakes. It logs nothing. It stores account ids with today's bytes, the open connections (account, licence label,
bytes) and the relays' names: no host names, no addresses, no content. **It isn't deployed.** Creating it, its route, its
key and its limits is a person's decision. In production it has no other address than its own route.

**To change the key**, without stopping anybody:

1. set the new key as `LEDGER_KEY_NEXT`: both are good now;
2. give each relay the new key in its `LEDGER_KEY_FILE`, and restart it with `DRAIN_S`;
3. set the new key as `LEDGER_KEY`, and delete `LEDGER_KEY_NEXT`. The old one is worth nothing now.

If a key got out, do the three steps at once.

**If the ledger is away**, nobody new gets in anywhere. `/ready` then answers 503, and the log says why (`ready`, `asksTheLedger`).
`/health` stays 200, since a restart of the relay wouldn't help. Whatever watches `/ready` has to tell a person when it isn't
200 for a minute. A relay that had no
answer asks again every second, so `/ready` is 200 again soon after the ledger is back. A relay that nobody uses asks
nothing, so it says so only once somebody has tried to connect.

**To go back to counting alone**, when the ledger stays away: take `LEDGER_URL`, `LEDGER_KEY_FILE` and `LEDGER_NAME` out of each
relay's settings and restart it. It lets people in at once, by its own limits in the table above. Several relays then count
apart, so together they allow as many times those limits as there are relays: lower `CONNECTIONS` and `MIB_PER_DAY` first
if that is too much. Put the three settings back, and restart, when the ledger answers again.

## A client that doesn't read

What waits for it is counted in bytes and in packets. At 1,024 packets, or 4 MiB, the relay stops reading its streams, and at
1,024 packets the client too, until it has read. Pings count like any packet. At most 32 name lookups run at once for
one connection, closed streams' included.

All clients together may have `HELD_MIB` waiting, and one may have as much as there is room left, 4 MiB at most and 64 KiB in
any case. So when many stop reading, less waits for each of them, and there is still room for one that reads. **Nobody is
closed for it**: a client that doesn't read finds its downloads standing still, and they go on when it reads again. After 15 minutes
without a byte it ends as idle. The log says `manyDontRead` when room gets tight, and at the stop the most that ever waited.

The relay's memory is more than that: measure it with `load.mjs`, which takes `HELD_MIB` too. Not counted are Node's own buffers, what
the operating system keeps for each socket, and uploads that wait for a host that doesn't read (at most 4 MiB
for a connection).

## A closed stream's last bytes

When a client closes a stream, its host still gets every byte the client sent, and then the end:
also when the host's name isn't known yet. (Wisp says that a CLOSE closes the stream and its socket at once, and nothing of
bytes still on their way; a program that sends something and closes means it to arrive.) The relay lets go of the socket when
the host has closed too, or else:

- while it still has bytes for the host: 5 minutes after the system last took one. A slow host that goes on reading has as long as it needs;
- once the system has them all: 5 minutes after the last one.

If the client itself has gone, these are 1 minute and 10 seconds. Nothing the host sends makes them longer. If the relay ends the
connection (an account that is switched off, a limit), nothing more goes out for it.

What the host still sends is thrown away: 256 KiB at once, then 256 KiB a second. It isn't cut off for sending, as it would lose what
it hasn't read yet; only a host that was never sent anything is.

Until then the bytes count for the client's connection, 4 MiB in all, and the connection keeps its place. At most 32
closed streams wait for one connection. Where the relay gives up with bytes left, the host sees a reset, never an end that
looks like the real one.

## Many tiny frames

Small answers to one read go out in one write. After 512 packets and pings in one turn of the event loop the relay reads
nothing more from that client for 50 ms, so that the others have their turn. A client that keeps to its credit doesn't get
there. A message in empty pieces that never ends, which no browser sends, closes the connection.

## Many busy streams

Node takes sockets 1,024 at a time and, while that many are ready, begins again up to 48 times before it does anything else.
So after 1,024 reads from hosts in one turn of the event loop, each further stream that is read is paused until the next
turn, or until its client, which had too much waiting, has room again. Nothing is lost and nobody is closed. With fewer busy streams nothing is paused for this.

## What the host list is, and what it is not

**The list limits abuse and cost. It is not a barrier against data leaving the guest.**

- **A host on a CDN can reach the CDN's other sites.** The relay resolves a listed name and connects to that address;
  the guest then names any site it likes inside its own TLS. Tested on December 22, 2026: the Debian and PyPI hosts reach
  any site on Fastly, and GitHub's content hosts reach GitHub's own, Pages included. The hosts then listed on
  Cloudflare, Anthropic's and Google's fronts refused a foreign name. Checking the name in the TLS handshake would not close
  this, because the one inside can still differ. So those are listed only with `INSTALL_HOSTS=1`;
  the hosts listed otherwise are the seven the agents' programs sign in to and work with.
- **Listed services take uploads from any account** whose token is typed into the guest.

So a guest can send what it can read to anyone. What it can read is the bound that holds, and the page sets that.

## Logs

One JSON line per connection (account, bytes, seconds, streams, host names, why it ended) and one per refusal. Never a
payload, a token, a URL or a client's address. A proxy in
front must not log request headers either (nor addresses, with `TOKEN_IN_URL=1`): the token is in them.
