// The mail service: the one place that knows which it is.  There is none yet: mails are kept (outbox.ts) and nothing is sent.
export interface Letter {
  /** the same for each try of one mail: a service that knows the id already sends nothing twice */
  id: string;
  to: string;
  subject: string;
  text: string;
}
/** `final`: trying again is no use (it says that there is no such address). */
export type Answer = { ok: true; receipt: string } | { ok: false; final: boolean; why: string };
/** Throws where the service wasn't reached, or its answer was lost: the mail is tried again.  `why` never holds an address.
 * `limit` ends the call: give it to fetch. */
export type Post = (l: Letter, limit: AbortSignal) => Promise<Answer>;

export const provider = (_env: object): Post | null => null;
