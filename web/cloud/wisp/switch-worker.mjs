// The off switch (switch.mjs) as a Durable Object, and the way in for a person: POST with the switch's own key, which no program of ours
// has.  They belong in the Worker that starts the relays' containers; its object for one container is a class with keeper's hear,
// bound as RELAYS, by the container's name.
//
// SWITCH_KEY, SWITCH_KEY_NEXT: as the ledger's (door.mjs).  SWITCH_TELL_MS: how long a container's answer is waited for; longer than the
// keeper's confirmMs twice and askMs six times, since it may be in the middle of a look, and either may have to stop the container.
import { DurableObject } from "cloudflare:workers";
import { knock, no } from "./door.mjs";
import { theSwitch } from "./switch.mjs";

export class RelaySwitch extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const tellMs = Number(env.SWITCH_TELL_MS);
    if (!Number.isSafeInteger(tellMs) || tellMs < 1) throw new Error("SWITCH_TELL_MS must be a number of milliseconds");
    this.it = theSwitch({ sql: (q, ...v) => ctx.storage.sql.exec(q, ...v).toArray(), atomic: (f) => ctx.storage.transactionSync(f), tellMs,
      tell: (name) => env.RELAYS.get(env.RELAYS.idFromName(name)).hear() });
  }
  ask(name, its) { return this.it.ask(name, its); }
  say(m) { return this.it.say(m); }
}

/** the one switch */
export const switchOf = (env) => env.SWITCH.get(env.SWITCH.idFromName("all"));

/** a person's request to `path` */
export async function person(req, env, path) {
  const { refused, message } = await knock(req, { keys: [env.SWITCH_KEY, env.SWITCH_KEY_NEXT], most: 1024, path });
  if (refused) return refused;
  try {
    const a = await switchOf(env).say(message);
    return Response.json(a, { status: a.error ? 400 : 200, headers: { "cache-control": "no-store" } });
  } catch { return no(503); }
}
