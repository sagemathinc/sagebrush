# How a browser reaches the host

A paired browser has three ways in. All carry the same encrypted channel (Noise, `src/link/channel.mjs`): the host proves
the key that was in its pairing link, the browser its device key, and the host decides by that key alone who it is and
what it may do. Nothing under the channel is trusted, on any way.

- **The relay** (`src/link/relaylink.ts`): works from anywhere, and is as far away as the relay is.
- **The host's own port** (`src/link/loopback.ts`): for a browser on the same device.
- **A direct connection** (`src/link/direct.ts`): a WebRTC data channel, straight over the network between the two.

A page starts with the relay, or with the port where the browser lets it without asking. The host says in its answer to
`hello` which port it listens on and whether it takes that page there, and over the relay whether it takes direct
connections. The page then tries the better ways, goes over to one that works, and back to the relay when it breaks. One
that only doesn't answer keeps its calls for up to 10 seconds, with the relay opened beside it meanwhile: the host may be
standing still. One that breaks is replaced by whichever answers first, the relay or the host's port; what was asked
meanwhile waits for it. Two calls whose order counts (messages to a chat, changes to the same file or notebook) keep it while
the page goes over: the later one waits until the earlier has been answered on the way it went, or is known to be lost.
The page's rules are in `web/agents/page/host-way.ts` and `host-live.ts`.

If the host refuses a page on its own port, its log says so once. The log gives the install command that would allow it only
for a page a paired browser named.

## Direct connections

The page offers one over its connection through the relay (`link.offer`, `src/verbs/link.ts`), and the host answers with
its side. Both send a few checked fields and no SDP (`src/link/direct-offer.ts`).

- **Who**: only a paired browser, connected through the relay. Inside the data channel the handshake is made again, and
  the device key has to be the one that offered.
- **Where the host sends its checks**: at most 8 addresses an offer, UDP, port 1024 and up. Public addresses, and private ones
  only on a network the host is on itself. Never loopback, link-local, multicast or broadcast addresses, and never a name.
  Some networks (a university's, say) use public addresses inside: those count as public here, so a paired browser can have
  the host send its checks to a machine there, too. `--direct off` is the way to rule that out.
- **Where the browser sends its**: the page gives it the host's addresses by the same rule. It isn't told the networks its
  device is on, so any private address may be one of them.
- **How many**: 6 offers a minute from a device and 20 in all; 8 connections of a device and 32 in all.
- **What listens**: nothing, until an offer is taken. A connection that isn't up in 10 seconds is closed, and so is an
  attempt whose relay connection closes. Removing a device ends its connections and attempts at once.
- **What runs**: the WebRTC library ([werift](https://github.com/shinyoshiaki/werift-webrtc), MIT) reads what anybody on
  the network may send, so it runs in a process of its own: if it fails, direct connections end, their pages go on through
  the relay, and no agent's turn is touched. The host checks all it says, and ends it if it says something it never should.
  It's given none of the host's keys or tokens and nothing of its environment, but it isn't shut in: it's a process of the
  same user, and what that user can read, it could. It ends when nothing uses it.

`--direct` sets it:

| value | what |
|---|---|
| `on` | the default. Both sides ask Cloudflare's public STUN server (`stun.cloudflare.com:3478`) which address they are seen from, so that they can meet across two home or office networks: both at each try, and Chrome about every 10 seconds for as long as the direct connection lasts. It learns those two addresses and when they asked, nothing else. Neither the page nor the host asks anybody first |
| `local` | no server is asked: only over a network both are on. The host sends its checks only to addresses on its own networks, takes the page's checks only from there, and gives the page no other address of its own; the page sends its checks only to private addresses. What it leaves out: a host whose address on that network is a public one, and one whose interface names no network but its own address (some VPNs) |
| `off` | none are taken |

There's no TURN server: where no direct way is found, the relay is the way. A firewall on the host's computer that drops
incoming UDP can be the reason, on the same network too: browsers keep their local address to themselves, so there the
browser has to reach the host first.

## What a browser allows

A page from the internet (https://sagebrush.space, say) may not go everywhere. In Chrome 157:

| way | |
|---|---|
| the relay | works |
| the host's own port | only once the person has allowed this site "Apps on device" (`loopback-network`); then an https page may use `ws://127.0.0.1` |
| a direct connection | works, on the same network and on the same device too, and nothing has to be allowed |

Safari lets no https page use `ws:` to its own device, so there it's the relay or a direct connection. Direct connections
haven't been tried in Safari or Firefox; where one doesn't come up, the relay goes on.

The page never has the browser ask for this by itself. It tries the host's own port only where that is allowed already, and
otherwise goes on by a direct connection or the relay, without a word. (A host whose link has no relay can only be reached
by its port, so there the person is told what the browser is about to ask.)

Chromium also has a rule, not turned on as of version 157, by which a direct connection to an address of the local network
needs a permission too (`local-network`). Where it's on, the browser asks once at most in the life of a page; until the
person allows it, the host's private addresses are left out of later attempts, and the relay goes on.

A site's Content-Security-Policy has to allow its relay (`connect-src`, `'self'` if it's the site's own) and
`ws://127.0.0.1:*`; it says nothing about direct connections.
