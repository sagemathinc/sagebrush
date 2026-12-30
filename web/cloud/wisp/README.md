# The network relay for Linux in a tab

A page that runs Linux in the browser (unkernel) has no TCP of its own. It opens one WebSocket to this relay, and the
guest's TCP connections travel inside it, in the [Wisp v1](https://github.com/MercuryWorkshop/wisp-protocol) framing.
The relay connects only to the hosts and ports on its list, and only to public addresses. The guest's TLS is end to end:
the relay copies bytes and can't read them.

- `server.mjs`: the relay (Node 24 or later, and `ws`). One source for a VM and for a container.
- `usage.mjs`: the day's byte counts, behind three functions (`read`, `add`, `save`).
- `test-wisp.mjs`: its tests, with nothing outside the machine.
- `test-floods.mjs`: many tiny frames at once from one client.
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
| `CONNECTIONS` | 32 | open at once, in all: allow 12 MiB of memory for each |
| `CONNECTIONS_PER_ACCOUNT` | 4 | |
| `MIB_PER_ACCOUNT_PER_DAY` | 2048 | both ways together, UTC days |
| `MIB_PER_DAY` | 0: no limit | all accounts together. The first time a day passes half of it, the log says so |
| `USAGE_FILE` | none | keeps the day's counts over a restart; its folder must be writable |
| `DRAIN_S` | 0 | how long a stopping relay waits for its open connections |
| `ACCOUNTS_FILE`, `ACCOUNTS=site` or `ACCOUNTS=any` | none: one is required | who may connect: account ids, one a line, `#` for remarks; or whoever the site says (below). `any` is DEV's: whoever has a token |
| `ASK_URL`, `ASK_KEY_FILE`, `BLOCKED_FILE` | none: `ACCOUNTS=site` needs all three, and `MIB_PER_DAY` | the site's https origin; the key the relay asks it with, 32 to 1,024 bytes, base64, never the tokens' key; the accounts shut out. Both files 0400, the relay's own |
| `RELAY_NAME` | none | this relay's host name, which its tokens are signed for. Always set in production |
| `TOKEN_IN_URL` | 0 | 1 also takes the token as `?t=`, for DEV's older page. Never in production |
| `LOG_BLOCKED` | 0 | 1 logs the names of refused hosts, for tests: they say where a person's programs wanted to go. Off in production |
| `INSTALL_HOSTS` | 0 | 1 also lists the hosts for installing software in the guest (npm, Node, GitHub, PyPI, Debian, Claude's downloads). Never in production |
| `PROTO_KEY_FILE`, `PROTO_ORIGIN`, `PROTO_EXPIRES` | none | DEV's prototype page: a second key, for its origins, for at most 7 days. Never in production |

A setting it can't read stops the start. The limits count one instance: two relays count apart.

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

## Stopping

On SIGTERM with `DRAIN_S`, the relay takes no new connections, `/health` answers 503, and the open ones go on until they
end or the time is up. Then it closes those left with **4503**. A new connection with a good token during that time is
closed with 4503 at once. No other end uses this code: it means "ask for a new token and dial again". A second signal
ends the wait. Without `DRAIN_S` it is the same, with no wait.

## A client that doesn't read

What waits for it is counted in bytes and in packets. At 1,024 packets or 4 MiB the relay stops reading its streams, and at
1,024 packets the client too, until it has read. Pings count like any packet. At most 32 name lookups run at once for
one connection, closed streams' included.

## A closed stream's last bytes

When a client closes a stream, or the host ends its side, the host still gets every byte the client sent, and then the end:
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
