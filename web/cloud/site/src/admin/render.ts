// The admin page's HTML (admin-visibility-plan r1d §2): plain server-rendered strings, no script, no external
// asset; every value goes through esc().  Metadata (account ids, counts, bytes, times and states) and, in the account
// browser's views (admin-account-browse r2), verified emails, sign-in providers and labels; never content or file names.

import type { Paid, Sites } from "../../../share/paid.ts";

/** HTML-escaped text: & < > " ' */
export function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
const num = (v: unknown) => esc(Number(v ?? 0).toLocaleString("en-US"));
const bytes = (v: unknown) => {
  const n = Number(v ?? 0);
  return esc(n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KiB` : n < 1 << 30 ? `${(n / (1 << 20)).toFixed(1)} MiB` : `${(n / (1 << 30)).toFixed(2)} GiB`);
};
const time = (v: unknown) => (v == null ? "–" : esc(new Date(Number(v) * 1000).toISOString().replace(".000Z", "Z")));
/** a day as people read it, in UTC: January 29, 2027 */
const day = (v: unknown) => (v == null ? "–" : esc(new Date(Number(v) * 1000).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })));
/** last_active: the UTC hour it fell in */
const hour = (v: unknown) => (v == null ? "–" : esc(new Date(Number(v) * 1000).toISOString().slice(0, 13) + ":00Z"));

const STYLE = "body{font:14px system-ui,sans-serif;margin:24px;color:#222}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 8px;text-align:right}td.l,th.l{text-align:left}nav a{margin-right:12px}footer{margin-top:24px;color:#777;font-size:12px}";

export function page(title: string, body: string, rowsRead: number | null): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${esc(title)} · Sagebrush admin</title><style>${STYLE}</style></head><body><nav><a href="/admin">Overview</a><a href="/admin/accounts">Accounts</a><a href="/admin/activity">Activity</a><a href="/admin/health">Health</a><a href="/admin/log">Access log</a><a href="/admin/lti">LTI tool</a><a href="/admin/vat">VAT numbers</a></nav><h1>${esc(title)}</h1>${body}<footer>No content or file names. Every page that shows an email or a VAT number is recorded in the access log.${rowsRead === null ? "" : ` D1 rows read for this page: ${num(rowsRead)}.`}</footer></body></html>`;
}

/** A refusal or a failure: no data at all. */
export function refusal(status: number, why: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Sagebrush admin</title></head><body><p>${esc(status)}: ${esc(why)}</p></body></html>`;
}

type Row = Record<string, unknown>;
/** What makes an account paid, in an admin's words */
const PAID_BY = { plan: "its own plan or trial", grant: "a grant from an admin", site: "a site licence" };
/** A sign-in provider's name, from an identity's issuer (its URL), never the subject. */
const provider = (issuer: unknown) => { const s = String(issuer ?? ""); return /workos/i.test(s) ? "WorkOS" : s === "dev" || s.startsWith("dev:") ? "dev sign-in" : s ? s.replace(/^https?:\/\//, "").split("/")[0] : "–"; };
const table = (head: string[], rows: string[][], left = 1) =>
  `<table><tr>${head.map((h, i) => `<th${i < left ? ' class="l"' : ""}>${esc(h)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i < left ? ' class="l"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</table>`;

export function overview(o1: Row, o2: Row, o3: Row[], o4: Row[], mails: { what: string; state: string; why: string | null; n: number; since: number }[]): string {
  // (only where something is wrong: the site's own mails that haven't gone within an hour)
  const stuck = mails.length ? `<h2>Mails that haven't gone</h2>${table(["mail", "state", "why", "count", "since"], mails.map((m) => [esc(m.what), esc(m.state), esc(m.why ?? "not tried yet"), num(m.n), time(m.since)]), 3)}` : "";
  return `${stuck}<h2>Accounts</h2>${table(["", "count"], [
    ["accounts", num(o1.accounts)], ["being deleted", num(o1.deleting)], ["active, last day", num(o1.active_1d)],
    ["active, last 7 days", num(o1.active_7d)], ["active, last 30 days", num(o1.active_30d)], ["signed in, last 30 days", num(o1.signed_in_30d)],
  ])}<h2>Sharing</h2>${table(["", "value"], [
    ["collections", num(o2.collections)], ["versions", num(o2.versions)], ["held bytes", bytes(o2.held_bytes)],
    ["manifest bytes", bytes(o2.manifest_bytes)], ["tombstones", num(o2.tombstones)], ["R2 delete backlog", num(o2.r2_delete_backlog)],
  ])}<h2>Sync</h2>${o3.length ? table(["state", "accounts", "claimed bytes"], o3.map((r) => [esc(r.state), num(r.n), bytes(r.claim_bytes)])) : "<p>No sync accounts.</p>"}<h2>Purges, last 30 days</h2>${o4.length ? table(["kind", "status", "count"], o4.map((r) => [esc(r.kind), esc(r.status), num(r.n)]), 2) : "<p>None.</p>"}`;
}

export interface AccountRow extends Row { account_id: string }
const stateOf = (r: AccountRow) => (r.deleting != null ? "deleting" : r.disabled != null ? "blocked" : "active");
/** Each shown account's verified emails (at most 5) and its labels, for the account browser's views (r2 §3). */
export interface Who { emails: Map<string, string[]>; labels: Map<string, string[]> }
const emailsOf = (who: Who, id: string) => { const e = who.emails.get(id) ?? []; return e.length ? e.map(esc).join("<br>") : "–"; };
const labelsOf = (who: Who, id: string) => (who.labels.get(id) ?? []).map(esc).join("<br>");
const accountRows = (rows: AccountRow[], sync: Map<string, Row>, who: Who) => rows.map((r) => {
  const s = sync.get(r.account_id);
  return [`<a href="/admin/account/${esc(r.account_id)}">${esc(r.account_id)}</a>`, emailsOf(who, r.account_id), labelsOf(who, r.account_id), stateOf(r), time(r.created), time(r.last_login), hour(r.last_active), num(r.sessions), num(r.shares), bytes(r.shared_bytes), esc(s ? `${s.state} (gen ${s.generation})` : "off"), s ? bytes(s.claim_bytes) : "–"];
});
const ACCOUNT_HEAD = ["account", "verified email", "labels", "state", "created", "last sign-in", "last active (UTC hour)", "sessions", "shares", "sharing bytes", "sync", "sync claim"];
/** The search form: POST only, so what is typed is never in a URL (r2 §4). `q` is echoed back escaped, never stored. */
export function searchForm(q = "", page = 0): string {
  return `<form method="post" action="/admin/accounts/search"><label>Email contains <input name="q" maxlength="254" value="${esc(q)}"></label><input type="hidden" name="page" value="${esc(page)}"> <button>Search</button></form>`;
}

export function accounts(rows: AccountRow[], sync: Map<string, Row>, who: Who, sort: string, pageNo: number, more: boolean): string {
  const link = (k: string, label: string) => (k === sort ? `<b>${esc(label)}</b>` : `<a href="/admin/accounts?sort=${esc(k)}">${esc(label)}</a>`);
  const nav = `${pageNo > 0 ? `<a href="/admin/accounts?sort=${esc(sort)}&amp;page=${pageNo - 1}">previous</a> ` : ""}${more ? `<a href="/admin/accounts?sort=${esc(sort)}&amp;page=${pageNo + 1}">next</a>` : ""}`;
  return `${searchForm()}<p>Sort: ${link("active", "last active")} ${link("created", "created")} ${link("shared", "sharing bytes")} ${link("id", "id")}</p>${table(ACCOUNT_HEAD, accountRows(rows, sync, who), 3)}<p>${nav}</p>`;
}

/** A page of search results (r2 §4): the next and previous pages are the same form again, with another page. */
export function search(q: string, rows: AccountRow[], sync: Map<string, Row>, who: Who, pageNo: number, more: boolean): string {
  const again = (p: number, label: string) => `<form method="post" action="/admin/accounts/search" style="display:inline"><input type="hidden" name="q" value="${esc(q)}"><input type="hidden" name="page" value="${esc(p)}"><button>${esc(label)}</button></form>`;
  const nav = `${pageNo > 0 ? again(pageNo - 1, "previous") + " " : ""}${more ? again(pageNo + 1, "next") : ""}`;
  return `${searchForm(q)}${rows.length ? table(ACCOUNT_HEAD, accountRows(rows, sync, who), 3) : "<p>No account has a verified email containing that.</p>"}<p>${nav}</p>`;
}

/** The access log (r2 §5): views, by whom and when, and how many accounts each showed; or the views that showed one
 * account.  No email and nothing typed into a search. */
export function log(rows: Row[], account: string | null, pageNo: number, more: boolean): string {
  const base = account ? `/admin/log?account=${esc(account)}&amp;` : "/admin/log?";
  const nav = `${pageNo > 0 ? `<a href="${base}page=${pageNo - 1}">previous</a> ` : ""}${more ? `<a href="${base}page=${pageNo + 1}">next</a>` : ""}`;
  const head = account ? ["when", "admin", "view"] : ["when", "admin", "view", "detail", "accounts shown"];
  const body = rows.map((r) => account ? [time(r.at), esc(r.admin_id), esc(r.view)] : [time(r.at), esc(r.admin_id), esc(r.view), esc(r.detail ?? ""), num(r.shown)]);
  return `${account ? `<p>The views that showed account ${esc(account)}.</p>` : ""}${rows.length ? table(head, body, 3) : "<p>Nothing recorded.</p>"}<p>${nav}</p>`;
}

export function account(r: AccountRow, ids: Row[], labels: string[], sync: Row | null, usage: Row | null, purges: Row[], syncReqs: Row[], usageNote: string, block: string, paid: Paid | null): string {
  const ret = usage?.retention as Row | undefined;
  const signIns = ids.length ? table(["provider", "verified email", "added", "last used"], ids.map((i) => [esc(provider(i.issuer)), esc(i.email ?? "–"), time(i.created), time(i.last_used)])) : "<p>No sign-in method recorded.</p>";
  return `${table(["", "value"], [
    ["account", esc(r.account_id)], ["labels", labels.length ? labels.map(esc).join("<br>") : "–"], ["state", stateOf(r)],
    // (two rows: the date is the last end of all that makes it paid, which needn't be the end of what is named)
    ...(paid ? [["paid by now", paid.by ? PAID_BY[paid.by] : "nothing: not a paid account"], ...(paid.by ? [["paid until (UTC)", day(paid.until)]] : [])] : []),
    ["created", time(r.created)], ["last sign-in", time(r.last_login)], ["last active (UTC hour)", hour(r.last_active)], ["live sessions", num(r.sessions)],
    ["shares", num(r.shares)], ["sharing bytes", bytes(r.shared_bytes)], ["sync", sync ? esc(`${sync.state} (gen ${sync.generation})`) : "off"], ["sync claim", sync ? bytes(sync.claim_bytes) : "–"],
  ])}<h2>Sign-in methods</h2>${signIns}<h2>Sync usage</h2>${usage ? table(["", "value"], [
    ["files", bytes(usage.files)], ["documents", bytes(usage.documents)], ["claim", bytes(usage.claim)], ["retention", esc(ret?.state ?? "–")],
    ["read-only since", time(ret?.readonly_since)], ["purge after", time(ret?.purge_after)],
  ]) : `<p>${esc(usageNote)}</p>`}<h2>Purges</h2>${purges.length ? table(["kind", "status", "created", "finished", "collections", "bytes"], purges.map((p) => [esc(p.kind), esc(p.status), time(p.created), time(p.finished), num(p.collections), bytes(p.bytes)]), 2) : "<p>None.</p>"}<h2>Sync deletions</h2>${syncReqs.length ? table(["state", "created", "finished", "docs", "bytes"], syncReqs.map((q) => [esc(q.state), time(q.created), time(q.finished), num(q.docs), bytes(q.bytes)])) : "<p>None.</p>"}${block}`;
}

/** `sites`: the site licences' setting (paid.ts siteSetting): how many domains count, and what is wrong; never which. */
export function health(build: string, version: { id?: string; tag?: string } | null, sites: { sites: Sites; why: string | null; off: boolean } | null): string {
  const n = sites?.sites.domains.length ?? 0, count = n === 1 ? "1 domain" : `${num(n)} domains`;
  return table(["", "value"], [["build", esc(build)], ["Worker version", version ? esc(version.id ?? "–") : "–"], ["version tag", version ? esc(version.tag ?? "–") : "–"],
    ...(sites ? [["site licences", sites.why ? `<b>${sites.off ? "off" : count}${sites.off ? ":" : ";"} ${esc(sites.why)}</b>` : n === 0 ? "none" : count]] : [])]);
}
