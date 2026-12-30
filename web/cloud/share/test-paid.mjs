// ci: web-sync.1 order=20
// What "paid" means (web/cloud/share/paid.ts), with a real D1 (Miniflare): each thing that makes an account paid, by
// itself and together; what doesn't; the moment each ends; and that the condition a write carries (PAID) says the same as
// the answer a page gets (paidNow), for every row here.
//
//   node web/cloud/share/test-paid.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { migrations } from "./migrations.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = createRequire(join(here, "../../site/package.json"))("miniflare");
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };

const tmp = mkdtempSync(join(tmpdir(), "paid-"));
writeFileSync(join(tmp, "paid.mjs"), execFileSync("bun", ["build", join(here, "paid.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const P = await import(pathToFileURL(join(tmp, "paid.mjs")).href);
const load = async (name, file) => { writeFileSync(join(tmp, name), execFileSync("bun", ["build", join(here, file), "--format", "esm", "--target", "node"], { encoding: "utf8" })); return import(pathToFileURL(join(tmp, name)).href); };
const { userOf } = await load("workos.mjs", "../../share/identity/workos.ts");
rmSync(tmp, { recursive: true, force: true });

const T = 1_800_000_000, DAY = 86400, GB = 1e9, FREE = 256 * 1024 * 1024, FRESH = 31 * DAY;

// ---- the setting
{
  const d = (raw) => { const r = P.siteDomains(raw); return r.domains.join() + (r.why === null ? "" : ` (${r.why})`); };
  for (const raw of [undefined, "", " , ,"]) ok(d(raw) === "", "1a nothing there: no site licences, and nothing wrong", raw);
  ok(d(" uni.example ,, Dept.Uni.Example,uni.example") === "uni.example,dept.uni.example", "1b trimmed, in small letters, each once", d(" uni.example ,, Dept.Uni.Example,uni.example"));
  for (const bad of ["uni", "@uni.example", "a@uni.example", "*.uni.example", ".uni.example", "uni.example.", "uni..example", "-uni.example", "uni_x.example", "uni.example;b.example", "https://uni.example", "10.0.0.1", "ünï.example", "a".repeat(64) + ".example", "%", "uni.example b.example"])
    ok(d(bad) === " (entry 1 isn't a domain)" && d(`good.example,${bad},fine.example`) === "good.example,fine.example (entry 2 isn't a domain)", "1c an entry that is no domain counts for nobody; the others count, and its place is said, never its text", bad);
  ok(d("a.example,, x ,b.example,y,@z") === "a.example,b.example (entries 2, 4 and 5 aren't domains)" && d("x,a.example,y") === "a.example (entries 1 and 3 aren't domains)", "1c several of them; an empty place isn't counted", d("a.example,, x ,b.example,y,@z"));
  for (const raw of [5, {}, ["a.example"], true]) ok(d(raw) === " (the list can't be read)", "1c a setting that is no text: nobody", raw);
  // (what every caller passes)
  const said = [], log = console.log;
  const of = (raw, bytes = "50000000000") => { console.log = (x) => said.push(x); try { return P.sitesOf({ SITE_LICENCE_DOMAINS: raw, PLAN_BYTES: bytes }); } finally { console.log = log; } };
  for (const raw of [undefined, "", ","]) ok(of(raw) === P.NO_SITES && of(raw, null) === P.NO_SITES && said.length === 0, "1d not set, or set to nobody: no site licences, and nothing said", raw);
  const two = of("Example.edu, example.org");
  ok(two.domains.join() === "example.edu,example.org" && two.storage_bytes === 50 * GB && said.length === 0, "1d the domains, with the room of a paid plan", two);
  const rest = of("example.edu,p@example.org");
  ok(rest.domains.join() === "example.edu" && rest.storage_bytes === 50 * GB && said.join() === "site licences: entry 2 isn't a domain", "1d one entry that is no domain: the others count, and it is said without naming any", said);
  said.length = 0; ok(of("p@example.org") === P.NO_SITES && said.join() === "site licences: entry 1 isn't a domain", "1d no entry that is a domain: nobody", said);
  for (const bytes of [null, 5, "", "0", "05", " 5", "+5", "-5", "1.5", "1e9", "50 GB", "0x10", "1099511627777", "9".repeat(20)]) { said.length = 0; ok(of("example.edu", bytes) === P.NO_SITES && said.length === 1 && /PLAN_BYTES/.test(said[0]), "1e no right number for the room: nobody, and it says so", bytes); }
  const say = (raw, bytes) => P.siteSetting({ SITE_LICENCE_DOMAINS: raw, PLAN_BYTES: bytes });
  const page = (raw, bytes) => { const x = say(raw, bytes); return `${x.sites.domains.length} ${x.off} ${x.why}`; };
  ok(page("example.edu,nonsense", "5") === "1 false entry 2 isn't a domain" && page("nonsense", "5") === "0 false entry 1 isn't a domain" && page("example.edu,nonsense") === "0 true PLAN_BYTES isn't a number of bytes" && page(7, "5") === "0 true the list can't be read"
    && page("") === "0 false null" && page("example.edu", "5") === "1 false null", "1e what is wrong, for the admin's page, and whether all is off; nothing where nothing is");
  ok(of("example.edu", "1099511627776").storage_bytes === 2 ** 40, "1e the most that a grant may have");
}

const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "db", modules: true, script: "export default { fetch() { return new Response('') } }", compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"] }] }));
try {
  const db = await mf.getD1Database("SHARE_DB");
  for (const { path } of migrations()) for (const s of readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
  const run = (sql, ...v) => db.prepare(sql).bind(...v).run();
  let n = 0;
  /** a new account, with nothing */
  const account = async () => { const a = `${String(++n).padStart(8, "0")}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`; await run("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)", a); return a; };
  const grant = async (a, o = {}) => {
    const g = { source: "admin", storage_bytes: null, private_links: null, remote: null, gpu: null, seats: null, valid_from: T - DAY, valid_until: T + 10 * DAY, revoked_at: null, ...o }, id = String(++n).replace(/\d/g, (c) => "abcdefghij"[c]).padStart(26, "z");
    await run("INSERT INTO grants (id, account_id, storage_bytes, private_links, remote, gpu, seats, valid_from, valid_until, source, source_ref, created_at, created_by, revoked_at, revoked_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?1, 1, 'x', ?11, ?12)",
      id, a, g.storage_bytes, g.private_links, g.remote, g.gpu, g.seats, g.valid_from, g.valid_until, g.source, g.revoked_at, g.revoked_at === null ? null : "x");
    return id;
  };
  const address = (a, email, at = T - DAY) => run("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at) VALUES (?1, 'i', ?1, ?2, 1, ?3, ?4)", "id" + ++n, a, email, at);
  const SITES = { domains: ["uni.example", "other.example"], storage_bytes: 50 * GB };
  /** the answer, in one line; the condition of a write must say the same, in a real write */
  const says = async (a, t = T, sites = SITES) => {
    const p = await P.paidNow(db, a, t, sites);
    await run("DELETE FROM probe");
    await run(`INSERT INTO probe (x) SELECT 1 WHERE ${P.PAID("?1", "?2", "?3", "?4")}`, a, t, P.freshAfter(t), P.domainsValue(sites));
    const wrote = (await db.prepare("SELECT COUNT(*) AS n FROM probe").first()).n === 1;
    if (wrote !== p.paid) return `PAID says ${wrote}, paidNow says ${p.paid}`;
    return [p.paid ? p.by : "no", p.until === null ? "-" : (p.until - T) / DAY, p.storage_bytes === FREE ? "least" : p.storage_bytes / GB, ...(p.remote ? ["remote"] : [])].join(" ");
  };
  await run("CREATE TABLE probe (x INTEGER)");
  const is = async (want, what, ...q) => { const got = await says(...q); ok(got === want, what, { got, want }); };

  // ---- what makes it paid
  let a = await account();
  await is("no - 0", "2a one that doesn't exist", "nobody");
  await is("no - 0", "2a an account with nothing", a);
  await grant(a, { source: "stripe", storage_bytes: 20 * GB, private_links: 1, remote: 1 });
  await is("plan 10 20 remote", "2b a plan or a trial", a);
  await is("plan 10 20 remote", "2b ...to its last second", a, T + 10 * DAY - 1);
  await is("no - 0", "2b ...and not after", a, T + 10 * DAY);
  await is("no - 0", "2b ...nor before it begins", a, T - DAY - 1);
  a = await account(); await grant(a, { source: "stripe", storage_bytes: 20 * GB });
  await is("plan 10 20 remote", "2c one that billing wrote is a plan, with the relay, whatever it lists", a);
  a = await account(); await grant(a, { private_links: 1 });
  await is("grant 10 least remote", "2d an admin's, with private links: the relay too, as for whoever is paid", a);
  a = await account(); await grant(a, { storage_bytes: 60 * GB });
  await is("grant 10 60 remote", "2d ...and one with room: paid, with that room", a);
  a = await account(); await address(a, "p@uni.example");
  await is("site 30 50 remote", "2e an address of a domain with a site licence: until 31 days after it was confirmed", a);
  await is("site 30 50 remote", "2e ...to the last second", a, T + 30 * DAY - 1);
  await is("no - 0", "2e ...and not after", a, T + 30 * DAY);
  await is("no - 0", "2f the domain is taken off the list: over at once", a, T, { ...SITES, domains: ["other.example"] });
  await is("no - 0", "2f no list: nobody", a, T, P.NO_SITES);
  await is("site 30 least remote", "2f no room given: never less than the least", a, T, { ...SITES, storage_bytes: 0 });

  // ---- what doesn't
  for (const [what, o, want] of [["no room", { storage_bytes: 0 }, "no - 0"], ["the relay alone", { remote: 1 }, "no - 0 remote"], ["GPU alone", { gpu: 1 }, "no - 0"], ["revoked", { private_links: 1, revoked_at: T - 5 }, "no - 0"], ["a plan revoked", { source: "stripe", remote: 1, storage_bytes: 20 * GB, revoked_at: T - 5 }, "no - 0"]]) {
    a = await account(); await grant(a, o);
    await is(want, "3a an admin's grant that isn't paid: " + what, a);
  }
  for (const [email, at] of [["p@sub.uni.example", T], ["p@xuni.example", T], ["p@uni.example.evil.test", T], ["uni.example", T], ["@uni.example", T], ["\"p@uni.example\"@evil.test", T], ["\"p@evil.test\"@uni.example", T], ["p@UNI.example", T], ["p@%", T], [null, null], ["p@uni.example", T - FRESH]]) {
    a = await account(); await address(a, email, at);
    await is("no - 0", "3b an address that isn't exactly of that domain, or was confirmed too long ago", a);
    if (email === "p@uni.example") await is("site 0 50 remote", "3b ...a second before that it counted", a, T - 1);
  }
  // addresses as WorkOS gives them, with other alphabets among them: stored as sign-in stores them (userOf)
  { const EDU = { domains: ["example.edu", "xn--bcher-kva.example"], storage_bytes: 50 * GB };
    const signedIn = async (email, email_verified = true) => { const x = await account(); await address(x, userOf({ user: { id: "u", email, email_verified } }).email, T); return x; };
    for (const email of ["p@example.edu", " P@Example.EDU ", "p\u00e9@example.edu", "\u5b66\u751f@example.edu", "p+x@example.edu", "p@xn--bcher-kva.example"])
      await is("site 31 50 remote", "3d of that domain, whatever its case and the alphabet before the @: " + email, await signedIn(email), T, EDU);
    await is("no - 0", "3d not verified: nothing", await signedIn("p@example.edu", false), T, EDU);
    for (const [what, email] of [["a Cyrillic a", "p@ex\u0430mple.edu"], ["...as a mail system writes it", "p@xn--exmple-4nf.edu"], ["a Cyrillic e", "p@example.\u0435du"], ["wide letters", "p@\uff45xample.edu"], ["a wide full stop", "p@example\u3002edu"],
      ["a wide @", "p\uff20example.edu"], ["a wide @ before another domain", "p\uff20example.edu@evil.test"], ["an invisible space", "p@example\u200b.edu"], ["an accent", "p@exampl\u00e9.edu"], ["an accent of its own", "p@example\u0301.edu"],
      ["a dot at the end", "p@example.edu."], ["another ending", "p@example.edu.example"], ["a sub-domain", "p@mail.example.edu"], ["a longer name", "p@myexample.edu"], ["two @", "p@example.edu@example.edu"]])
      await is("no - 0", "3d a look-alike: " + what, await signedIn(email), T, EDU);
    // (safe, and not yet more: such a domain counts in the form with xn--, on the list and in the address)
    await is("no - 0", "3d a listed domain in its other form", await signedIn("p@b\u00fccher.example"), T, EDU);
  }
  // a class: its students and its holder get its room, and aren't paid
  { const holder = await account(), student = await account();
    const g = await grant(holder, { seats: 30, private_links: 1, remote: 1 });
    await run("INSERT INTO grant_classes (grant_id, term_ends_at, storage_bytes, created_at) VALUES (?1, ?2, ?3, 1)", g, T + 9 * DAY, 7 * GB);
    await run("INSERT INTO grant_emails (grant_id, email, added_at, added_by, added_edit) VALUES (?1, 's@school.example', 1, 'x', 'e')", g);
    await address(student, "s@school.example");
    await is("no - 0", "3c a class's student isn't paid by it", student);
    await grant(student, { private_links: 1 });
    await is("grant 10 7 remote", "3c ...but has its room once something else makes it paid", student);
    await is("no - 0", "3c ...and its holder nothing", holder);
  }

  // ---- together: the largest room, never the sum; the latest end
  a = await account();
  await grant(a, { source: "stripe", storage_bytes: 20 * GB, private_links: 1, remote: 1, valid_until: T + 3 * DAY });
  await grant(a, { storage_bytes: 60 * GB, private_links: 1, valid_until: T + 5 * DAY });
  await grant(a, { remote: 1, valid_until: T + 90 * DAY });
  await grant(a, { storage_bytes: 70 * GB, valid_until: T + 4.5 * DAY });
  await address(a, "a@other.example"); await address(a, "b@uni.example", T - 20 * DAY);
  await is("plan 30 70 remote", "4a all at once: the largest room, and the last end of what makes it paid", a);
  await is("grant 30 70 remote", "4b the plan over: the admin's", a, T + 4 * DAY);
  await is("site 30 50 remote", "4c that over too: the site licence", a, T + 6 * DAY);
  await is("no - 0 remote", "4d all over: no room, though a grant of the relay alone goes on", a, T + 40 * DAY);
  // shut out, or being closed: nothing, whatever it has
  for (const col of ["disabled", "deleting"]) {
    await run(`UPDATE accounts SET ${col} = 1 WHERE account_id = ?1`, a);
    await is("no - 0", `4e ${col}: not paid, by nothing`, a);
    await run(`UPDATE accounts SET ${col} = NULL WHERE account_id = ?1`, a);
  }
  await is("plan 30 70 remote", "4e ...and as before when that is taken back", a);

  // ---- paid until lately: for 30 days after the end, private links go on opening
  // (each time also the day it ended, which must say the same as the two answers do)
  const lately = async (want, what, a, t, sites = SITES) => {
    const got = await P.paidLately(db, a, t, sites), now = (await P.paidNow(db, a, t, sites)).paid, end = await P.paidEnded(db, a, t, sites);
    ok(got === want && got === (now || (end !== null && end > t - P.LINKS_GO_ON_S)) && !(now && end !== null) && (end === null || end <= t), what, { want, got, now, end, t: (t - T) / DAY });
  };
  const ended = async (want, what, a, t, sites = SITES) => { const e = await P.paidEnded(db, a, t, sites); ok(e === want, "5m " + what, e === null ? e : (e - T) / DAY); };
  const L = P.LINKS_GO_ON_S;
  ok(L === 30 * DAY, "5l thirty days", L);
  a = await account(); await lately(false, "5l nothing ever", a, T); await ended(null, "never paid: no day", a, T);
  const plan = await grant(a, { source: "stripe", storage_bytes: 20 * GB, remote: 1 }), end = T + 10 * DAY;
  for (const [t, want] of [[T - DAY - 1, false], [T, true], [end, true], [end + L - 1, true], [end + L, false]]) await lately(want, "5l a plan: from its beginning to 30 days after its end", a, t);
  await ended(null, "still paid: no day", a, end - 1); await ended(end, "the day it ended, that very moment", a, end); await ended(end, "...and years later", a, end + 900 * DAY);
  await run("UPDATE grants SET revoked_at = ?2, revoked_by = 'x' WHERE id = ?1", plan, T + 2 * DAY);
  await ended(T + 2 * DAY, "taken back early: that day", a, end);
  await is("no - 0", "5l taken back early: not paid", a, T + 2 * DAY);
  for (const [t, want] of [[T + 2 * DAY + L - 1, true], [T + 2 * DAY + L, false]]) await lately(want, "5l ...and 30 days from that day, not from the end it had", a, t);
  await run("UPDATE grants SET revoked_at = ?2 WHERE id = ?1", plan, end + 5 * DAY);
  await lately(false, "5l taken back after its end: that end counts", a, end + L);
  await run("UPDATE grants SET revoked_at = ?2 WHERE id = ?1", plan, T - 2 * DAY);
  await lately(false, "5l taken back before it began: it never was", a, T);
  a = await account(); await grant(a, { remote: 1 }); await lately(false, "5l a grant that never made it paid", a, T);
  a = await account(); await address(a, "p@uni.example");
  for (const [t, want] of [[T + 30 * DAY, true], [T + 30 * DAY + L - 1, true], [T + 30 * DAY + L, false]]) await lately(want, "5l a site licence: 30 days more than the address counts", a, t);
  await ended(T + 30 * DAY, "a site licence: when the address stopped counting", a, T + 50 * DAY);
  await grant(a, { source: "stripe", storage_bytes: GB, valid_until: T + 40 * DAY }); await ended(T + 40 * DAY, "of two, the later", a, T + 50 * DAY); await ended(null, "...while that runs: no day", a, T + 35 * DAY); await run("DELETE FROM grants WHERE account_id = ?1", a);
  await lately(false, "5l ...the domain taken off the list: over at once", a, T, P.NO_SITES);
  for (const col of ["disabled", "deleting"]) { await run(`UPDATE accounts SET ${col} = 1 WHERE account_id = ?1`, a); await lately(false, "5l " + col + ": never", a, T); await run(`UPDATE accounts SET ${col} = NULL WHERE account_id = ?1`, a); }
  { const holder = await account(), g = await grant(holder, { seats: 5, storage_bytes: GB }); await run("INSERT INTO grant_classes (grant_id, term_ends_at, storage_bytes, created_at) VALUES (?1, ?2, ?3, 1)", g, T + 9 * DAY, GB); await lately(false, "5l a class's holder isn't, by it", holder, T); }

  // ---- it can't be read: neither yes nor no
  const fails = async (f) => { try { await f(); return false; } catch { return true; } };
  const broken = (first) => ({ prepare: () => ({ bind: () => ({ first }) }) });
  const row = { open: 1, plan: null, given: null, seen: null, room: null, class_room: null, remote: 0 };
  ok((await P.paidNow(broken(async () => row), a, T, SITES)).paid === false, "5a (a row that is whole is an answer)");
  for (const [what, x] of [["no row", null], ["no word on the account", { ...row, open: null }], ["an end that is no number", { ...row, plan: "soon" }], ["no word on the address", { ...row, seen: undefined }]]) ok(await fails(() => P.paidNow(broken(async () => x), a, T, SITES)), "5a it throws: " + what);
  ok(await fails(() => P.paidNow(broken(async () => { throw new Error("down"); }), a, T, SITES)), "5b the database is away: it throws");
  for (const f of [async () => { throw new Error("down"); }, async () => null, async () => ({ yes: null })]) ok(await fails(() => P.paidLately(broken(f), a, T, SITES)), "5b ...paidLately too");
  for (const f of [async () => { throw new Error("down"); }, async () => null, async () => ({ open: 1, given: "x", seen: null }), async () => ({ open: null, given: null, seen: null })]) ok(await fails(() => P.paidEnded(broken(f), a, T, SITES)), "5b ...paidEnded too");
  for (const room of [undefined, NaN, -1, 0.5, "5", 2 ** 60]) ok(await fails(() => P.paidNow(db, a, T, { ...SITES, storage_bytes: room })), "5c a site licence's room that is no number of bytes: it throws", String(room));
} finally { await mf.dispose(); }

console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} paid checks passed`);
process.exit(failures ? 1 : 0);
