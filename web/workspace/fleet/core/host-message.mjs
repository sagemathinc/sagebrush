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
// their tags must intersect, and the recipient must be active on the receiving host. A compromised sending host
// controls its own agents (the host is the boundary) and gains nothing here beyond what `messages` allows.

import { refuse, sha256b64 } from "./bytes.mjs";
import { keyId } from "./ed25519.mjs";
import { open } from "./envelope.mjs";
import { bodyValidator } from "./schemas.mjs";

export const HOST_MESSAGE_TYPE = "sb.host-message.v1";
export const MESSAGE_TEXT_MAX = 32 * 1024;
export const MESSAGE_LIFE_MS = 3600_000;
/** Messages accepted from one sending agent per minute (the receiver counts; over it, `rate`). */
export const MESSAGE_RATE_PER_MIN = 60;
const SKEW = 5 * 60_000;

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
const utf8Length = (s) => new TextEncoder().encode(s).length;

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
  if (ctx.now < m.at_ms - SKEW || ctx.now >= m.not_after_ms) refuse("grant_expired", "outside the message's window");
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
  for (const g of [sg.body, rg.body]) {
    if (ctx.now < g.not_before_ms || (g.not_after_ms !== null && ctx.now >= g.not_after_ms)) refuse("grant_expired");
  }
  const from = entry(sg.body, m.from_agent), to = entry(rg.body, m.to_agent);
  if (!from || !from.broker.includes("messages")) refuse("not_granted", "the sender hasn't the messages right");
  if (!to || !to.broker.includes("messages")) refuse("not_granted", "the recipient hasn't opted in to messages");
  if (!from.tags.some((t) => to.tags.includes(t))) refuse("not_granted", "the agents share no tag");
  if (ctx.active(m.to_agent) !== true) refuse("not_granted", "the recipient isn't active on this host");
  if (ctx.sentInWindow(m.from_agent) >= MESSAGE_RATE_PER_MIN) refuse("rate", "too many messages from that agent");
  return { deliver: true, op: "message.send" };
}
