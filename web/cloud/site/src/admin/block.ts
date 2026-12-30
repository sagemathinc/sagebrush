// Blocking an account, and undoing it: the two forms on the admin page's view of one account.  Blocked: no sign-in, no
// session, no connection of its hosts, nothing new published, and what it published isn't shown
// (web/cloud/share/server.ts disableAccount, enableAccount).  Nothing is deleted and nothing of the person's is read.
// Reached only through the admin page's gate (server.ts), and with the checks of the LTI tool's writes (lti.ts): a
// same-origin POST, by a session re-authenticated within the last 5 minutes, with a single-use form token of this admin,
// session, account and action; and its audit row, with the account it is about, written before anything is changed.
import { disableAccount, drainRevokes, enableAccount, type Ctx, type ShareEnv } from "../../../share/server.ts";
import { issue, LTI_REAUTH_MS, type LtiGate, newTokens, reauthAt, reauthLink, take, token } from "./lti.ts";
import { SQL } from "./queries.ts";
import { esc } from "./render.ts";

export type BlockOp = "block" | "unblock";
const FORM_BODY_MAX = 2048;
const page = (id: string) => `/admin/account/${id}`;
/** a form's name in its token's row: one account's, one action's */
const formOf = (op: BlockOp, id: string) => `${op}:${id}`;
export const when = (s: unknown) => new Date(Number(s) * 1000).toISOString().replace(".000Z", "Z");
export const recent = (g: LtiGate) => { const t = reauthAt(g.who); return t !== null && g.now() * 1000 - t <= LTI_REAUTH_MS; };

/** The account view's section: what blocking does, and the form for it, or why there is none. */
export async function blockSection(g: LtiGate, r: { account_id: string; deleting?: unknown; disabled?: unknown }, listed: boolean, head: boolean): Promise<string> {
  const op: BlockOp = r.disabled == null ? "block" : "unblock", id = r.account_id;
  const said = op === "block"
    ? "Blocking ends this account's sessions and its hosts' connections, and refuses its sign-in. What it published answers \"not available\". Addresses already given out for its stored files stop within 10 minutes. This account's own hosts may go on saving to their own copies here for up to an hour. Nothing is deleted, and unblocking undoes it. Except for what it pays: if it has a plan or a trial of its own, that ends for good and nothing more is charged, and after unblocking the person has to start a new one."
    : `Blocked since ${when(r.disabled)}. Unblocking lets the person sign in again, lets their hosts connect and save again, and shows what they published again.`;
  const section = (what: string) => `<h2>Block</h2><p>${esc(said)}</p>${what}`;
  if (r.deleting != null) return "<h2>Block</h2><p>This account is being deleted.</p>";
  if (op === "block" && listed) return section("<p>This account is on the admin list (ADMIN_ACCOUNTS). Take it off the list first.</p>");
  if (!recent(g)) return section(`<p>This needs a sign-in within the last 5 minutes: <a href="${esc(reauthLink(g.who.kind, page(id)))}">sign in again</a>.</p>`);
  if (head) return section("");
  const t = newTokens(), tok = token(t, formOf(op, id));
  await issue(g, t);
  return section(`<form method="post" action="${esc(page(id))}/${op}"><label><input type="checkbox" name="confirm" value="yes" required> I mean it</label><input type="hidden" name="form_token" value="${tok}"> <button>${op === "block" ? "Block this account" : "Unblock this account"}</button></form>`);
}

/** What a form of the admin page sent (here, and vat.ts's): only from the page itself, by a session re-authenticated within the
 * last 5 minutes; else the refusal.  `back`: the page to come back to after signing in. */
export async function sentForm(req: Request, g: LtiGate, back: string): Promise<URLSearchParams | Response> {
  if (!g.sameOrigin) return g.refuse(403, "only from this page");
  if (!recent(g)) { const to = reauthLink(g.who.kind, back); return g.refuse(403, `sign in again first (within 5 minutes): ${to}`, { "x-reauth": to }); }
  if ((req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") return g.refuse(415, "unsupported form");
  const len = req.headers.get("content-length");
  if (len === null || !/^[0-9]{1,9}$/.test(len) || Number(len) > FORM_BODY_MAX) return g.refuse(413, "too large");
  return new URLSearchParams(await req.text());
}
/** Takes the form's token, once, and then records the action with the account it is about (`target`, its hash); a refusal if
 * either can't be done: then nothing may be changed. */
export async function onceRecorded(g: LtiGate, form: string, tok: string | null, view: string, target: string): Promise<Response | null> {
  let taken: boolean;
  try {
    taken = await take(g, form, tok ?? undefined);
  } catch {
    return g.refuse(503, "the form couldn't be checked; try again");
  }
  if (!taken) return g.refuse(403, "this form is no longer valid: open the page again");
  // (recorded first, with whose account it is; if either row can't be written, nothing is done)
  try {
    const row = await g.db.prepare(SQL.AUDIT).bind(g.now(), g.who.id, view, target, null, null, null).first<{ id: number }>();
    await g.db.prepare(SQL.TARGETS).bind(row!.id, JSON.stringify([target])).run();
  } catch {
    return g.refuse(503, "the action couldn't be recorded, so nothing was done");
  }
  return null;
}

/** The POST of either form, for an admitted admin; `target`, the account's hash. */
export async function handleBlock(req: Request, env: ShareEnv, ctx: Ctx, g: LtiGate, op: BlockOp, id: string, target: string, listed: boolean): Promise<Response> {
  const f = await sentForm(req, g, page(id));
  if (f instanceof Response) return f;
  if (f.get("confirm") !== "yes") return g.refuse(400, "tick the box to confirm");
  const no = await onceRecorded(g, formOf(op, id), f.get("form_token"), op, target);
  if (no) return no;
  if (op === "block" && listed) return g.refuse(409, "this account is on the admin list (ADMIN_ACCOUNTS): take it off the list first");
  try {
    const a = await g.db.prepare(SQL.STATE).bind(id).first<{ deleting: number | null; disabled: number | null }>();
    if (!a) return g.refuse(404, "no such account");
    if (a.deleting !== null) return g.refuse(409, "this account is being deleted");
    // (done by another form since this one was made: nothing is changed, the time of the first block neither)
    if ((a.disabled !== null) === (op === "block")) {
      const said = a.disabled === null ? "This account isn't blocked. Nothing was changed." : `This account was blocked already, since ${when(a.disabled)}. Nothing was changed.`;
      return g.respond(200, g.page("Account", `<p>${esc(said)}</p><p><a href="${esc(page(id))}">Back to the account</a></p>`));
    }
    if (op === "block") {
      await disableAccount(env, id);
      ctx.waitUntil(drainRevokes(env, 25, 6000));
    } else await enableAccount(env, id);
  } catch {
    return g.refuse(503, "it didn't finish: open the account's page again to see its state");
  }
  return g.respond(303, null, { location: page(id) });
}
