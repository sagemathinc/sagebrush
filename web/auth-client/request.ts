// The one request path for sensitive actions (web/cloud/auth/sensitive.ts lists them; design: fresh-auth r1.2 §5).
//
//   sbRequest(account, build)   sends build()'s request, naming the account the page showed when the person chose the
//                               action.  Refused for want of a recent sign-in (401 fresh_auth_required, sent before
//                               anything ran), it asks the person to confirm it's them, then builds the request anew (a
//                               fleet write is signed again, with the new sign-in) and sends it once more, never twice.
//
// The person may confirm as somebody else.  So the account is the caller's, kept from the click, never read again from the
// session (that would compare the session with itself); the server compares it with the session's before all else and
// answers 409 account_mismatch; and nothing is repeated here unless the session is the same account's.
//
// The confirming window answers on a BroadcastChannel: a page with cross-origin-opener-policy: same-origin has no opener
// link to a window that has been to the sign-in provider.  Any page of this origin can send there, so a message is only a
// hint: it makes this page ask the server about its session, and carries nothing but {type, id, ok}.

export const ACCOUNT_HEADER = "x-sagebrush-account";
export const CHANNEL = "sb-fresh-auth";

/** The refusal's body, as the server sends it. */
export interface Refusal { readonly action: string; readonly max_age_ms: number }
/** What the server says of this page's session, in durations, so the two clocks needn't agree: every name
 * its account goes by (its id; its hash), how long ago its sign-in was confirmed (null: never), and how much longer that counts (0: it doesn't). */
export interface SessionNow { readonly accounts: readonly string[]; readonly confirmedAgoMs: number | null; readonly freshLeftMs: number }
export type Asked = "confirmed" | "cancelled" | "other-account";

/** The dialog, as the page draws it. `closed` is called when the person closes it; `recheck` when they come back. */
export interface Dialog { close(): void }
export interface Deps {
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** the server's answer about this page's session now; null when it can't be had */
  session(): Promise<SessionNow | null>;
  open(q: { id: string; refusal: Refusal; closed: () => void; recheck: () => void }): Dialog;
  /** listens on the channel until the returned function is called */
  listen(on: (message: unknown) => void): () => void;
  /** a dialog's id: 128 random bits, base64url */
  newId(): string;
}

export const newId = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

const isRefusal = (v: unknown): v is Refusal & { error: string } => {
  const b = v as { error?: unknown; action?: unknown; max_age_ms?: unknown } | null;
  return typeof b === "object" && b !== null && b.error === "fresh_auth_required" && typeof b.action === "string" && typeof b.max_age_ms === "number";
};
async function refusalOf(r: Response): Promise<Refusal | null> {
  if (r.status !== 401) return null;
  const b: unknown = await r.clone().json().catch(() => null);
  return isRefusal(b) ? { action: b.action, max_age_ms: b.max_age_ms } : null;
}

/** Whether a session is `account`'s with a sign-in recent enough for `q`. */
export const covers = (s: SessionNow, account: string, q: Refusal): boolean =>
  s.accounts.includes(account) && s.freshLeftMs > 0 && s.confirmedAgoMs !== null && s.confirmedAgoMs <= q.max_age_ms;

export type Outcome = { readonly kind: "answer"; readonly response: Response } | { readonly kind: "cancelled" } | { readonly kind: "other-account" };

export function requester(d: Deps) {
  // (at most one dialog: a second action refused while it is open waits for the same answer, if it is the same account's)
  let open: { account: string; answer: Promise<Asked> } | null = null;

  function ask(account: string, refusal: Refusal): Promise<Asked> {
    if (open) return open.account === account ? open.answer : Promise.resolve("other-account");
    const answer = new Promise<Asked>((resolve) => {
      const id = d.newId();
      let done = false, asking = false, again = false;
      const end = (a: Asked) => {
        if (done) return;
        done = true;
        stop();
        open = null;
        dialog.close();
        resolve(a);
      };
      // (one question at a time; a hint that comes meanwhile asks once more, as the answer under way may predate it)
      const recheck = async () => {
        if (done) return;
        if (asking) { again = true; return; }
        asking = true;
        do {
          again = false;
          const s = await d.session().catch(() => null);
          if (done) return;
          if (s && !s.accounts.includes(account)) return end("other-account");
          if (s && covers(s, account, refusal)) return end("confirmed");
        } while (again);
        asking = false;
      };
      const stop = d.listen((m) => {
        const v = m as { type?: unknown; id?: unknown; ok?: unknown } | null;
        if (typeof v === "object" && v !== null && v.type === CHANNEL && v.id === id && v.ok === true) void recheck();
      });
      const dialog = d.open({ id, refusal, closed: () => end("cancelled"), recheck: () => void recheck() });
    });
    open = { account, answer };
    return answer;
  }

  return async function sbRequest(account: string, build: () => { url: string; init: RequestInit } | Promise<{ url: string; init: RequestInit }>): Promise<Outcome> {
    if (!account) throw new Error("sbRequest: the account the page showed is required");
    const send = async () => {
      const { url, init } = await build();
      const headers = new Headers(init.headers);
      headers.set(ACCOUNT_HEADER, account);
      return d.fetch(url, { ...init, headers, credentials: "same-origin" });
    };
    const first = await send();
    const refusal = await refusalOf(first);
    if (!refusal) return { kind: "answer", response: first };
    const a = await ask(account, refusal);
    if (a !== "confirmed") return { kind: a };
    return { kind: "answer", response: await send() };
  };
}
