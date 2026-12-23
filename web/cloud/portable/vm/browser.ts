// The VM end-to-end's browser half (RUNBOOK steps 7-8 and sync), in headless Chromium through the site's own pages:
//   bun vm/browser.ts setup  --site URL --state DIR    (after init and serve)
//   bun vm/browser.ts verify --site URL --state DIR    (after the backup drill's restore)
// setup:  the admin signs in with init's one-time password (STATE/admin.otp) and makes the forced change; creates a
//         second account on the web admin page, which signs in in its own browser context and makes its own change;
//         on the admin's first device (context A) a notebook and a data file are made and sync is turned on; on a second
//         device (context B, the same account) sync is turned on, and both appear there.
// verify: the sessions from setup are refused (their cookies, kept in STATE); both accounts sign in again with their
//         passwords; a new device turns sync on, the notebook is listed and the data file comes back from the server.
// What is checked of the contents: the data file's bytes, by SHA-256, read back through the server with the device's
// own session (on device B, and on the device after the restore).  A notebook's contents aren't checked: this release
// syncs a notebook's listing, and its contents "in a later step" (the app's own words), so a second device lists it
// and nothing more.
// TODO: compare a notebook's known content on the second device and after the restore once notebook-content sync ships.
// STATE is a 0700 directory: one-time passwords, passwords (made here, random) and the old cookies live there, 0600,
// never in argv or the output.  Each step prints one JSON line {step, ok, ms, detail}; exit 1 if any failed.
import { createHash, randomBytes } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Browser, type Page } from "./cdp.ts";

const [phase, ...rest] = process.argv.slice(2);
const opt = (k: string) => {
  const i = rest.indexOf(`--${k}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const site = opt("site"), state = opt("state");
if ((phase !== "setup" && phase !== "verify") || !site || !state) {
  console.error("usage: browser.ts setup|verify --site URL --state DIR");
  process.exit(2);
}
if ((lstatSync(state).mode & 0o077) !== 0) throw new Error(`${state} must be 0700`);
const secret = (name: string) => readFileSync(join(state, name), "utf8").trim();
const keep = (name: string, value: string) => writeFileSync(join(state, name), value + "\n", { mode: 0o600 });
const ADMIN = process.env.SB_ADMIN ?? "admin@example.org", USER = process.env.SB_USER ?? "user@example.org";
const DATA_NAME = "drill-data.txt";

let failed = 0;
async function step<T>(name: string, f: () => Promise<{ ok: boolean; detail?: unknown; value?: T }>): Promise<T | undefined> {
  const t0 = performance.now();
  let r: { ok: boolean; detail?: unknown; value?: T };
  try {
    r = await f();
  } catch (e) {
    r = { ok: false, detail: String((e as Error).message).slice(0, 300) };
  }
  if (!r.ok) failed++;
  console.log(JSON.stringify({ phase, step: name, ok: r.ok, ms: Math.round(performance.now() - t0), detail: r.detail ?? null }));
  return r.value;
}

const click = (p: Page, sel: string, text?: string) =>
  p.ev<string>(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})]; const e = ${text ? `els.find((x) => (x.textContent || "").trim().startsWith(${JSON.stringify(text)}))` : "els[0]"}; if (!e) return "none"; e.click(); return "clicked"; })()`);
const listed = (p: Page) => p.ev<string[]>(`[...document.querySelectorAll(".sbfiles .ftree .frow .n")].map((x) => (x.getAttribute("title") || "").split("\\n")[0].split(": ")[0])`);
/** The data file's bytes as the server gives them to this device's session (GET the blob, then its signed link on the
 * files origin), their SHA-256; null if either answer isn't the expected one */
async function blobSha(p: Page): Promise<{ sha: string | null; detail: string }> {
  const want = secret("data.sha256");
  const cookie = (await p.cookies()).filter((c) => /^__Host-sb_/.test(c.name)).map((c) => `${c.name}=${c.value}`).join("; ");
  const g = await fetch(`${site}/api/sync/v1/blob/${want}`, { redirect: "manual", headers: { cookie, origin: site! } });
  const loc = g.headers.get("location") ?? "";
  if (g.status !== 303 || !loc) return { sha: null, detail: `blob GET ${g.status}` };
  const r = await fetch(loc);
  if (r.status !== 200) return { sha: null, detail: `files origin ${r.status}` };
  const sha = createHash("sha256").update(new Uint8Array(await r.arrayBuffer())).digest("hex");
  return { sha, detail: sha === want ? "the uploaded bytes" : `other bytes: ${sha}` };
}
/** The data file is this device's own: its row no longer says that it's on another device, or that its download failed */
const arrived = async (p: Page) => {
  const row = `[...document.querySelectorAll(".sbfiles .ftree .frow .n")].map((x) => (x.getAttribute("title") || "").split("\\n")[0]).find((t) => t.startsWith(${JSON.stringify("/" + DATA_NAME)}))`;
  const ok = await p.until<boolean>(`${row} === ${JSON.stringify("/" + DATA_NAME)}`, 60000, 500);
  return { ok: !!ok, detail: await p.ev<string>(row) };
};
const me = (p: Page) => p.ev<{ status: number; body: any }>(`fetch("/api/share/me").then(async (r) => ({ status: r.status, body: r.ok ? await r.json() : null }))`);

/** Sign in through the form; a one-time password leads to the forced change, which sets `newPassword` */
async function signIn(p: Page, email: string, password: string, newPassword?: string): Promise<boolean> {
  await p.go(`${site}/auth/login`);
  await p.submit({ email, password });
  if (newPassword) {
    if ((await p.ev("location.pathname")) !== "/auth/change-password") return false;
    await p.submit({ password: newPassword, confirm: newPassword });
  }
  return (await me(p)).status === 200;
}

/** The Files panel open, the Storage panel's "Turn on sync…", its confirm accepted, until it says Synced */
async function turnOnSync(p: Page): Promise<string | null> {
  await p.go(`${site}/`, 1500);
  if (!(await p.ev(`!!document.querySelector(".sbfiles .ftree")`))) await click(p, "button", "Files");
  await p.until(`!!document.querySelector(".sbfiles .ftree")`, 10000);
  // (the Storage panel: from the account menu's "Turn on sync…" / "Storage and plan…" where the release has one, else
  // from the foot's storage line, "… of … GB"; each waited for, as both draw after the page's own requests)
  const opened = await p.until<string>(`(() => {
    const acct = document.querySelector(".facctbtn");
    if (acct) {
      acct.click();
      const item = [...document.querySelectorAll("[role=menuitem], [role=menu] button")].find((x) => /^(Turn on sync|Storage and plan|Sync)/.test(x.textContent.trim()));
      if (item) { item.click(); return "account menu"; }
    }
    const line = [...document.querySelectorAll(".sbfiles *")].find((x) => x.children.length === 0 && / of [0-9.]+ [KMGT]?B$/.test((x.textContent || "").trim()));
    if (line) { line.click(); return "storage line"; }
    return "";
  })()`, 15000, 500);
  if (!opened) return fail(p, "no way to the Storage panel");
  if (!(await p.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim().startsWith("Turn on sync"))`, 10000))) return fail(p, "no Turn on sync button");
  await click(p, "button", "Turn on sync");
  return (await p.until<string>(`(() => { const t = document.body.innerText; return /Sync is on: Synced/.test(t) ? t.match(/Sync is on: [^\\n]*/)[0] : ""; })()`, 60000, 300)) ?? fail(p, "never Synced");
}
/** A failed turn-on: the Storage panel's Sync section as it stands, and a screenshot beside the state */
async function fail(p: Page, why: string): Promise<null> {
  const t = await p.ev<string>(`(() => { const t = document.body.innerText; const i = t.indexOf("Sync"); return t.slice(Math.max(0, i - 50), i + 700); })()`).catch(() => "");
  console.log(JSON.stringify({ phase, turnOnFailed: why, panel: t, dialogs: p.dialogs, log: p.log.slice(-10) }));
  await p.screenshot(join(state!, `turn-on-${Date.now()}.png`)).catch(() => {});
  return null;
}

// (SB_CHROME_FLAGS: a JSON array of extra flags, e.g. a host map)
const b = await Browser.launch(process.env.CHROME ?? "chromium", JSON.parse(process.env.SB_CHROME_FLAGS ?? "[]") as string[]);
try {
  if (phase === "setup") {
    const A = await b.context();
    const adminPw = randomBytes(18).toString("base64url");
    keep("admin.pw", adminPw);
    await step("admin signs in with the one-time password, then the forced change", async () => ({ ok: await signIn(A, ADMIN, secret("admin.otp"), adminPw) }));
    const userOtp = await step("the admin creates a second account on the web admin page", async () => {
      await A.go(`${site}/site-admin/accounts`);
      await A.submit({ email: USER, action: "create" });
      const otp = await A.ev<string | null>(`document.querySelector(".otp")?.textContent?.trim() ?? null`);
      return { ok: !!otp, value: otp ?? undefined };
    });
    const C = await b.context();
    const userPw = randomBytes(18).toString("base64url");
    keep("user.pw", userPw);
    await step("the second account signs in, in its own browser, and makes its forced change", async () => ({ ok: !!userOtp && (await signIn(C, USER, userOtp, userPw)) }));
    // (device A: a notebook and a data file, then sync on)
    await step("device A: a new notebook", async () => {
      await A.go(`${site}/`, 1500);
      if (!(await A.ev(`!!document.querySelector(".sbfiles .ftree")`))) await click(A, "button", "Files");
      await click(A, "button", "File");
      await Bun.sleep(300);
      await click(A, "[role=menuitem], button", "New");
      await Bun.sleep(300);
      await click(A, "[role=menuitem], button", "Notebook");
      const l = await A.until<string[]>(`(() => { const l = [...document.querySelectorAll(".sbfiles .ftree .frow .n")].map((x) => (x.getAttribute("title") || "").split("\\n")[0].split(": ")[0]); return l.includes("/Untitled.ipynb") ? l : null; })()`, 15000);
      return { ok: !!l, detail: l };
    });
    // (3 MB: a file of a few bytes took another way through the server, and hid that larger ones never arrived)
    const content = `drill ${new Date().toISOString()} ${randomBytes(1_500_000).toString("hex")}\n`;
    const upload = join(state, DATA_NAME);
    writeFileSync(upload, content, { mode: 0o600 });
    keep("data.sha256", createHash("sha256").update(content).digest("hex"));
    await step("device A: a data file uploaded", async () => {
      const doc = await A.send("DOM.getDocument", { depth: -1 });
      const { nodeId } = await A.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: ".sbfiles input[type=file]" });
      await A.send("DOM.setFileInputFiles", { nodeId, files: [upload] });
      const l = await A.until<string[]>(`(() => { const l = [...document.querySelectorAll(".sbfiles .ftree .frow .n")].map((x) => (x.getAttribute("title") || "").split("\\n")[0].split(": ")[0]); return l.includes(${JSON.stringify("/" + DATA_NAME)}) ? l : null; })()`, 15000);
      return { ok: !!l, detail: l };
    });
    await step("device A: sync turned on", async () => {
      const s = await turnOnSync(A);
      const refused = await A.ev<string>(`(() => { const t = document.body.innerText; const i = t.indexOf("refused"); return i < 0 ? "" : t.slice(Math.max(0, i - 200), i + 600); })()`);
      return { ok: !!s && !/couldn't sync/.test(s), detail: { status: s, dialogs: A.dialogs, log: A.log.slice(-15) } };
    });
    // (device B: the same account, its own browser context: nothing local; sync on; both come from the server)
    const B = await b.context();
    await step("device B: the admin signs in with the new password", async () => ({ ok: await signIn(B, ADMIN, adminPw) }));
    await step("device B: sync turned on, and the notebook and the data file are listed", async () => {
      const t0 = performance.now();
      const s = await turnOnSync(B);
      const l = await B.until<string[]>(`(() => { const l = [...document.querySelectorAll(".sbfiles .ftree .frow .n")].map((x) => (x.getAttribute("title") || "").split("\\n")[0].split(": ")[0]); return l.some((x) => x.startsWith("/Untitled.ipynb")) && l.includes(${JSON.stringify("/" + DATA_NAME)}) ? l : null; })()`, 60000, 500);
      return { ok: !!s && !!l, detail: { status: s, listed: l ?? (await listed(B)), msToBoth: Math.round(performance.now() - t0) } };
    });
    await step("device B: the data file's bytes, read through the server with B's session, are the uploaded ones (SHA-256)", async () => {
      const r = await blobSha(B);
      return { ok: r.sha === secret("data.sha256"), detail: r.detail };
    });
    await step("device B: the data file arrives in its workspace", () => arrived(B));
    await step("the server counts the synced data", async () => {
      const m = await me(B);
      return { ok: m.status === 200 && (m.body?.usage_breakdown?.sync_files ?? 0) >= 1, detail: m.body?.usage_breakdown };
    });
    // (the sessions to refuse after the restore: kept, 0600, never printed)
    const sess = async (p: Page) => (await p.cookies()).filter((c) => /^__Host-sb_/.test(c.name)).map((c) => `${c.name}=${c.value}`).join("; ");
    keep("old-cookies.json", JSON.stringify({ adminA: await sess(A), adminB: await sess(B), user: await sess(C) }));
    console.log(JSON.stringify({ phase, logs: { A: A.log.slice(-20), B: B.log.slice(-20), C: C.log.slice(-10) } }));
  } else {
    // ---- verify, after the restore
    const old = JSON.parse(secret("old-cookies.json")) as Record<string, string>;
    for (const [who, cookie] of Object.entries(old)) {
      await step(`the old session (${who}) is refused`, async () => {
        const r = await fetch(`${site}/api/share/me`, { headers: { cookie, origin: site! } });
        return { ok: r.status === 401, detail: r.status };
      });
    }
    const A = await b.context();
    await step("the admin signs in again with the password", async () => ({ ok: await signIn(A, ADMIN, secret("admin.pw")) }));
    const C = await b.context();
    await step("the second account signs in again with its password", async () => ({ ok: await signIn(C, USER, secret("user.pw")) }));
    await step("a new device: sync on, and the notebook and the data file are listed", async () => {
      const s = await turnOnSync(A);
      const l = await A.until<string[]>(`(() => { const l = [...document.querySelectorAll(".sbfiles .ftree .frow .n")].map((x) => (x.getAttribute("title") || "").split("\\n")[0].split(": ")[0]); return l.some((x) => x.startsWith("/Untitled.ipynb")) && l.includes(${JSON.stringify("/" + DATA_NAME)}) ? l : null; })()`, 60000, 500);
      return { ok: !!s && !!l, detail: { status: s, listed: l ?? (await listed(A)) } };
    });
    await step("the new device: the data file's bytes, read through the restored server with its session, are the uploaded ones (SHA-256)", async () => {
      const r = await blobSha(A);
      return { ok: r.sha === secret("data.sha256"), detail: r.detail };
    });
    await step("the new device: the data file arrives in its workspace", () => arrived(A));
    console.log(JSON.stringify({ phase, logs: { A: A.log.slice(-20), C: C.log.slice(-10) } }));
  }
} finally {
  await b.close();
}
console.log(JSON.stringify({ phase, failed, chromium: b.version }));
process.exit(failed ? 1 : 0);
