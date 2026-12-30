// The ledger (ledger.mjs) as a Durable Object: one object for all relays, over its own SQL storage.  Calls come one at a time,
// and a message is taken whole or not at all.
//
// LEDGER_LIMITS: ledger.mjs's limits as one JSON text.  One that is missing or makes no sense stops the object, so every call
// fails and the relays let nobody new in: a typing error must not lift a limit.
//
// Nothing here checks who is calling, and nothing exports a way in from outside: that is ledger-worker.mjs, in front.
import { DurableObject } from "cloudflare:workers";
import { ledger } from "./ledger.mjs";

export class RelayLedger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    let limits;
    // (a list with one text in it would be read as that text; and not the parser's own words: they quote the setting)
    if (typeof env.LEDGER_LIMITS !== "string") throw new Error("LEDGER_LIMITS must be a text");
    try { limits = JSON.parse(env.LEDGER_LIMITS); } catch { throw new Error("LEDGER_LIMITS isn't JSON"); }
    this.ledger = ledger({ limits, sql: (q, ...v) => ctx.storage.sql.exec(q, ...v).toArray(), atomic: (f) => ctx.storage.transactionSync(f) });
  }
  /** a relay's message; its answer, or null for what is no message */
  tell(message) { return this.ledger.tell(message); }
  /** how full it is: numbers only */
  look() { return this.ledger.look(); }
}
