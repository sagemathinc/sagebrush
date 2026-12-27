// How much of an agent's instructions the person's notes may take (store.ts, standingPart), in characters. Nothing else is
// here, so that the Agents page can read it too: it says of a note that is too long that it isn't given whole.
export const PROFILE_BUDGET = 1500, STANDING_BUDGET = 8000;
/** Whether a note is longer than all the room there is for its kind: agents look it up, pinned or not. (One that fits may
 *  still be left out, when others took the room.) */
export const tooLong = (n: { kind: string; description: string; body: string }) => (n.kind === "profile" ? n.description.length + n.body.length + 8 > PROFILE_BUDGET : n.description.length + n.body.length + 16 > STANDING_BUDGET);
