// Why a conversation's wakes haven't reached its agent yet, as this host says it (sensor.list) and the page reads it
// (web/agents/activity/data.ts).

/** A limit that's reached: a paid chat's own, the host's, or a chat's share of the host's. */
export type Spent = { of: "chat" | "host" | "share"; used: number; limit: number };
/** The ordinary waits, which end by themselves: busy (its agent works: they go as the turn ends), restart (the host's),
 *  later (`until`: a paid model's reminders have a time between them; or a file has started all the turns it
 *  may within an hour, `turns`: then the first of them go, `first`, if others wait longer), soon (about to go), next (marked low: they begin no
 *  turn, and go with the next one). What holds them: paused (by
 *  the person), refused (its provider refuses whatever it's asked, till its context is cleared), limit (`limit`), failing
 *  (`since`, and what: `error`). */
export type HeldWhy = "busy" | "restart" | "later" | "soon" | "next" | "paused" | "refused" | "limit" | "failing";
/** lines: how many new lines they are, if watched files' are all there is. `why`: the reason in words (what pages before
 *  `reason` show). */
export type HeldWakes = { conversation: string; n: number; /** …how many of them begin no turn */ lows?: number; oldest: number; why: string; reason: HeldWhy; lines?: number; until?: number; /** busy, but they go into the running turn, in a moment */ minute?: true; turns?: number; first?: true; /** later: what isn't urgent comes together then (chats/turn-rate.ts) */ together?: true; limit?: Spent; since?: number; error?: string };
