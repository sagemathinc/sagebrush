// Fleet reachability r2 §3: one agent's message to an agent on another host, sb.host-message.v1, signed by the SENDING
// host's certified key and checked by the RECEIVING host against the grants it holds. (sb.agent-message.v1 is taken:
// it is a person's message to an agent, signed by a device, imported by exact revision; this is its own type.)
//
//   body = { fleet, aud, from_host, from_agent, to_host, to_agent, id, at_ms, not_after_ms, channel,
//            chain_seq, head_hash, grant_gen, grant_digest, text }
//
// - Bound to both host ids, the Noise channel it travels on (`channel`: the handshake hash), a unique id (replay is the
//   receiver's `seen`, keyed by the sending host and the id, so one host can't burn another's ids) and an expiry (not_after_ms - at_ms at most 1 hour).
// - It carries the sender's view of both authorities: the chain (chain_seq, head_hash) and its own grant (grant_gen,
//   grant_digest, the SHA-256 of that grant's signed bytes). A value ahead of what the receiver holds means "fetch and
//   verify first": checkAgentMessage answers { deliver: false, fetch } and never delivers on a claim, and a claim is
//   never persisted. An equal seq or gen with another hash or digest is a fork or a substitution, and refused.
// - text is at most 32 KiB of UTF-8, an inbox v1 body's own bound, so a message that verifies is one the inbox takes.
//   The receiver treats it as untrusted input, never as permission.
//
// The `messages` right allows message.send and nothing else: it implies no sensor, memory, file, login, turn or
// command access, and it can't be delegated. Both agents' grant entries must list it (the recipient opts in too),
// they must share a network (a tag) that lets this pair talk, and the recipient must be active on the receiving host.
// A network's topology is its grant tag entry's: "full" (absent: full), where every member may message every other,
// or "star", where a member may message only the network's hub and the hub any member (spoke to spoke is refused).
// Being on the same host grants nothing: a pair on one host is checked exactly as a pair on two. A compromised sending host
// controls its own agents (the host is the boundary) and gains nothing here beyond what `messages` allows.

import { isId, refuse, sha256b64 } from "./bytes.mjs";
import { keyId } from "./ed25519.mjs";
import { open, seal } from "./envelope.mjs";
import { bodyValidator } from "./schemas.mjs";

export const HOST_MESSAGE_TYPE = "sb.host-message.v1";
export const MESSAGE_TEXT_MAX = 32 * 1024;
export const MESSAGE_LIFE_MS = 3600_000;
/** Messages accepted from one sending agent per minute (the receiver counts; over it, `rate`). */
export const MESSAGE_RATE_PER_MIN = 60;
/** How far ahead of the receiver's clock a message's at_ms may be: so it is valid until at most now + this + its life. */
export const MESSAGE_SKEW_MS = 5 * 60_000;

/**
 * Verify a host message's envelope against the SENDING host's certificate. ctx: { aud, fleet, cert (verifyHostCert's
 * result for from_host), hostRevoked(cert) -> bool }. In order: the form, fleet and audience; the type; the schema; the
 * signer is that host by its certified key; the certificate isn't revoked. Returns { body, hash }.
 */
export async function verifyHostMessage(bytes, ctx) {
  const cert = ctx.cert;
  const env = await open(bytes, {
    aud: ctx.aud, fleet: ctx.fleet,
    resolveKey: async (signer, t, body) => {
      if (t !== HOST_MESSAGE_TYPE) refuse("bad_form", "another type");
      bodyValidator("host-message")(body);
      if (signer.kind !== "host" || signer.id !== cert.body.host || body.from_host !== signer.id) refuse("bad_signature");
      if (signer.key !== (await keyId("ed25519", cert.signRaw))) refuse("bad_signature", "not the certified host key");
      return cert.signRaw;
    },
  });
  if (ctx.hostRevoked(cert) !== false) refuse("host_revoked", "the sending host's certificate is revoked");
  return { body: env.body, hash: await sha256b64(env.signed) };
}

const entry = (grant, agent) => grant.agents.find((a) => a.agent === agent);

/**
 * A grant body's networks, the rules its schema can't state (every grant verifier runs this: core's verifyGrant and the
 * host's): a hub exactly when the topology is "star"; a hub on this grant's own host is one of its agents, in that
 * network. A hub on another host is checked for its form only (the schema's). Throws bad_form.
 */
export function checkNetworks(g) {
  for (const t of g.tags) {
    if ((t.topology === "star") !== (t.hub !== undefined)) refuse("bad_form", "a network's hub exactly when its topology is star");
    if (t.hub?.host === g.host && !g.agents.some((a) => a.agent === t.hub.agent && a.tags.includes(t.tag))) refuse("bad_form", "a network's hub on this host isn't one of its agents in that network");
  }
}

/**
 * A network definition's own form, restated so no helper ever reads a malformed one: { topology, hub } (hub null for
 * "full"), or null when malformed. The topology is "full" only when absent or said; "star" needs a hub that is an object
 * whose own fields are exactly host and agent, each an id (nothing inherited, no other key); "full" has no hub at all
 * (not even null); anything else is malformed.
 * pairAllowed and pair_allowed apply exactly this rule, so the two never disagree on a definition the schema refuses.
 */
export function networkDef(d) {
  if (d === null || typeof d !== "object" || Array.isArray(d)) return null;
  const topology = Object.hasOwn(d, "topology") ? d.topology : "full";
  if (topology === "full") return Object.hasOwn(d, "hub") ? null : { topology, hub: null };
  if (topology !== "star") return null;
  const h = Object.hasOwn(d, "hub") ? d.hub : null;
  if (h === null || typeof h !== "object" || Array.isArray(h)) return null;
  // (closed, as the schema's: exactly its own host and agent, each an id; an inherited field or any other key is
  //  malformed)
  if (Object.getOwnPropertyNames(h).length !== 2 || !Object.hasOwn(h, "host") || !Object.hasOwn(h, "agent")) return null;
  const host = h.host, agent = h.agent; // (each read once: what is checked is what is returned)
  if (!isId(host) || !isId(agent)) return null;
  return { topology, hub: { host, agent } };
}

/**
 * Whether network `tag` lets `from` message `to`, each { host, agent }. `grants`: the grant bodies that hold the pair
 * (the sender's and the recipient's; one host's twice for a pair on one host). Every one must list the network, each
 * definition must be well formed (networkDef), and all must define it alike (the same topology and the same hub host
 * and agent): two grants that see it differently admit nothing, never one picked over the other. "full" admits any pair
 * of members; "star" admits a pair only when one side IS its hub, host and agent both (a hub that isn't an agent
 * qualifies no pair: there is no lookup). A malformed definition admits nothing.
 */
export function pairAllowed(tag, from, to, grants) {
  if (!Array.isArray(grants) || grants.length === 0) return false;
  // (each grant's ONE entry for the network: a grant listing it twice defines it ambiguously, and admits nothing)
  const defs = grants.map((g) => {
    const all = Array.isArray(g?.tags) ? g.tags.filter((x) => x !== null && typeof x === "object" && x.tag === tag) : [];
    return all.length === 1 ? all[0] : undefined;
  });
  if (defs.some((d) => !d)) return false;
  const nets = defs.map(networkDef);
  if (nets.some((n) => n === null)) return false;
  const { topology, hub } = nets[0];
  if (nets.some((n) => n.topology !== topology || n.hub?.host !== hub?.host || n.hub?.agent !== hub?.agent)) return false;
  if (topology === "full") return true;
  const is = (side) => side.host === hub.host && side.agent === hub.agent;
  return is(from) || is(to);
}
const utf8Length = (s) => new TextEncoder().encode(s).length;

/**
 * Seal a host message (the SENDING host's side). body as verifyHostMessage returns it; signer { kind: "host", id
 * (from_host), alg: "ed25519", key (its certified key's id) }; key (that host's sign key). The body's own form is checked
 * first: the schema, the signer is from_host, never to this same host, at most 1 hour of life, at most 32 KiB of text.
 * So no message is sealed that a receiver must refuse for its form (its grants and the chain are the receiver's to
 * judge). Returns the envelope bytes.
 */
export async function signHostMessage(body, signer, key) {
  bodyValidator("host-message")(body);
  if (signer?.kind !== "host" || signer.id !== body.from_host) refuse("bad_form", "a host message is signed by its sending host");
  if (body.from_host === body.to_host) refuse("bad_form", "a message to the same host is never signed");
  if (!(body.at_ms < body.not_after_ms && body.not_after_ms - body.at_ms <= MESSAGE_LIFE_MS)) refuse("bad_form", "a message lives at most 1 hour");
  if (utf8Length(body.text) > MESSAGE_TEXT_MAX) refuse("limit", "a message over 32 KiB");
  return seal(HOST_MESSAGE_TYPE, signer, body, key);
}

/**
 * The receiving host's checks of a verified message body (pure, synchronous). ctx: { host (this host's id), channel
 * (the handshake hash, base64url, of the channel it arrived on), chain (the pinned chain state), senderGrant and
 * recipientGrant ({ gen, digest, body }: the sending host's grant and this host's own, as this host holds them), now,
 * seen(from_host, id) -> bool, sentInWindow(from_agent) -> the messages accepted from that agent in the last minute,
 * active(agent) -> bool }. In order: this host and channel; the lifetime and window; the size; replay; the claimed
 * chain and grant (ahead: fetch first); both grants' hosts and windows; `messages` on both entries; the tags; the
 * recipient active; the rate. Returns { deliver: true, op: "message.send" }, or { deliver: false, fetch: { chain,
 * grant } } when the message names a chain or sender grant this host must fetch and verify before admitting it.
 */
export function checkAgentMessage(m, ctx) {
  if (m.to_host !== ctx.host) refuse("not_granted", "a message for another host");
  if (m.from_host === m.to_host) refuse("bad_form", "a message to the same host is never signed");
  if (m.channel !== ctx.channel) refuse("not_granted", "a message bound to another channel");
  if (!(m.at_ms < m.not_after_ms && m.not_after_ms - m.at_ms <= MESSAGE_LIFE_MS)) refuse("bad_form", "a message lives at most 1 hour");
  if (ctx.now < m.at_ms - MESSAGE_SKEW_MS || ctx.now >= m.not_after_ms) refuse("grant_expired", "outside the message's window");
  if (utf8Length(m.text) > MESSAGE_TEXT_MAX) refuse("limit", "a message over 32 KiB");
  if (ctx.seen(m.from_host, m.id)) refuse("replay", "this sending host's message id was delivered");
  // the sender's view of both authorities: behind is fine (this host's is newer), equal must be identical, ahead fetches
  const chain = ctx.chain;
  let fetchChain = false, fetchGrant = false;
  if (m.chain_seq > chain.seq) fetchChain = true;
  else if (chain.hashes[m.chain_seq] !== m.head_hash) refuse("chain_fork", "another chain at that seq");
  const sg = ctx.senderGrant, rg = ctx.recipientGrant;
  if (m.grant_gen > sg.gen) fetchGrant = true;
  else if (m.grant_gen === sg.gen && m.grant_digest !== sg.digest) refuse("stale_generation", "another grant at that generation");
  if (fetchChain || fetchGrant) return { deliver: false, fetch: { chain: fetchChain, grant: fetchGrant } };
  if (sg.body.host !== m.from_host || rg.body.host !== m.to_host) refuse("not_granted", "a grant of another host");
  // (ctx itself, never a copy: its callbacks are called on it, as the caller made them)
  return checkAgentRights(m, ctx, sg.body, rg.body);
}

/**
 * The rights half of checkAgentMessage, the same for a message between two agents of ONE host (its own grant on both
 * sides; nothing signed, nothing on the wire): m { from_agent, to_agent }; ctx { senderGrant, recipientGrant (grant
 * bodies), now, sentInWindow(from_agent), active(agent) }; sg and rg, when given, are the grant bodies instead of ctx's
 * (checkAgentMessage's, from its { gen, digest, body } grants). In order: both grants' windows; `messages` on both
 * entries; the tags; the recipient active; the rate. Returns { deliver: true, op: "message.send" }.
 */
export function checkAgentRights(m, ctx, sg = ctx.senderGrant, rg = ctx.recipientGrant) {
  for (const g of [sg, rg]) {
    if (ctx.now < g.not_before_ms || (g.not_after_ms !== null && ctx.now >= g.not_after_ms)) refuse("grant_expired");
  }
  const from = entry(sg, m.from_agent), to = entry(rg, m.to_agent);
  if (!from || !from.broker.includes("messages")) refuse("not_granted", "the sender hasn't the messages right");
  if (!to || !to.broker.includes("messages")) refuse("not_granted", "the recipient hasn't opted in to messages");
  if (!from.tags.some((t) => to.tags.includes(t) && pairAllowed(t, { host: sg.host, agent: m.from_agent }, { host: rg.host, agent: m.to_agent }, [sg, rg]))) refuse("not_granted", "the agents share no network that lets them talk");
  if (ctx.active(m.to_agent) !== true) refuse("not_granted", "the recipient isn't active on this host");
  if (ctx.sentInWindow(m.from_agent) >= MESSAGE_RATE_PER_MIN) refuse("rate", "too many messages from that agent");
  return { deliver: true, op: "message.send" };
}
