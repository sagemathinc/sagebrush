// VAT numbers that wait for a person's yes (web/cloud/billing/vat.ts): the EU's register didn't confirm them, and nothing is
// charged with one before that.  /admin/vat lists the accounts; /admin/vat/ID shows the number of one, read from Stripe as an
// admin opens it, and the button that says yes to exactly that number.
// The number can be a person's own: it is on that one page alone, never in the list, an address, our tables or the log.
// Reached only through the admin page's gate (server.ts).  Each view has its row in the access log, with the accounts it shows,
// before Stripe is asked or a page is sent; the yes has the checks of the block form (block.ts).  A view changes nothing.
import { Stripe, type VatState } from "../../../billing/stripe.ts";
import { payments, type Payments, type TermsEnv } from "../../../billing/terms.ts";
import { allowVat, ANSWER_S, markOf, vatsToCheck } from "../../../billing/vat.ts";
import { onceRecorded, recent, sentForm, when } from "./block.ts";
import { issue, type LtiGate, newTokens, reauthLink, token } from "./lti.ts";
import { SQL } from "./queries.ts";
import { esc } from "./render.ts";

export const VAT_PATH = "/admin/vat";
/** the most that the list shows at once */
const MOST = 200;
const SAID: Record<VatState, string> = { unverified: "didn't know it", unavailable: "couldn't be asked", pending: "hasn't answered", verified: "knows it" };
const BACK = `<p><a href="${VAT_PATH}">Back to the list</a></p>`;
const pageOf = (id: string) => `${VAT_PATH}/${id}`;
/** a form's name in its token's row: one account's, one number's */
const formOf = (id: string, mark: string) => `vat-yes:${id}:${mark}`;
type Row = { customer: string | null; mark: string; state: VatState; at: number; ok_at: number | null; buys: number };

/** The response to /admin/vat and what is under it, for an admitted admin.  `hashOf`: an account's hash, as the access log has it. */
export async function handleVat(req: Request, url: URL, env: TermsEnv, g: LtiGate, hashOf: (id: string) => Promise<string>): Promise<Response> {
  const m = url.pathname.slice(VAT_PATH.length).match(/^(?:\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/yes)?)?$/);
  if (!m) return g.refuse(404, "not found");
  const id: string | undefined = m[1], post = m[2] !== undefined;
  if (post ? req.method !== "POST" : req.method !== "GET" && req.method !== "HEAD") return g.refuse(405, "method", { allow: post ? "POST" : "GET, HEAD" });
  const p = payments(env);
  if (typeof p === "string") return g.refuse(404, "payments are off on this site");
  if (post) return yes(req, g, id, hashOf);
  const show = (title: string, body: string) => g.respond(200, req.method === "HEAD" ? null : g.page(title, body));
  let view: number;
  try {
    view = (await g.db.prepare(SQL.AUDIT).bind(g.now(), g.who.id, id ? "vat-number" : "vat", id ? await hashOf(id) : null, null, null, null).first<{ id: number }>())!.id;
    if (id) await g.db.prepare(SQL.TARGETS).bind(view, JSON.stringify([await hashOf(id)])).run();
  } catch {
    return g.refuse(503, "the view couldn't be recorded, so nothing is shown");
  }
  if (id) return req.method === "HEAD" ? show("", "") : one(g, p, id, show);
  try {
    const rows = await vatsToCheck(g.db, g.now(), MOST);
    if (rows.length) await g.db.prepare(SQL.TARGETS).bind(view, JSON.stringify(await Promise.all(rows.map((r) => hashOf(r.account))))).run();
    const cells = rows.map((r) => `<tr><td class="l"><a href="${pageOf(esc(r.account))}">${esc(r.account)}</a></td><td class="l">${r.buys ? "<b>waits to buy</b>" : "has a plan"}</td><td class="l">${esc(SAID[r.state])}</td><td>${esc(when(r.at))}</td></tr>`).join("");
    return show("VAT numbers to look at", rows.length ? `<table><tr><th class="l">account</th><th class="l"></th><th class="l">the EU's register</th><th>since</th></tr>${cells}</table>${rows.length === MOST ? `<p>These are the first ${MOST}.</p>` : ""}` : "<p>None.</p>");
  } catch {
    return g.refuse(503, "the list couldn't be read, or what it shows couldn't be recorded; try again");
  }
}

/** One account's number, and the button. */
async function one(g: LtiGate, p: Payments, id: string, show: (title: string, body: string) => Response): Promise<Response> {
  const none = (why: string) => show("VAT number", `<p>${esc(why)}</p>${BACK}`);
  try {
    const r = await g.db.prepare(SQL.VAT).bind(id).first<Row>();
    if (!r || r.customer === null) return none("This account has no VAT number that waits.");
    const v = (await new Stripe({ key: p.key, live: p.live }).vats(r.customer)).at(-1);
    if (!v) return none("There is no VAT number of this account at Stripe any more.");
    const mark = await markOf(id, v.value), said = `<p>${esc(v.value)}</p><p>${r.buys ? "This buyer waits: nothing is paid yet." : "This account has a plan, which goes on either way."} The EU's register ${esc(SAID[v.state])}. On the list since ${esc(when(r.at))}. <a href="/admin/account/${esc(id)}">The account</a></p>`;
    const end = (why: string) => show("VAT number", `${said}<p>${esc(why)}</p>${BACK}`);
    if (v.state === "verified") return end("It needs no yes.");
    if (mark !== r.mark) return end("It was given a moment ago, in place of the one on the list. Look again later.");
    if (r.ok_at !== null) return end(`An admin said yes to it on ${when(r.ok_at)}.`);
    if (v.state === "pending" && r.state === "pending" && g.now() - r.at < ANSWER_S) return end("Its answer should come within minutes. Look again then.");
    if (!recent(g)) return show("VAT number", `${said}<p>A yes needs a sign-in within the last 5 minutes: <a href="${esc(reauthLink(g.who.kind, pageOf(id)))}">sign in again</a>.</p>${BACK}`);
    const t = newTokens(), tok = token(t, formOf(id, mark));
    await issue(g, t);
    return show("VAT number", `${said}<form method="post" action="${pageOf(esc(id))}/yes"><input type="hidden" name="mark" value="${mark}"><input type="hidden" name="form_token" value="${tok}"><button>Yes, sell with this number</button></form><p>Nothing is charged by this.</p>${BACK}`);
  } catch {
    return g.refuse(503, "the number couldn't be read; try again");
  }
}

/** The POST of the button. */
async function yes(req: Request, g: LtiGate, id: string, hashOf: (id: string) => Promise<string>): Promise<Response> {
  const f = await sentForm(req, g, pageOf(id));
  if (f instanceof Response) return f;
  const mark = f.get("mark") ?? "";
  if (!/^[0-9a-f]{64}$/.test(mark)) return g.refuse(400, "which number?");
  const no = await onceRecorded(g, formOf(id, mark), f.get("form_token"), "vat-yes", await hashOf(id));
  if (no) return no;
  try {
    if (await allowVat(g.db, id, mark, await hashOf(g.who.id), g.now())) return g.respond(303, null, { location: VAT_PATH });
  } catch {
    return g.refuse(503, "it didn't finish: open the number's page again to see how it stands");
  }
  return g.respond(409, g.page("VAT number", `<p>That number doesn't wait any more. Nothing was changed.</p>${BACK}`));
}
