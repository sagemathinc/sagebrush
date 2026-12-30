// What the site's mails say: plain text, from amounts and days alone.  `words`: the version of a mail's words, a new one
// whenever they change; the outbox writes down which one went out.
const DAY = 86400;
export const money = (cents: number) => `$${Math.floor(cents / 100).toLocaleString("en-US")}.${String(cents % 100).padStart(2, "0")}`;
/** A day as it is written in a mail: in UTC. */
export const day = (at: number) => new Date(at * 1000).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });

export interface Data {
  /** to the buyer: a payment that Stripe had begun already when they cancelled */
  paid_after_cancel: { cancelled_at: number; paid_at: number; cents: number };
  /** the same, where the purchase was given up before any plan began; cancelled_at: when that was */
  paid_after_giving_up: { cancelled_at: number; paid_at: number; cents: number };
}
export type What = keyof Data;
type Text<D> = { words: string; make: (d: D) => { subject: string; text: string } };

const comesBack = (d: Data["paid_after_cancel"], did: string, now: string) => `${did} on ${day(d.cancelled_at)}. A payment of ${money(d.cents)} still went through on ${day(d.paid_at)}. We're sorry.

You get all of it back, and you needn't do anything. We will send ${money(d.cents)} back to the card you paid with within one working day. Your bank may take some days more to show it.

${now} If you don't see the money by ${day(d.paid_at + 14 * DAY)}, write to help@sagemath.com.

SageMath, Inc.
`;

export const TEXTS: { [K in What]: Text<Data[K]> } = {
  paid_after_cancel: { words: "1", make: (d) => ({
    subject: "A payment went through after you cancelled. You get it back",
    text: comesBack(d, "You cancelled your Sagebrush plan", "Your plan stays cancelled."),
  }) },
  paid_after_giving_up: { words: "1", make: (d) => ({
    subject: "A payment went through for a plan you didn't take. You get it back",
    text: comesBack(d, "You gave up buying a Sagebrush plan", "No plan was started."),
  }) },
};
