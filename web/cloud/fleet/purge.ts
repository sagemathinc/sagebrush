// What a deleted account leaves in the fleet's database (FLEET_DB): its fleet, with the fleet's chain, hosts, agents,
// grants, transfers and pairings, removed in one batch (one transaction), so a repeat finds all of it or nothing.  Its
// hosts can then get no lease: no fleet lists them.  What the hosts themselves hold (their files and chats) is on the
// person's own computers and isn't touched.  Part of the account's purge (web/cloud/share/server.ts purgeAccount), which
// marks the account deleted first, so none of the person's routes writes here again.
//
// A new table that names a fleet, a host, an agent or an account needs its line here: the account's deletion test
// (web/cloud/share/test-account-delete.mjs) has a row of every table and fails without it.
import type { D1, D1Stmt } from "../share/server.ts";

const FLEET = "(SELECT fleet FROM fleet_accounts WHERE account = ?1)";
/** the fleet's hosts: those it has certified, and those whose pairing this account claimed */
const HOSTS = `SELECT host FROM fleet_hosts WHERE fleet = ${FLEET} UNION SELECT host FROM fleet_pairings WHERE fleet = ${FLEET} OR claim_account = ?1`;
/** the agents it has, and had */
const AGENTS = `SELECT agent FROM fleet_agents WHERE fleet = ${FLEET} UNION SELECT agent FROM fleet_retired_agents WHERE fleet = ${FLEET}`;
/** Rows found through the lists above, so before the tables those read */
const FOUND = [
  `DELETE FROM lease_nonces WHERE host IN (${HOSTS})`,
  `DELETE FROM fleet_pairing_nonces WHERE host IN (${HOSTS})`,
  `DELETE FROM lease_clock WHERE agent IN (${AGENTS})`,
  `DELETE FROM lease_pending WHERE agent IN (${AGENTS})`,
  "DELETE FROM fleet_pairing_approvals WHERE account = ?1",
  `DELETE FROM fleet_pairings WHERE fleet = ${FLEET} OR claim_account = ?1`,
  "DELETE FROM fleet_bucket_hits WHERE key IN ('pair-lookup:' || ?1, 'pair-approve:' || ?1)",
];
/** Tables keyed by the fleet itself */
const BY_FLEET = [
  "fleet_agents", "fleet_retired_agents", "fleet_chain_entries", "fleet_chain_hashes", "fleet_fence_acks", "fleet_grants",
  "fleet_host_candidates", "fleet_host_certs", "fleet_host_liveness", "fleet_host_queue", "fleet_host_self_revocations",
  "fleet_pair_attestations", "fleet_request_nonces", "fleet_revocations", "fleet_transfer_results", "fleet_transfers", "fleet_hosts",
];

/** Everything of `account`'s in FLEET_DB, deleted; nothing where this site has no fleets. */
export async function purgeFleet(env: object, account: string): Promise<void> {
  const db = (env as { FLEET_DB?: D1 }).FLEET_DB;
  if (!db || !(await db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'fleet_accounts'").first())) return;
  const all: D1Stmt[] = [...FOUND, ...BY_FLEET.map((t) => `DELETE FROM ${t} WHERE fleet = ${FLEET}`), "DELETE FROM fleet_accounts WHERE account = ?1"].map((sql) => db.prepare(sql).bind(account));
  await db.batch(all);
}
