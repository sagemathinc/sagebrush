// What a computer asks the site about a folder's copy that is held (web/cloud/hostdrive/server.ts, POST held): "hold", before the folder may
// leave the disk; "final"; "take", back again; "look". Each is signed by this computer's key with a challenge of the site's (signed.ts), so a grant
// that somebody else has is of no use. Only a clear answer counts: what isn't in its form is as if the line were down, and asked again.
import type { AwayPlan } from "./away.ts";
import type { Held, Place, Sealed, Yes } from "./away-run.ts";
import { CHALLENGE_RE, heldLine, keyed, type HeldStep, type HostKey } from "./signed.ts";

/** `passing`: it may be otherwise in a while; `code`: the site's own, where it says no */
export class SiteError extends Error { constructor(message: string, readonly passing: boolean, readonly code?: string) { super(message); } }
export type AwaySite = { hold(p: Place, id: string, etag: string, yes?: Yes): Promise<void | "unsealed" | "yes" | "days">; final(p: Place, id: string, read: string, sealed: Sealed): Promise<"final" | "wait" | "sealed" | "unsealed" | "later" | "days">; takeBack(p: Place, id: string): Promise<"taken" | "final">; look(p: Place, id: string): Promise<Held> };
type Answer = { status: number; body: Record<string, unknown> };
const REPLY_MAX = 1 << 20, HEX = /^[0-9a-f]{64}$/, EPOCH = /^\d{1,15}$/;
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** `origin`: the site's address, which this computer holds itself and no answer changes */
export function awaySite(o: { origin: string; host: string; key: HostKey; ms?: number }): AwaySite {
  const post = async (p: Place, body: object): Promise<Answer> => {
    let r: Response, text: string;
    try {
      r = await fetch(`${o.origin}/api/drive/v1/held`, { method: "POST", headers: { authorization: `Bearer ${keyed(p.grant)}`, "content-type": "application/json" }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(o.ms ?? 20_000) });
      text = await r.text();
    } catch { throw new SiteError("the site can't be reached", true); }
    let v: unknown = null; if (text.length <= REPLY_MAX) try { v = JSON.parse(text); } catch {}
    const a = obj(v);
    // (a sign-in page or a proxy in front of it says nothing)
    if (!a) throw new SiteError(`the site answered ${r.status}`, true);
    return { status: r.status, body: a };
  };
  const ask = async (p: Place, step: HeldStep, id: string, more: { head?: string; yes?: string; days?: number; read?: string; sealed?: Sealed } = {}): Promise<Answer> => {
    const body = { do: step, hold: id, ...more };
    let a = await post(p, body);
    for (let signed = 0; a.status === 401; signed++) {
      if (a.body.error === "no such grant") throw new SiteError("the site ended Sagebrush's access to this copy", false, "ended");
      if (a.body.code !== "sign" || typeof a.body.challenge !== "string" || !CHALLENGE_RE.test(a.body.challenge)) throw new SiteError("the site answered 401", true);
      // (another challenge: this one came late, or was used)
      if (signed === 3) throw new SiteError("the site took none of this computer's signatures in time", true);
      a = await post(p, { ...body, pub: o.key.pub, challenge: a.body.challenge, sig: o.key.sign(heldLine(step, { site: o.origin, host: o.host, volume: p.volume, grant: p.grant }, { hold: id, ...more }, a.body.challenge)) });
    }
    // (too often; a site in trouble, or one that is only read now: not now)
    if (a.status === 429 || a.status >= 500) throw new SiteError(`the site answered ${a.status}`, true);
    if (a.status !== 200 && a.status !== 409) throw new SiteError(a.body.code === "key" ? "the site doesn't take this computer's signature" : `the site answered ${a.status}`, false, typeof a.body.code === "string" ? a.body.code : undefined);
    return a;
  };
  /** the hold in an answer, if it's this one */
  const day = (x: unknown) => (typeof x === "number" && Number.isSafeInteger(x) && x > 0 && x < 8.64e12 ? x * 1000 : null);
  /** (the site's days are in seconds) */
  const planOf = (x: unknown): AwayPlan | null => { const p = obj(x), goes = day(p?.goes); return !p || typeof p.plan !== "boolean" ? null : { plan: p.plan, until: p.plan || goes ? null : day(p.until), ...(goes ? { goes } : {}) }; };
  const mine = (a: Answer, id: string) => { const h = obj(a.body.held); return h?.hold === id && (h.state === "begun" || h.state === "final") ? h as { state: "begun" | "final" } & Record<string, unknown> : null; };
  const no = (a: Answer) => new SiteError(`the site doesn't hold this copy (${typeof a.body.code === "string" ? a.body.code.slice(0, 20) : a.status})`, false, typeof a.body.code === "string" ? a.body.code : undefined);
  return {
    async hold(p, id, etag, yes) {
      // (as the store writes it, it has quotes)
      const a = await ask(p, "hold", id, { head: etag.replace(/^W\/|"/g, ""), ...(yes ? { yes: yes.id, days: yes.days } : {}) });
      if (a.status === 409 && (a.body.code === "unsealed" || a.body.code === "yes" || a.body.code === "days")) return a.body.code;
      if (a.status !== 200 || !mine(a, id)) throw no(a);
      // (the person was told these days and no others: what the site has written down has to be the same)
      if (yes && a.body.days !== yes.days) return "days";
    },
    async final(p, id, read, { epoch, sum }) {
      const a = await ask(p, "final", id, { read, sealed: { epoch, sum } }), code = a.body.code;
      if (a.status === 200) return mine(a, id)?.state === "final" ? "final" : "wait";
      if (code === "sealed" || code === "unsealed" || code === "later" || code === "days") return code;
      // (nothing that waiting would change)
      if (code === "going" || code === "held" || code === "ended") throw no(a);
      return "wait";
    },
    async takeBack(p, id) {
      const a = await ask(p, "take", id);
      if (a.status === 409 && a.body.code === "final") return "final";
      if (a.status === 200 && mine(a, id)) throw new SiteError("the site still holds the copy", true);
      return "taken";
    },
    async look(p, id) {
      const a = await ask(p, "look", id), h = mine(a, id), none: Held = { state: "none", word: null, read: null, sealed: null };
      if (a.status !== 200 || !("held" in a.body)) throw no(a);
      if (!h) return none;
      const read = obj(h.read), s = obj(a.body.sealed), word = read && typeof read.word === "string" && read.word.length < 20_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(read.word) ? new Uint8Array(Buffer.from(read.word, "base64")) : null;
      return { state: h.state, word, read: read && typeof read.sum === "string" && HEX.test(read.sum) ? read.sum : null,
        sealed: s && EPOCH.test(String(s.epoch)) && typeof s.sum === "string" && HEX.test(s.sum) ? { epoch: Number(s.epoch), sum: s.sum } : null, plan: planOf(a.body.plan) };
    },
  };
}
