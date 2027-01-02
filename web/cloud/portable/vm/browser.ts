// The VM end-to-end's browser half (RUNBOOK steps 7-8), in headless Chromium through the site's own pages:
//   bun vm/browser.ts setup  --site URL --state DIR    (after init and serve)
//   bun vm/browser.ts verify --site URL --state DIR    (after the backup drill's restore)
// setup:  the admin signs in with init's one-time password (STATE/admin.otp) and makes the forced change; creates a
//         second account on the web admin page, which signs in in its own browser context and makes its own change;
//         in the admin's browser a notebook and a data file are made; the Storage panel says that this site doesn't
//         sync, with nothing to turn on, and the server refuses to; the data file is published by link.
// verify: the sessions from setup are refused (their cookies, kept in STATE); both accounts sign in again with their
//         passwords; the published file comes back from the restored server, by SHA-256.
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
const ROWS = `[...document.querySelectorAll(".sbfiles .ftree .frow[data-path]")].map((x) => x.dataset.path)`;
/** Waits until each of `paths` is in the file list, by the row's own path; the whole list then, or null */
const untilListed = (p: Page, paths: string[], ms: number) => p.until<string[]>(`(() => { const l = ${ROWS}; return ${JSON.stringify(paths)}.every((x) => l.includes(x)) ? l : null; })()`, ms, 500);
/** The published data file as anyone with its link gets it: its SHA-256, null if it isn't served */
async function sharedSha(): Promise<{ sha: string | null; detail: string }> {
  const want = secret("data.sha256");
  const c = await fetch(`${site}/api/share/c/${secret("collection")}`);
  if (c.status !== 200) return { sha: null, detail: `the share ${c.status}` };
  const r = await fetch(`${((await c.json()) as { files_origin: string }).files_origin}/c/${secret("collection")}/${want}`);
  if (r.status !== 200) return { sha: null, detail: `the link ${r.status}` };
  const sha = createHash("sha256").update(new Uint8Array(await r.arrayBuffer())).digest("hex");
  return { sha, detail: sha === want ? "the uploaded bytes" : `other bytes: ${sha}` };
}
/** This browser's session cookies, as a request's header */
const sess = async (p: Page) => (await p.cookies()).filter((c) => /^__Host-sb_/.test(c.name)).map((c) => `${c.name}=${c.value}`).join("; ");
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

/** The Storage panel opened: what its Sync section says, and whether anything there would turn sync on */
async function syncSays(p: Page): Promise<{ says: string; offers: boolean }> {
  await p.go(`${site}/`, 1500);
  if (!(await p.ev(`!!document.querySelector(".sbfiles .ftree")`))) await click(p, "button", "Files");
  await p.until(`!!document.querySelector(".sbfiles .ftree")`, 10000);
  // (the Storage panel: from the account menu's "Storage and plan…" where the release has one, else
  // from the foot's storage line, "… of … GB"; each waited for, as both draw after the page's own requests)
  const opened = await p.until<string>(`(() => {
    const acct = document.querySelector(".facctbtn");
    if (acct) {
      acct.click();
      const item = [...document.querySelectorAll("[role=menuitem], [role=menu] button")].find((x) => /^(Storage and plan|Sync)/.test(x.textContent.trim()));
      if (item) { item.click(); return "account menu"; }
    }
    const line = [...document.querySelectorAll(".sbfiles *")].find((x) => x.children.length === 0 && / of [0-9.]+ [KMGT]?B$/.test((x.textContent || "").trim()));
    if (line) { line.click(); return "storage line"; }
    return "";
  })()`, 15000, 500);
  const says = opened ? await p.until<string>(`document.body.innerText.match(/[^\\n]*doesn't sync them[^\\n]*/)?.[0] ?? ""`, 15000, 300) : null;
  if (!says) await p.screenshot(join(state!, `storage-${Date.now()}.png`)).catch(() => {});
  return { says: says ?? `not said (${opened || "no way to the Storage panel"})`, offers: await p.ev<boolean>(`[...document.querySelectorAll("button")].some((b) => /^Turn on sync/.test(b.textContent.trim()))`) };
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
      await A.submit({ email: USER, action: "create", password: adminPw });
      const otp = await A.ev<string | null>(`document.querySelector(".otp")?.textContent?.trim() ?? null`);
      return { ok: !!otp, value: otp ?? undefined };
    });
    const C = await b.context();
    const userPw = randomBytes(18).toString("base64url");
    keep("user.pw", userPw);
    await step("the second account signs in, in its own browser, and makes its forced change", async () => ({ ok: !!userOtp && (await signIn(C, USER, userOtp, userPw)) }));
    // (the admin's browser: a notebook and a data file)
    await step("a new notebook", async () => {
      await A.go(`${site}/`, 1500);
      if (!(await A.ev(`!!document.querySelector(".sbfiles .ftree")`))) await click(A, "button", "Files");
      await click(A, "button", "File");
      await Bun.sleep(300);
      await click(A, "[role=menuitem], button", "New");
      await Bun.sleep(300);
      await click(A, "[role=menuitem], button", "Notebook");
      const l = await untilListed(A, ["/Untitled.ipynb"], 15000);
      return { ok: !!l, detail: l };
    });
    // (3 MB: a file of a few bytes takes another way through the server)
    const content = `drill ${new Date().toISOString()} ${randomBytes(1_500_000).toString("hex")}\n`;
    const upload = join(state, DATA_NAME);
    writeFileSync(upload, content, { mode: 0o600 });
    keep("data.sha256", createHash("sha256").update(content).digest("hex"));
    await step("a data file added", async () => {
      const doc = await A.send("DOM.getDocument", { depth: -1 });
      const { nodeId } = await A.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: ".sbfiles input[type=file]" });
      await A.send("DOM.setFileInputFiles", { nodeId, files: [upload] });
      const l = await untilListed(A, ["/" + DATA_NAME], 15000);
      return { ok: !!l, detail: l };
    });
    await step("the Storage panel says that this site doesn't sync, and offers nothing to turn on", async () => {
      const d = await syncSays(A);
      return { ok: /stay in this browser/.test(d.says) && !d.offers, detail: d };
    });
    await step("the server refuses to turn sync on", async () => {
      const code = await A.ev<number>(`fetch("/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status)`);
      return { ok: code === 403, detail: code };
    });
    // (what the backup drill brings back: the data file, published by link with the admin's session)
    await step("the data file published by link, and served from it", async () => {
      const cookie = await sess(A), bytes = new TextEncoder().encode(content), h = secret("data.sha256");
      const up = await fetch(`${site}/api/share/blob/${h}`, { method: "PUT", headers: { cookie, origin: site! }, body: bytes });
      const r = await fetch(`${site}/api/share/first-upload`, { method: "POST", headers: { cookie, origin: site!, "content-type": "application/json" }, body: JSON.stringify({ title: "Drill", license: "MIT", files: [{ path: DATA_NAME, sha256: h, size: bytes.length }], attempt: randomBytes(16).toString("hex") }) });
      const made = (await r.json().catch(() => null)) as { collection?: string } | null;
      if (!made?.collection) return { ok: false, detail: { up: up.status, publish: r.status } };
      keep("collection", made.collection);
      const got = await sharedSha();
      return { ok: got.sha === h, detail: got.detail };
    });
    // (the sessions to refuse after the restore: kept, 0600, never printed)
    keep("old-cookies.json", JSON.stringify({ admin: await sess(A), user: await sess(C) }));
    console.log(JSON.stringify({ phase, logs: { A: A.log.slice(-20), C: C.log.slice(-10) } }));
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
    await step("the published data file comes back from the restored server, by its link (SHA-256)", async () => {
      const r = await sharedSha();
      return { ok: r.sha === secret("data.sha256"), detail: r.detail };
    });
    console.log(JSON.stringify({ phase, logs: { A: A.log.slice(-20), C: C.log.slice(-10) } }));
  }
} finally {
  await b.close();
}
console.log(JSON.stringify({ phase, failed, chromium: b.version }));
process.exit(failed ? 1 : 0);
