// What an admin's block does to a plan.  A file of its own: share/server.ts needs this, and nothing that speaks to Stripe.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";

/** For billing_ends (one that was only to stop with its period may have to end now; never the reverse) */
export const NOW_WINS = "ON CONFLICT (id) DO UPDATE SET how = 'now', created_at = excluded.created_at, tried_at = NULL WHERE how = 'end' AND excluded.how = 'now'";

/**
 * What an admin's block does to what the account pays (share/server.ts disableAccount, in the transaction that blocks it):
 * its plan is over, for good, and ends at Stripe.  Not left to the next look: the block may be taken back before that.
 */
export function shutOut(db: D1, account: string, now: number) {
  const PAYS = "account_id = ?1 AND subscription_id IS NOT NULL AND over_id IS NOT subscription_id";
  return [
    db.prepare(`INSERT INTO billing_ends (id, how, created_at) SELECT subscription_id, 'now', ?2 FROM billing_accounts WHERE ${PAYS} ${NOW_WINS}`).bind(account, now),
    db.prepare(`UPDATE billing_accounts SET fence = ?3, state = 'blocked', checked_at = ?2, over_id = subscription_id WHERE ${PAYS}`).bind(account, now, newGrantId()),
    db.prepare("INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT id, ?2, 'stripe', 'revoke', 'blocked' FROM grants WHERE source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL").bind(account, now),
    db.prepare("UPDATE grants SET revoked_at = ?2, revoked_by = 'stripe', revoke_reason = 'blocked' WHERE source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL").bind(account, now),
  ];
}
