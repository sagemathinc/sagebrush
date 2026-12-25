# How a browser reaches the host

A paired browser has three ways in. All carry the same encrypted channel (Noise, `src/link/channel.mjs`): the host proves
the key that was in its pairing link, the browser its device key, and the host decides by that key alone who it is and
what it may do. Nothing under the channel is trusted, on any way.

- **The relay** (`src/link/relaylink.ts`): works from anywhere, and is as far away as the relay is.
- **The host's own port** (`src/link/loopback.ts`): for a browser on the same device.
- **A direct connection** (`src/link/direct.ts`): a WebRTC data channel, straight over the network between the two.

A page starts with the relay, or with the port where the browser lets it without asking. The host says in its answer to
`hello` which port it listens on and whether it takes that page there, and over the relay whether it takes direct
connections. The page then tries the port, goes over to it if it works, and back to the relay when it breaks. The page's
rules are in `web/agents/page/host-way.ts` and `host-live.ts`.

If the host refuses the page on its own port, its log says so once, with the `--origin` options that would allow it.

## Direct connections

A browser offers one over its connection through the relay (`link.offer`, `src/verbs/link.ts`), and the host answers with
its side. Both send a few checked fields and no SDP (`src/link/direct-offer.ts`).

- **Who**: only a paired browser, connected through the relay. Inside the data channel the handshake is made again, and
  the device key has to be the one that offered.
- **Where the host sends its checks**: at most 8 addresses an offer, UDP, port 1024 and up. Public addresses, and private ones
  only on a network the host is on itself. Never loopback, link-local, multicast or broadcast addresses, and never a name.
  Some networks (a university's, say) use public addresses inside: those count as public here, so a paired browser can have
  the host send its checks to a machine there, too. `--direct off` is the way to rule that out.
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
| `on` | the default. Both sides ask a STUN server (`stun.cloudflare.com:3478`) which address they are seen from, so that they can meet across two home or office networks. It learns those two addresses and that they asked, nothing else |
| `local` | no server is asked: only over a network both are on |
| `off` | none are taken |

There's no TURN server: where no direct way is found, the relay is the way. A firewall on the host's computer that drops
incoming UDP can be the reason, on the same network too: browsers keep their local address to themselves, so there the
browser has to reach the host first.
