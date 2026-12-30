// One thing at a time about an account's buying.  The card that is charged and the VAT number are the customer's at Stripe, not
// the payment page's: a request with an earlier page, held up on its way, would put its own card or number under what another
// tab pays a moment later.  So /checkout, /return, /pay and /drop take turns, wherever they run.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";
import type { Fetch } from "./stripe.ts";

/** For how long a turn is kept without a word (seconds), and how long a request that changes something at Stripe may take
 * (milliseconds): much less, so that it has come to an end there before anybody else begins. */
export const LEASE_S = 90, CHANGE_MS = 20_000;
/** For how long nobody else begins after a request whose outcome isn't known (seconds). */
export const UNSURE_S = 180;
/** For how long the next one waits for its turn, and how often it asks (milliseconds). */
export const WAIT_MS = 8000, AGAIN_MS = 250;

/** The turn is somebody else's.  `wait`: seconds, until it ends by itself at the latest. */
export class Busy extends Error { constructor(readonly wait: number) { super("another request of this account is at work"); } }
/** Whether an answer is an object of Stripe's: one that isn't doesn't say what was done. */
const whole = (body: ArrayBuffer): boolean => {
  try {
    return typeof JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)).object === "string";
  } catch {
    return false;
  }
};
const changed = (r: unknown) => Number((r as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0) === 1;

/** Does `f` in this account's turn, with a `fetch` for Stripe that keeps to it.  Throws Busy where the turn doesn't come. */
export async function inTurn<T>(db: D1, account: string, nowS: () => number, o: { fetch?: Fetch; waitMs?: number }, f: (fetch: Fetch, turn: string) => Promise<T>): Promise<T> {
  const me = newGrantId(), send: Fetch = o.fetch ?? ((u, i) => fetch(u, i));
  const take = async () => changed(await db.prepare(`INSERT INTO billing_turns (account_id, holder, until) VALUES (?1, ?2, ?3)
    ON CONFLICT (account_id) DO UPDATE SET holder = excluded.holder, until = excluded.until WHERE until <= ?4`).bind(account, me, nowS() + LEASE_S, nowS()).run());
  for (let left = o.waitMs ?? WAIT_MS; !(await take()); left -= AGAIN_MS) {
    if (left <= 0) {
      const until = (await db.prepare("SELECT until FROM billing_turns WHERE account_id = ?1").bind(account).first<{ until: number }>())?.until ?? nowS();
      throw new Busy(Math.min(UNSURE_S, Math.max(1, until - nowS())));
    }
    await new Promise((r) => setTimeout(r, AGAIN_MS));
  }
  let unsure = false;
  const OPEN = "EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = ?1 AND a.disabled IS NULL AND a.deleting IS NULL)";
  const own: Fetch = async (url, init) => {
    if ((init?.method ?? "GET") === "GET") return send(url, init);
    // (it is still ours, and for long enough, and the account is still there: one that was held up until somebody else had their
    // turn, or whose account was closed or shut out, changes nothing more)
    if (!changed(await db.prepare(`UPDATE billing_turns SET until = ?3 WHERE account_id = ?1 AND holder = ?2 AND until > ?4 AND ${OPEN}`).bind(account, me, nowS() + LEASE_S, nowS()).run())) throw new Error("the turn is over");
    // (no answer, or one that came to pieces, or Stripe still at work on it: what comes of it isn't known)
    const was = unsure; unsure = true;
    const r = await send(url, { ...init, signal: AbortSignal.timeout(CHANGE_MS) }), body = await r.arrayBuffer();
    unsure = was || r.status === 409 || r.status >= 500 || (r.ok && !whole(body));
    return new Response(body, { status: r.status, headers: r.headers });
  };
  try {
    return await f(own, me);
  } finally {
    // (then the turn ends by itself, once Stripe has surely done it or won't: the next one reads there how things stand)
    await (unsure ? db.prepare("UPDATE billing_turns SET until = ?3 WHERE account_id = ?1 AND holder = ?2").bind(account, me, nowS() + UNSURE_S)
      : db.prepare("DELETE FROM billing_turns WHERE account_id = ?1 AND holder = ?2").bind(account, me)).run().catch(() => {});
  }
}
