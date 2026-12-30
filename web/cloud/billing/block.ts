// What an admin's block does to a plan.  A file of its own: share/server.ts needs this, and nothing that speaks to Stripe.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";

/** For billing_ends: one that is on the list stays as it is.  (Its table knows a second kind, to stop with its period: nothing
 * writes that now, and if there were one it would end now) */
export const NOW_WINS = "ON CONFLICT (id) DO UPDATE SET how = 'now', created_at = excluded.created_at, tried_at = NULL, customer_id = excluded.customer_id, charge_id = excluded.charge_id, account_id = excluded.account_id, why = excluded.why WHERE how = 'end' AND excluded.how = 'now'";

/**
 * What an admin's block does to what the account pays (share/server.ts disableAccount, in the transaction that blocks it):
 * its plan is over, for good, and ends at Stripe.  Not left to the next look: the block may be taken back before that.
 */
export function shutOut(db: D1, account: string, now: number) {
  const PAYS = "account_id = ?1 AND subscription_id IS NOT NULL AND over_id IS NOT subscription_id";
  return [
    // (whose it is and what was paid: what we owe back for it is written down as it ends there, plan.ts endAtStripe)
    db.prepare(`INSERT INTO billing_ends (id, how, created_at, customer_id, charge_id, account_id, why) SELECT subscription_id, 'now', ?2, customer_id, charge_id, account_id, 'blocked' FROM billing_accounts WHERE ${PAYS} ${NOW_WINS}`).bind(account, now),
    // (never looked at: nobody has had anything for what was paid until now, so none of it counts as used)
    db.prepare(`INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) SELECT subscription_id, customer_id, account_id, COALESCE(paid_n, 0), ?2 FROM billing_accounts WHERE ${PAYS} ON CONFLICT DO NOTHING`).bind(account, now),
    db.prepare(`UPDATE billing_accounts SET fence = ?3, state = 'blocked', checked_at = ?2, over_id = subscription_id WHERE ${PAYS}`).bind(account, now, newGrantId()),
    db.prepare("INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT id, ?2, 'stripe', 'revoke', 'blocked' FROM grants WHERE source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL").bind(account, now),
    db.prepare("UPDATE grants SET revoked_at = ?2, revoked_by = 'stripe', revoke_reason = 'blocked' WHERE source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL").bind(account, now),
  ];
}
