// Every default limit and time of the transport (P1), in one table: the relay's, the host's link, its connections and
// its devices. Each can be set where it's used (tests use shorter ones); a change here is a change for everyone.
const MIN = 60_000, DAY = 86400_000;

export const DEFAULTS = {
  // ---- the person's devices (sessions.ts)
  /** how long a pairing code works after the host shows it: long enough to open the link on another computer */
  codeTtlMs: 5 * MIN,
  /** wrong codes (from any keys) before pairing locks until a new code is made on the host */
  maxWrongCodes: 5,
  /** a device unused this long is let go and pairs again (sessions have an idle limit) */
  deviceIdleMs: 90 * DAY,
  /** how long a device.add request waits for its confirmation with the fingerprint */
  addTtlMs: 10 * MIN,
  /** how long a new browser that came by the pairing code asks for the person's yes, till it's asked to ask anew */
  askTtlMs: 10 * MIN,
  /** …and how many wrong codes may be typed for it in that time */
  maxAskWrong: 5,
  /** …and how often one browser may ask in a day (its coming counts): after that only the host's own command lets it in */
  maxAsks: 3,
  /** …and how many may wait for a yes at once, and come new in a day without one: the next is refused, in words */
  maxWaiting: 3,
  maxNewADay: 10,
  /** …that day; a browser that has asked nothing for so long doesn't count as waiting */
  askDayMs: DAY,
  /** device.add requests waiting at once */
  maxWaitingAdds: 8,
  /** devices a host keeps; then pairing and adding are refused, saying why (never by forgetting one) */
  maxDevices: 40,
  /** how old a voucher for another browser may be (link/vouch.ts): long enough for a host that is off for a week or so;
   *  the browser that signed it makes a new one while it's in use */
  voucherTtlMs: 14 * DAY,
  /** …and how far ahead of the host's clock it may be dated */
  voucherAheadMs: DAY,
  /** identities refused in one call (device.refuse) */
  maxRefused: 200,
  /** removed channel keys remembered (and refused); the oldest are forgotten past this */
  maxRemembered: 1000,
  /** …and refused identities, which are counted apart */
  maxRefusals: 10_000,
  /** a device's last use is written at most this often (it's noted in memory on every call) */
  lastUsedWriteMs: 10 * MIN,

  // ---- each connection to the host (transport.ts)
  /** time from a connection's channel to its hello */
  helloMs: 30_000,
  /** the largest message taken before hello (a hello is small) */
  helloBytes: 8192,
  /** a connection that sends nothing this long is closed (the client reconnects) */
  connIdleMs: 30 * MIN,
  /** calls in flight at once on one connection */
  maxInflight: 64,
  /** loopback connections at once (link/loopback.ts) */
  loopbackConns: 64,
  // ---- the person's other hosts (peers/peers.ts, transport.ts)
  /** those one host works with at once */
  linkedHosts: 32,
  /** calls of one other host's at once after a quiet spell (all its records take some 260), then a minute; past them its
   *  connection is closed */
  hostCallBurst: 300, hostCallsPerMinute: 600,
  /** …of a host that doesn't say how many it takes (before 0.1.39) */
  hostCallsUnsaid: 120,
  /** …and what it says is new, in a minute (main.ts says it at most ten times a second) */
  hostNotesPerMinute: 1000,
  /** the largest call of another host's: a message of the longest text, however it's escaped (messages.ts MAX_TEXT) */
  hostCallBytes: 512 << 10,
  /** a quiet connection between two hosts says it's there this often (the relay ends one that's quiet for pipeIdleMs) */
  hostPingMs: 4 * MIN,
  /** a host that isn't there is tried again after this long: it says so itself once it is */
  hostAwayMs: 5 * MIN,
  /** …and one that couldn't be reached otherwise, after 1 s, 2 s, and so on up to this */
  hostRetryMs: MIN,

  /** pipes the host takes from the relay at once (link/relaylink.ts; the relay has its own limit per id) */
  linkPipes: 64,
  /** direct connections (link/direct.ts) */
  direct: {
    /** offers taken in a minute, from one device and in all: each opens ports for a moment */
    offersPerDevice: 6, offers: 20,
    /** open or being tried at once, of one device (its tabs) and in all */
    connsPerDevice: 8, conns: 32,
    /** ms for one to be up, the browser's key shown, or its ports are closed */
    openMs: 10_000,
    /** ms the process that holds them stays with none left */
    idleMs: 10_000,
  },

  // ---- the relay (relay/relay.ts)
  relay: {
    /** WebSocket connections open at once from one IP address */
    connsPerIp: 256,
    /** WebSocket connections open at once in all */
    conns: 20_000,
    /** /v1/host connections from one IP address per minute */
    registrationsPerMinute: 30,
    /** pipes open or waiting at once to one host id */
    pipesPerId: 64,
    /** pipe opens to one host id per minute, refilled steadily (a token bucket): each makes the host do a handshake */
    pipeOpensPerMinute: 120,
    /** …and at most this many at once after a quiet spell (the bucket's size) */
    pipeOpenBurst: 30,
    /** the largest WebSocket message, in bytes: one Noise message is at most 65,535 */
    maxFrame: 65_535,
    /** ms for a host to register, a client to say connect, or a pipe's host side to accept, after its socket opens */
    registerMs: 10_000,
    /** ms for a registered host to say that it's still there, when another run of the same host comes */
    thereMs: 10_000,
    /** ms for a host to take a client's pipe */
    acceptMs: 10_000,
    /** ms a pipe may pass nothing either way before it's closed (a client keeps a quiet pipe with calls) */
    pipeIdleMs: 10 * MIN,
    /** seconds with nothing received (answered pings count) before any socket is dropped */
    socketIdleS: 120,
    /** bytes a client may send before the host accepts */
    heldBytes: 256 << 10,
    /** bytes that may wait to be sent to one side of a pipe: more than the channel's largest message (16 MiB), which is
     *  sent in one go and waits here when the reader's line is slow */
    bufferedBytes: 20 << 20,
    /** a side with more than this waiting has stopped reading when it takes nothing… */
    stalledBytes: 1 << 20,
    /** …for this many ms: then the pipe is closed */
    stalledMs: 60_000,
    /** bytes that may wait in all the pipes to one host id, both ways: past it, the pipe with the most waiting is closed */
    bufferedBytesPerId: 64 << 20,
    /** (ends that say what they've read, relay/marks.ts) a mark goes out once this much is unproven… */
    markBytes: 256 << 10,
    /** …a sender keeps at most this much unproven: a larger message goes in parts… */
    windowBytes: 2 << 20,
    /** …less when many pipes are open to one host id (windowOf), but never less than this */
    leastWindowBytes: 64 << 10,
    /** …the hosted relay, whose sockets don't say what waits, counts what's unproven for one host id: at most this */
    unprovenBytesPerId: 32 << 20,
    /** …and what readers of pipes already ended hadn't said they read, while their sockets are still there: past this the
     *  object starts again (more than the channel's largest message, 16 MiB, which one ended pipe can leave) */
    closedBytesPerId: 24 << 20,
    /** …and a mark goes out for less than markBytes too, this many ms later */
    quietMs: 5000,
    /** …and a reader has, besides stalledMs, the time at this rate */
    slowestBytesPerS: 25_000,
  },
} as const;
