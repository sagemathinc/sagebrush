// A payment that went through after the person had cancelled: Stripe did a request long after we had given it up, or their bank
// said yes at that very moment.  Its subscription ends at once, and what was taken is owed back (billing_owed): a person gives it
// back, all of it, on the same working day, and it is never the refund that a buyer asks for by themselves.  Two are told of it, we
// and the buyer.  That is written down here, one row for a payment, and stays open until each of them was told; and every day we are told
// again until the money is back.
import type { D1 } from "../share/server.ts";

/** Writes it down, once for a payment, where that came after the person had taken their yes back.  `paid`: when. */
export const noteLate = (db: D1, charge: string, paid: number, now: number) =>
  // (their last yes before it was taken back; or it is one of a subscription that never became theirs, and any was)
  db.prepare(`INSERT INTO billing_late (charge_id, account_id, cents, cancelled_at, paid_at, at)
    SELECT o.ref, o.account_id, o.cents, a.dropped_at, ?2, ?3 FROM billing_owed o JOIN billing_agreed a ON a.account_id = o.account_id AND a.dropped_at <= ?2
    WHERE o.ref = ?1 AND (o.why = 'not begun' OR NOT EXISTS (SELECT 1 FROM billing_agreed b WHERE b.account_id = o.account_id AND b.last_at <= ?2 AND b.last_at > a.dropped_at))
    ORDER BY a.dropped_at DESC LIMIT 1 ON CONFLICT DO NOTHING`).bind(charge, paid, now).run();

export type Late = { charge: string; account: string; cents: number; cancelled_at: number; paid_at: number; us_at: number | null; buyer_at: number | null };
/** What we or the buyer weren't told yet, the oldest first.  `account`: its id, or the hash of one that is closed since. */
export const untold = async (db: D1, whom: "us" | "buyer", most = 200): Promise<Late[]> =>
  (await db.prepare(`SELECT charge_id AS charge, account_id AS account, cents, cancelled_at, paid_at, us_at, buyer_at FROM billing_late WHERE ${whom}_at IS NULL ORDER BY at, charge_id LIMIT ?1`).bind(most).all<Late>()).results;
/** They were told: only once that has surely gone out. */
export const told = async (db: D1, charge: string, whom: "us" | "buyer", now: number): Promise<void> => {
  await db.prepare(`UPDATE billing_late SET ${whom}_at = ?2 WHERE charge_id = ?1 AND ${whom}_at IS NULL`).bind(charge, now).run();
};
/** How many of them aren't given back yet: settled once Stripe says that nothing of the payment is left (refund.ts). */
const notBack = async (db: D1): Promise<number> => (await db.prepare("SELECT COUNT(*) AS n FROM billing_late l JOIN billing_owed o ON o.ref = l.charge_id WHERE o.settled_at IS NULL").first<{ n: number }>())!.n;
/** Raises the warning for us: at once, where we weren't told of a payment; and `daily`, also on a weekend, until the last of
 * them is given back, whoever was told.  It goes to the log alone, which nobody has to read: so nothing is marked as told. */
export async function warnUs(db: D1, daily = false): Promise<void> {
  const news = (await untold(db, "us")).length, open = daily ? await notBack(db) : 0;
  if (news > 0 || open > 0) console.log(JSON.stringify({ code: "billing_charged_after_cancel", new: news, ...(daily ? { not_back: open } : {}) }));
}
