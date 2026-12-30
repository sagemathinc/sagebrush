// The verbs of pairing and devices (P1): hello, ping, device.add, device.remove, device.leave, device.list. What each may do is in
// sessions.ts; who is calling comes from the channel (ctx.conn.key, the device key), never from params.
//   hello {protocol, client: {kind, name?}, code?, page?}
//       (`page`: the origin of the page that asks. The answer's `loopback`: the port this host listens on for programs of
//       its own device, and whether it takes that page there, for a browser that may be on the same device. `direct`: over
//       the relay, that a direct connection may be offered: verbs/link.ts)
//       the first call on a connection, and only then: the version (protocol.ts's negotiation), then the device key
//       known, or paired with the host's one-time code. Refused: error NOT_ALLOWED with data {reason} (and, for a key
//       the host doesn't know, data.fingerprint, so the device can show the person what to compare); the transport
//       then closes the connection.
//       Another host of the person's says the kind "host" (peers/peers.ts). Which of the two a caller is goes by its key,
//       never by what it says: a host's key never pairs, and one that's both is refused as both.
//       Its answer has the host's time (`beat`, beat.ts) and how the host is deployed (`deployment`, protocol.ts).
//       `identity`: who a browser is in the person's account, {of, key, sig, voucher?} (link/vouch.ts, sessions.ts). A host
//       that takes it says so, `identities: 1`, in the answer and in a refusal's data. One from before it reads past the
//       field and says neither: it knows a paired browser as before, and no other can be vouched for there until it's
//       updated.
//   device.identify {identity}                 -> {}: the same `identity`, said later on a connection that has said hello
//                                                without it (the page's keys were slower than its connection)
//   ping {}                                    -> {beat}: the connection is alive, and the host's time
//   device.add {key, name?, kind?}             -> {state: "waiting", fingerprint, expires}   (step 1: nothing added)
//   device.add {key, confirm: <fingerprint>}   -> {state: "added", device}                   (step 2: the person's yes)
//   device.remove {key, forget?}               -> {removed, letIn?: [{key, fingerprint, name, kind}]}: the key refused from then on, its connections ended, and what runs here for
//                                                 it alone (its notebooks); agents' work goes on. The other devices are told (device.removed).
//                                                 Its identity is refused too, unless `forget`: the person forgets this host, not that browser
//                                                 (letIn: what it let in here, at any remove, which stays till it's removed too.
//                                                 One that has no way in any more is said with lastUsed, and out: since when it's
//                                                 signed out, or idle: let go as it wasn't used. So are those device.refuse names)
//                                                 Once this host took a list of an account (device.refuse), one that's on the
//                                                 last of them can be removed only by one that is too, or by itself
//   device.refuse {identities, list?, ask?}    -> {removed: how many were known, gone, also, stay: [{key, fingerprint, name, kind}], checked}:
//                                                 browsers the account has removed, by the word of the one that calls (gone:
//                                                 those that were known). What they let in here goes with them, at any remove
//                                                 (also), but for the caller and the account's browsers.
//                                                 list: {of, chain}, the account's key chain, entry by entry as text, which
//                                                 this host checks by itself (link/account-lists.ts); checked: that it did,
//                                                 and goes by it. Without one, or with one that doesn't hold, it goes by the
//                                                 last list it took, and a device that never said who it is stays. While
//                                                 it never took one of that account, all that they let in stays; and the
//                                                 first is taken only from a browser let in by a code typed at
//                                                 the host, and never refused there.
//                                                 One that's on the last list of its account stays, though it's named,
//                                                 unless the caller is on that list too.
//                                                 stay: those that stay though they were named, or let in by one that went,
//                                                 the account's browsers too; the caller, which stays always, isn't named.
//                                                 ask: the same answer, and nothing is changed: what a page says before the
//                                                 person presses. A host from before this answers without `also`
//   device.leave {}                            -> {}: the caller is signed out: its key is refused from then on, and it stays in the list
//   device.list {}                             -> {devices: [...with fingerprint, lastUsed, current], left: [...and since when], waiting: [...], ends: true}
//       (letIn, of each: the fingerprints of those it let in, at any remove, that are still here: said before it's removed)
//       (left: with no way in any more, signed out or let go as idle; device.remove takes one from there too)
//       (ends: removing a device ends what runs here for it alone, which a host before this didn't do)
import type { Beats } from "../beat.ts";
import type { DirectMode } from "../link/direct-offer.ts";
import { DEPLOYMENT, ERR, negotiate, PROTOCOL } from "../protocol.ts";
import { DEFAULTS } from "../defaults.ts";
import { type AccountLists, LIST_MAX } from "../link/account-lists.ts";
import { isKey, readAccount, readIdentity } from "../link/vouch.ts";
import { accountOf, DeviceError, fingerprint, type Device, type Left, type Sessions } from "../sessions.ts";
import { AND_HOSTS, CLIENT_KINDS, obj, str, VerbError, type CallContext, type ClientKind, type VerbTable } from "../verbs.ts";

const kindOf = (v: unknown, def?: ClientKind): ClientKind => {
  if (v === undefined && def) return def;
  if (!CLIENT_KINDS.includes(v as ClientKind)) throw new VerbError(ERR.BAD_PARAMS, `client kind: one of ${CLIENT_KINDS.join(", ")}`);
  return v as ClientKind;
};
const by = (ctx: CallContext) => {
  if (!ctx.conn?.paired) throw new VerbError(ERR.NOT_ALLOWED, "hello first");
  return ctx.conn.key;
};
/** A device as an answer names it. */
const shownAs = (x: Device | Left) => ({ key: x.key, fingerprint: fingerprint(x.key), name: x.name, kind: x.kind, ...("left" in x ? { lastUsed: x.lastUsed, ...(x.idle ? { idle: true } : { out: x.left }) } : {}) });
const asVerbError = <T>(f: () => T): T => { try { return f(); } catch (e) { if (e instanceof DeviceError) throw new VerbError(ERR.NOT_ALLOWED, e.message); throw e; } };

/** The paired devices, the caller's own marked, and those with no way in any more. */
export const devicesFor = (sessions: Sessions, ctx: CallContext) => {
  const me = by(ctx), l = sessions.list(), withIts = <T extends { key: string }>(x: T) => { const its = sessions.letIn(x.key).map((d) => fingerprint(d.key)); return its.length ? { ...x, letIn: its } : x; };
  return { devices: l.devices.map((x) => ({ ...withIts(x), current: x.key === me })), left: l.left.map(withIts) };
};

export function registerDeviceVerbs(t: VerbTable, d: { sessions: Sessions; /** the lists taken of its browsers' accounts */ lists: AccountLists; host: { id: string; name: string }; beats: Beats; /** the port it listens on for this device, and the pages it takes there */ loopback?: () => { port: number; takes(page: string): boolean } | null; /** it takes direct connections, and how */ direct?: DirectMode; /** whose key it is, by what this host knows: another host's that works with this one, a device's, or both */ whose: (key: string) => "host" | "device" | "both" }) {
  t.register({
    name: "hello",
    params: (raw) => {
      const o = obj(raw);
      const c = obj(o.client);
      const identity = o.identity === undefined ? undefined : readIdentity(o.identity);
      if (identity === null) throw new VerbError(ERR.BAD_PARAMS, "identity: {of, key, sig, voucher?}, as a browser signs it");
      return { identity, protocol: o.protocol, kind: c.kind === "host" ? "host" as const : kindOf(c.kind), name: str(c, "name", { max: 80, def: "" }), page: typeof o.page === "string" && o.page.length <= 200 ? o.page : undefined, code: o.code === undefined ? undefined : str(o, "code", { max: 64 }) };
    },
    handler: (p, ctx) => {
      const conn = ctx.conn;
      if (!conn) throw new VerbError(ERR.NOT_ALLOWED, "hello is for a connection's channel");
      if (conn.paired) throw new VerbError(ERR.NOT_ALLOWED, "this connection has said hello already");
      const v = negotiate(p.protocol);
      if (v === null) throw new VerbError(ERR.PROTOCOL_UNSUPPORTED, `this host speaks protocol ${PROTOCOL.min} to ${PROTOCOL.max}`, { protocol: { ...PROTOCOL } });
      const whose = d.whose(conn.key);
      if (p.kind === "host" || whose !== "device") {
        // (a direct connection is a browser's: link.offer (link.ts) takes no host's offer, and none is taken as one here)
        if (p.kind !== "host" || whose !== "host" || conn.via === "direct") throw new VerbError(ERR.NOT_ALLOWED, "that host doesn't work with this one", { reason: "unknown" });
        conn.pair("host", v);
        return { protocol: v, host: d.host, beat: d.beats.now() };
      }
      const r = d.sessions.hello(conn.key, { code: p.code, kind: p.kind, name: p.name, identity: p.identity });
      if (!r.ok) throw new VerbError(ERR.NOT_ALLOWED, r.message, { identities: 1, reason: r.reason, ...(r.fingerprint ? { fingerprint: r.fingerprint } : {}) });
      conn.pair(r.device.kind, v);
      const port = d.loopback?.();
      return { ...(port ? { loopback: { port: port.port, ...(p.page === undefined ? {} : { page: port.takes(p.page) }) } } : {}), ...(d.direct && conn.via === "relay" ? { direct: d.direct } : {}), protocol: v, host: d.host, deployment: DEPLOYMENT, client: { kind: r.device.kind }, device: { fingerprint: fingerprint(conn.key), via: r.device.via }, paired: r.paired, identities: 1, beat: d.beats.now() };
    },
  });
  t.register({
    name: "device.identify",
    params: (raw) => {
      const identity = readIdentity(obj(raw).identity);
      if (!identity) throw new VerbError(ERR.BAD_PARAMS, "identity: {of, key, sig}, as a browser signs it");
      return { identity };
    },
    handler: (p, ctx) => {
      const r = d.sessions.identify(by(ctx), p.identity);
      if (!r.ok) throw new VerbError(ERR.NOT_ALLOWED, r.message, { reason: r.reason });
      return {};
    },
  });
  t.register({ name: "ping", peers: AND_HOSTS, params: (raw) => (obj(raw ?? {}), {}), handler: () => ({ beat: d.beats.now() }) });
  t.register({
    name: "device.add",
    params: (raw) => {
      const o = obj(raw);
      return { key: str(o, "key", { max: 64 }), name: str(o, "name", { max: 80, def: "" }), kind: kindOf(o.kind, "browser"), confirm: o.confirm === undefined ? undefined : str(o, "confirm", { max: 64 }) };
    },
    handler: (p, ctx) => asVerbError(() => {
      if (p.confirm === undefined) return { state: "waiting", ...d.sessions.requestAdd(by(ctx), p.key, { name: p.name, kind: p.kind }) };
      const dev = d.sessions.confirmAdd(by(ctx), p.key, p.confirm);
      return { state: "added", device: { fingerprint: fingerprint(dev.key), kind: dev.kind, name: dev.name, via: dev.via, added: dev.added } };
    }),
  });
  t.register({
    name: "device.remove",
    params: (raw) => {
      const o = obj(raw);
      if (o.forget !== undefined && typeof o.forget !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "forget: true or false");
      return { key: str(o, "key", { max: 64 }), forget: o.forget === true };
    },
    handler: (p, ctx) => asVerbError(() => {
      const me = by(ctx), its = p.forget ? [] : d.sessions.letIn(p.key).filter((x) => x.key !== me && x.key !== p.key);
      return { removed: d.sessions.remove(me, p.key, { forget: p.forget, guards: (k, of, me) => d.lists.guards(k, of, me) }), ...(its.length ? { letIn: its.map(shownAs) } : {}) };
    }),
  });
  t.register({
    name: "device.refuse",
    params: (raw) => {
      const o = obj(raw), l = o.identities;
      if (!Array.isArray(l) || l.length > DEFAULTS.maxRefused || !l.every(isKey)) throw new VerbError(ERR.BAD_PARAMS, `identities: at most ${DEFAULTS.maxRefused} browsers' keys`);
      if (o.ask !== undefined && typeof o.ask !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "ask: true or false");
      if (o.list === undefined) return { identities: l, ask: o.ask === true };
      const { of: named, chain } = obj(o.list), of = readAccount(named);
      if (!of || !Array.isArray(chain) || !chain.length || chain.length > LIST_MAX.entries || !chain.every((x) => typeof x === "string") || chain.reduce((n: number, x: string) => n + x.length, 0) > LIST_MAX.chars) throw new VerbError(ERR.BAD_PARAMS, "list: {of, chain}, an account and its key chain's entries");
      return { identities: l, ask: o.ask === true, list: { of, chain: chain as string[] } };
    },
    handler: async (p, ctx) => {
      const me = by(ctx), own = d.sessions.accountOf(me);
      const looked = p.list && own && accountOf(p.list.of) === own.account ? await d.lists.look(p.list.of, own.account, own, p.list.chain) : null, list = looked?.goesOn() ? looked : null, account = list?.now;
      return asVerbError(() => {
        const o = { account, last: d.lists.last(own?.account), guards: (k: string, of: string | undefined, me: string | undefined) => d.lists.guards(k, of, me, list && own && { account: own.account, now: list.now }) };
        // (what it comes to first: one that's asked only, or refused, leaves the last list as it is)
        const would = d.sessions.refuse(by(ctx), p.identities, { ...o, ask: true });
        if (!p.ask) list?.keep();
        const r = p.ask ? would : d.sessions.refuse(by(ctx), p.identities, o);
        return { removed: r.removed, gone: r.gone.map(shownAs), also: r.also.map(shownAs), stay: r.stay.map(shownAs), checked: !!account };
      });
    },
  });
  t.register({
    name: "device.leave",
    params: (raw) => (obj(raw ?? {}), {}),
    handler: (_p, ctx) => asVerbError(() => { d.sessions.leave(by(ctx)); return {}; }),
  });
  t.register({
    name: "device.list",
    params: (raw) => (obj(raw ?? {}), {}),
    handler: (_p, ctx) => ({ ...devicesFor(d.sessions, ctx), waiting: d.sessions.list().waiting, ends: true }),
  });
}
