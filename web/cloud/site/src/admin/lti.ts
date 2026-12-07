// The admin page's LTI tool section (/admin/lti): Sagebrush's own admin for the LTI tool (web/cloud/lti), replacing the
// cocalc.ai-signed /lti/admin/* calls.  Reached only through the admin page's gate (server.ts: a session made within the
// last 12 hours by the deployment's real sign-in, of an account on ADMIN_ACCOUNTS; a refusal recorded), then:
// - every view and every operation writes its audit row (admin_views, view "lti") before anything is asked of the tool;
// - every operation that changes something is a POST from this page itself (Sec-Fetch-Site, else Origin), by a session
//   re-authenticated within the last 5 minutes (sessions.reauth_ms, /auth/login?reauth=1), carrying a single-use form
//   token the page issued to this account and session for this form (admin_form_tokens, migration 0021), taken in one
//   statement before the tool is called;
// - the tool is called over the LTI_ADMIN service binding (the LTI Worker's LtiAdmin entrypoint), never over the
//   internet; the request id it keeps a day is derived from the form token, so a form can act at most once.
// Without LTI_ADMIN bound, the section says so and does nothing (inert).  The tool validates every field itself and
// writes its own audit rows, with the admin's account id as the actor.  Plain HTML, no script, every value escaped.
import { sha256Hex, type D1 } from "../../../share/server.ts";
import { SQL } from "./queries.ts";
import { esc } from "./render.ts";

export const LTI_PATH = "/admin/lti";
/** a write needs a re-authentication this recent (ms; as grants.ts's ADMIN_REAUTH_MS) */
export const LTI_REAUTH_MS = 300_000;
/** a form token lasts this long (seconds), and an account holds at most this many */
export const FORM_TOKEN_S = 600;
const FORM_TOKENS_MAX = 200;
/** a form's body, at most this many bytes; a bundle upload's, the tool's BUNDLE_MAX plus room for the form */
const FORM_BODY_MAX = 16 * 1024;
export const BUNDLE_MAX = 25 * 1024 * 1024;
const UPLOAD_BODY_MAX = BUNDLE_MAX + 64 * 1024;

/** The tool's answer to one operation. */
export interface LtiAnswer { status: number; body: unknown }
type Call = (b: Record<string, unknown>) => Promise<LtiAnswer>;
/** The LTI Worker's LtiAdmin entrypoint, as the service binding presents it (web/cloud/lti/worker.ts). */
export interface LtiAdminService {
  codes: Call; registrations: Call; approve: Call; staffApprove: Call; policy: Call; manual: Call; revoke: Call; erase: Call;
  mappingHold: Call; lostHandle: Call; mappingRelease: Call; assignment: Call; contentGate: Call;
  bundle(meta: Record<string, unknown>, bytes: ReadableStream<Uint8Array> | null): Promise<LtiAnswer>;
}

/** What the gate (server.ts) hands this section: the admitted admin, the clock, the database and the responders. */
export interface LtiGate {
  db: D1;
  who: { id: string; session: string; reauthMs: number | null };
  now: () => number;
  sameOrigin: boolean;
  respond: (status: number, body: string | null, extra?: Record<string, string>) => Response;
  refuse: (status: number, why: string, extra?: Record<string, string>) => Response;
  page: (title: string, body: string) => string;
}

// ---- the operations: each form's fields, and the tool's body made from them (the actor is always the admin)

type Fields = Record<string, string>;
const list = (v: string | undefined) => (v ?? "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
const lines = (v: string | undefined) => (v ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const int = (v: string | undefined) => (v !== undefined && /^-?[0-9]{1,15}$/.test(v.trim()) ? Number(v.trim()) : v);
const json = (v: string | undefined): unknown => {
  try {
    return JSON.parse(v ?? "");
  } catch {
    return v;
  }
};
const opt = (k: string, v: unknown) => (v === undefined || v === "" ? {} : { [k]: v });

interface Op { method: Exclude<keyof LtiAdminService, "bundle">; label: string; fields: string[]; body: (f: Fields, actor: string) => Record<string, unknown> }
export const OPS: Record<string, Op> = {
  codes: { method: "codes", label: "Issue a registration code", fields: ["owner_ref", "owner_kind", "preset", "bootstrap_hosts", "expected_issuer"],
    body: (f, a) => ({ owner_ref: f.owner_ref, owner_kind: f.owner_kind, preset: f.preset, bootstrap_hosts: list(f.bootstrap_hosts), ...opt("expected_issuer", f.expected_issuer), actor_ref: a }) },
  approve: { method: "approve", label: "Approve", fields: ["owner_ref", "rid", "policy_version", "policy_digest"],
    body: (f, a) => ({ owner_ref: f.owner_ref, rid: f.rid, policy_version: int(f.policy_version), policy_digest: f.policy_digest, actor_ref: a }) },
  "staff-approve": { method: "staffApprove", label: "Staff approval of this policy", fields: ["rid", "policy_digest"],
    body: (f, a) => ({ rid: f.rid, policy_digest: f.policy_digest, staff_ref: a }) },
  policy: { method: "policy", label: "Edit a registration's policy", fields: ["owner_ref", "rid", "policy"],
    body: (f, a) => ({ owner_ref: f.owner_ref, rid: f.rid, policy: json(f.policy), staff_ref: a }) },
  manual: { method: "manual", label: "A manual registration", fields: ["owner_ref", "owner_kind", "client_id", "deployments", "policy"],
    body: (f, a) => ({ owner_ref: f.owner_ref, owner_kind: f.owner_kind, client_id: f.client_id, deployments: lines(f.deployments), policy: json(f.policy), staff_ref: a }) },
  revoke: { method: "revoke", label: "Revoke", fields: ["owner_ref", "rid", "confirm"],
    body: (f, a) => ({ owner_ref: f.owner_ref, rid: f.rid, actor_ref: a }) },
  erase: { method: "erase", label: "Erase a person", fields: ["owner_ref", "rid", "sub"],
    body: (f, a) => ({ owner_ref: f.owner_ref, rid: f.rid, sub: f.sub, actor_ref: a }) },
  "mapping-hold": { method: "mappingHold", label: "Hold a registration's mapping (restore, step 1)", fields: ["rid"],
    body: (f, a) => ({ rid: f.rid, staff_ref: a }) },
  "lost-handle": { method: "lostHandle", label: "Decide a lost handle", fields: ["rid", "seq", "handle", "kind", "decision", "sub", "deployment", "context"],
    body: (f, a) => ({ rid: f.rid, seq: int(f.seq), handle: f.handle, kind: f.kind, decision: f.decision, ...opt("sub", f.sub), ...opt("deployment", f.deployment), ...opt("context", f.context), staff_ref: a }) },
  "mapping-release": { method: "mappingRelease", label: "Release a registration's mapping holds", fields: ["rid", "epoch_id", "reported_seq"],
    body: (f, a) => ({ rid: f.rid, epoch_id: f.epoch_id, reported_seq: int(f.reported_seq), staff_ref: a }) },
  assignment: { method: "assignment", label: "Create or revise an assignment", fields: ["owner_ref", "aid", "expected_rev", "title", "runtime_policy", "max_points", "visibility", "bundle_sha", "public_ok"],
    // (the public catalog needs a staff confirmation: the box, on every revision of a public assignment)
    body: (f, a) => ({ owner_ref: f.owner_ref, ...opt("aid", f.aid), ...opt("expected_rev", f.expected_rev === undefined || f.expected_rev === "" ? undefined : int(f.expected_rev)), title: f.title, runtime_policy: f.runtime_policy, max_points: int(f.max_points), visibility: f.visibility, bundle_sha: f.bundle_sha, actor_ref: a, ...(f.public_ok === "yes" ? { staff_ref: a } : {}) }) },
  "content-gate": { method: "contentGate", label: "The content gate", fields: ["op", "k", "intent_id"],
    body: (f, a) => ({ op: f.op, ...opt("k", f.k === undefined || f.k === "" ? undefined : int(f.k)), ...opt("intent_id", f.intent_id), staff_ref: a }) },
};
/** The bundle upload's own form (multipart): owner_ref and the file. */
export const BUNDLE_FORM = "bundle";

// ---- form tokens

const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
/** The tool's request id for a form's one use: derived from its token, so a resent form is the same request. */
const requestIdOf = async (token: string) => (await sha256Hex("lti-admin-request\n" + token)).slice(0, 32);

/** A fresh token for `form`, bound to this admin and session (the old ones swept first). */
async function issue(g: LtiGate, form: string): Promise<string> {
  const t = g.now(), token = randomToken();
  await g.db.prepare(SQL.FT_SWEEP).bind(t).run();
  await g.db.prepare(SQL.FT_ISSUE).bind(await sha256Hex(token), g.who.id, g.who.session, form, t + FORM_TOKEN_S).run();
  await g.db.prepare(SQL.FT_CAP).bind(g.who.id, FORM_TOKENS_MAX).run();
  return token;
}
/** Takes `token` for `form`, once: whether it was this admin's and session's, for this form, unexpired. */
async function take(g: LtiGate, form: string, token: string | undefined): Promise<boolean> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return false;
  const r = await g.db.prepare(SQL.FT_TAKE).bind(await sha256Hex(token), g.who.id, g.who.session, form, g.now()).all<{ form_id: string }>();
  return r.results.length === 1;
}

// ---- HTML

const input = (name: string, value = "") =>
  name === "policy" || name === "deployments"
    ? `<label>${esc(name)} <textarea name="${esc(name)}" rows="4" cols="60">${esc(value)}</textarea></label>`
    : name === "public_ok"
      ? `<label><input type="checkbox" name="public_ok" value="yes"> staff confirmation: public catalog</label>`
      : name === "confirm"
        ? `<label><input type="checkbox" name="confirm" value="yes" required> I mean it</label>`
        : `<label>${esc(name)} <input name="${esc(name)}" value="${esc(value)}"></label>`;
async function form(g: LtiGate, op: string, preset: Fields = {}): Promise<string> {
  const o = OPS[op];
  const token = await issue(g, op);
  return `<form method="post" action="${LTI_PATH}/${esc(op)}"><fieldset><legend>${esc(o.label)}</legend>${o.fields.map((f) => (f in preset ? `<input type="hidden" name="${esc(f)}" value="${esc(preset[f])}">` : input(f))).join(" ")}<input type="hidden" name="form_token" value="${token}"> <button>${esc(o.label)}</button></fieldset></form>`;
}
async function bundleForm(g: LtiGate): Promise<string> {
  const token = await issue(g, BUNDLE_FORM);
  return `<form method="post" action="${LTI_PATH}/${BUNDLE_FORM}" enctype="multipart/form-data"><fieldset><legend>Upload an assignment bundle (at most 25 MiB)</legend>${input("owner_ref")} <input type="file" name="file" required><input type="hidden" name="form_token" value="${token}"> <button>Upload</button></fieldset></form>`;
}
const result = (op: string, a: LtiAnswer) => `<p>${esc(op)}: the tool answered ${esc(a.status)}.</p><pre>${esc(JSON.stringify(a.body, null, 2))}</pre><p><a href="${LTI_PATH}">Back to the LTI tool</a></p>`;

// ---- the section

/** The /admin/lti response, for an admitted admin (server.ts's gate has run). */
export async function handleLti(req: Request, url: URL, env: { LTI_ADMIN?: LtiAdminService }, g: LtiGate): Promise<Response> {
  const rest = url.pathname.slice(LTI_PATH.length);
  const audit = async (detail: string) => {
    try {
      await g.db.prepare(SQL.AUDIT).bind(g.now(), g.who.id, "lti", null, detail, null, null).first();
      return true;
    } catch {
      return false;
    }
  };
  const ok = (title: string, body: string) => g.respond(200, req.method === "HEAD" ? null : g.page(title, body));
  if (req.method === "GET" || req.method === "HEAD") {
    if (rest !== "" && rest !== "/" && rest !== "/registrations") return g.refuse(404, "not found");
    const owner = rest === "/registrations" ? (url.searchParams.get("owner") ?? "") : null;
    if (owner !== null && !/^[A-Za-z0-9_.:-]{1,64}$/.test(owner)) return g.refuse(400, "bad request");
    if (!(await audit(owner === null ? "op=index" : "op=registrations"))) return g.refuse(503, "the view couldn't be recorded, so nothing is shown");
    if (!env.LTI_ADMIN) return ok("LTI tool", "<p>The LTI tool isn't bound on this deployment (LTI_ADMIN): nothing here can act.</p>");
    try {
      if (owner === null) {
        const parts = [`<form method="get" action="${LTI_PATH}/registrations"><label>owner_ref <input name="owner"></label> <button>Registrations</button></form>`];
        for (const op of ["codes", "manual", "erase", "assignment", "content-gate", "mapping-hold", "lost-handle", "mapping-release"]) parts.push(await form(g, op));
        parts.push(await bundleForm(g));
        return ok("LTI tool", `<p>Writes need a sign-in within the last 5 minutes: <a href="/auth/login?reauth=1&amp;return=${encodeURIComponent(LTI_PATH)}">sign in again</a>.</p>${parts.join("")}`);
      }
      // (a read: its own request id, never a form's)
      const a = await env.LTI_ADMIN.registrations({ request_id: randomToken().slice(0, 32), owner_ref: owner });
      const regs = a.status === 200 ? ((a.body as { registrations?: Record<string, unknown>[] }).registrations ?? []) : null;
      if (!regs) return ok("LTI registrations", result("registrations", a));
      const rows: string[] = [];
      for (const r of regs) {
        const pre = { owner_ref: owner, rid: String(r.rid), policy_version: String(r.policy_version ?? ""), policy_digest: String(r.policy_digest ?? "") };
        const forms = r.state === "pending" ? (await form(g, "approve", pre)) + (await form(g, "staff-approve", { rid: pre.rid, policy_digest: pre.policy_digest })) : "";
        rows.push(`<tr><td class="l">${esc(r.rid)}</td><td class="l">${esc(r.state)}</td><td class="l">${esc(r.iss)}</td><td class="l">${esc(r.client_id)}</td><td class="l">${esc(r.preset)}</td><td>${esc(r.policy_version)}</td><td class="l">${esc(r.policy_digest)}</td><td class="l">${esc(r.staff_approved)}</td><td class="l">${forms}${r.state === "revoked" ? "" : (await form(g, "policy", { owner_ref: owner, rid: pre.rid })) + (await form(g, "revoke", { owner_ref: owner, rid: pre.rid }))}</td></tr>`);
      }
      const head = ["rid", "state", "issuer", "client id", "preset", "policy version", "policy digest", "staff approved", ""].map((h) => `<th class="l">${esc(h)}</th>`).join("");
      return ok("LTI registrations", `<p>Owner ${esc(owner)}: ${esc(regs.length)} registration(s).</p>${regs.length ? `<table><tr>${head}</tr>${rows.join("")}</table>` : ""}`);
    } catch {
      return g.refuse(503, "the LTI tool didn't answer");
    }
  }
  if (req.method !== "POST") return g.refuse(405, "method", { allow: "GET, HEAD, POST" });
  const op = rest.startsWith("/") ? rest.slice(1) : "";
  const bundle = op === BUNDLE_FORM;
  if (!bundle && !Object.hasOwn(OPS, op)) return g.refuse(404, "not found");
  // (a write: from this page itself, by a session re-authenticated within LTI_REAUTH_MS, before its body is read)
  if (!g.sameOrigin) return g.refuse(403, "only from this page");
  if (g.who.reauthMs === null || !(g.now() * 1000 - g.who.reauthMs <= LTI_REAUTH_MS)) return g.refuse(403, "sign in again first (within 5 minutes)", { "x-reauth": `/auth/login?reauth=1&return=${encodeURIComponent(LTI_PATH)}` });
  const ctype = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const len = req.headers.get("content-length");
  if (bundle ? ctype !== "multipart/form-data" : ctype !== "application/x-www-form-urlencoded") return g.refuse(415, "unsupported form");
  if (len === null || !/^[0-9]{1,9}$/.test(len) || Number(len) > (bundle ? UPLOAD_BODY_MAX : FORM_BODY_MAX)) return g.refuse(413, "too large");
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return g.refuse(400, "bad form");
  }
  const fields: Fields = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") fields[k] = v;
  const token = fields.form_token;
  // (the token, taken once: a cross-site, replayed, expired or another session's or form's token acts nowhere)
  let taken: boolean;
  try {
    taken = await take(g, op, token);
  } catch {
    return g.refuse(503, "the form couldn't be checked; try again");
  }
  if (!taken) return g.refuse(403, "this form is no longer valid: open the page again");
  const request_id = await requestIdOf(token!);
  const rid = /^[0-9a-f]{32}$/.test(fields.rid ?? "") ? `&rid=${fields.rid}` : "";
  if (!(await audit(`op=${op}&request=${request_id}${rid}`))) return g.refuse(503, "the operation couldn't be recorded, so nothing was done");
  if (!env.LTI_ADMIN) return g.refuse(404, "the LTI tool isn't bound on this deployment");
  let a: LtiAnswer;
  try {
    if (bundle) {
      const file = fd.get("file");
      if (!file || typeof file === "string") return g.refuse(400, "no file");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength < 1 || bytes.byteLength > BUNDLE_MAX) return g.refuse(413, "a bundle is 1 byte to 25 MiB");
      const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
      a = await env.LTI_ADMIN.bundle({ actor_ref: g.who.id, owner_ref: fields.owner_ref ?? "", request_id, sha256, size: bytes.byteLength }, new Blob([bytes]).stream());
    } else {
      if (op === "revoke" && fields.confirm !== "yes") return g.refuse(400, "confirm the revocation");
      const o = OPS[op];
      const body = { request_id, ...o.body(fields, g.who.id) };
      // (erase: a fresh erasure id and its time, the tool's own fields: §4.1)
      if (op === "erase") Object.assign(body, { erase_id: request_id, issued_at: Date.now() });
      a = await env.LTI_ADMIN[o.method](body);
    }
  } catch {
    return g.refuse(503, "the LTI tool didn't answer; open the page again and retry");
  }
  return g.respond(a.status >= 200 && a.status < 300 ? 200 : a.status >= 500 ? 502 : a.status, g.page("LTI tool", result(op, a)));
}
