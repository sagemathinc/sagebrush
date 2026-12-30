// ci: web-sync.13 order=53 runner=bun
// The site's own mails (outbox.ts), over SQLite as D1 has it, with a mail service in memory.  No mail is sent, and the
// addresses are made up.
//   - a mail goes once, by its key: put twice, two runs at once, a run that is cut off;
//   - a try that ends after a later one began changes nothing that is known better, in each order of events;
//   - one that fails is tried again, later each time, with the same id; after its last day, or where it can't work, never more;
//   - the address goes as the mail goes, and is never in the log nor on /admin's list;
//   - a test site writes only to the addresses it was given; closing an account leaves nothing to send, and no address.
//   bun web/cloud/mail/test-outbox.mjs
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { migrations } from "../share/migrations.mjs";
import { AGAIN_S, CALL_S, closeMails, mailDaily, put, sendDue, sentAt, stuck, stuckCount } from "./outbox.ts";
import { provider } from "./provider.ts";
import { day, money, TEXTS } from "./texts.ts";
import { warnUs } from "../billing/late.ts";
import { overview } from "../site/src/admin/render.ts";

const J = JSON.stringify, print = console.log, T = 1800000000, HOUR = 3600, DAY = 86400;
let failures = 0, count = 0;
process.exitCode = 1;  // (until the last line: a wait that nothing ends would leave without a word)
const ok = (c, what, more) => { count++; if (!c) { failures++; if (failures < 40) print("FAIL", what, more === undefined ? "" : J(more).slice(0, 600)); } };
const said = [];
console.log = (...x) => void said.push(x.join(" "));

let n = 0, plan = null;
const outside = async (f) => {
  const mine = plan && ++n === plan.at;
  if (mine && plan.how === "before") throw new Error("broke before");
  const r = await f();
  if (mine) throw new Error("broke after");
  return r;
};
class D1 {
  constructor(image) { this.db = Database.deserialize(image); this.db.run("PRAGMA foreign_keys = ON"); }
  prepare(sql) {
    const run = (v) => outside(() => this.one(sql, v));
    const make = (v) => ({ sql, v, bind: (...w) => make(w.map((x) => (x === undefined ? null : x))), all: () => run(v), run: () => run(v), first: async () => (await run(v)).results[0] ?? null });
    return make([]);
  }
  one(sql, v) { return { results: this.db.query(sql).all(...v), meta: {} }; }
  async batch(l) { return outside(() => this.db.transaction(() => l.map((x) => this.one(x.sql, x.v)))()); }
}
const A = "aaaaaaaa-0001-4a1a-8a1a-aaaaaaaaaaaa", B = "bbbbbbbb-0001-4a1a-8a1a-bbbbbbbbbbbb", N = "cccccccc-0001-4a1a-8a1a-cccccccccccc", H = "a".repeat(64);
const image = (() => {
  const db = new Database(":memory:");
  for (const { path } of migrations()) db.exec(readFileSync(path, "utf8"));
  for (const id of [A, B, N]) db.query("INSERT INTO accounts (account_id, created) VALUES (?, 1)").run(id);
  for (const [i, id, email, at] of [["1", A, "old@example.org", 5], ["2", A, "ann@example.org", 9], ["3", B, "bob@example.org", 5], ["4", N, null, null]]) db.query("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at) VALUES (?, 'i', ?, ?, 1, ?, ?)").run(i, i, id, email, at);
  return db.serialize();
})();
let env, db, now, box, how;
const make = (more = {}) => { env = { SHARE_DB: new D1(image), AUTH_ENV: "prod", ...more }; db = env.SHARE_DB; now = T; box = []; how = null; plan = null; said.length = 0; };
const post = async (l) => { box.push(l); const a = how?.(l); if (a instanceof Error) throw a; return a ?? { ok: true, receipt: "r" + box.length }; };
const go = (e = env) => sendDue(e, { post, nowS: () => now });
const D = { cancelled_at: T - 2 * DAY, paid_at: T - DAY, cents: 700 };
const mail = (key = "paid:ch_1", more = {}) => ({ key, what: "paid_after_cancel", data: D, account: A, ...more });
const add = (m) => put(db, m, now).run();
const rows = () => db.db.query("SELECT * FROM mails ORDER BY key").all(), row = (k = "paid:ch_1") => rows().find((r) => r.key === k);
const AT = /[a-z]+@example\.(org|com)/;

// ---- once
{
  make(); await add(mail()); now += 5; await add(mail("paid:ch_1", { data: { ...D, cents: 900 } }));
  ok(rows().length === 1 && row().address === "ann@example.org" && row().state === "waiting" && row().created_at === T && JSON.parse(row().data).cents === 700, "put twice: there once, as it was first, to the newest verified address", rows());
  ok((await go()) === 1 && box.length === 1 && box[0].to === "ann@example.org" && box[0].text.includes("$7.00") && /^[0-9a-f]{64}$/.test(box[0].id), "sent", box);
  const r = row(); ok(r.state === "sent" && r.address === null && r.receipt === "r1" && r.words === TEXTS.paid_after_cancel.words && r.sent_at === now && r.tries === 1, "what is kept: which words, its numbers, when, and the service's receipt; no address", r);
  ok(!J(rows()).includes("example.org"), "...nor is it anywhere else in the row"); ok((await sentAt(db, "paid:ch_1")) === now && (await sentAt(db, "paid:ch_2")) === null, "its caller can ask when it went");
  now += 30 * DAY; await add(mail()); ok((await go()) === 0 && box.length === 1, "the same key a month later: never again");
  make(); await add(mail()); await add(mail("paid:ch_2")); await Promise.all([go(), go(), go()]); ok(box.length === 2 && new Set(box.map((l) => l.id)).size === 2, "three runs at once: each mail once", box.length);
  make(); await db.batch([put(db, mail(), now), db.prepare("INSERT INTO accounts (account_id, created) VALUES (?1, 1)").bind(A)]).catch(() => {}); ok(rows().length === 0, "in the caller's batch: written with the rest, or not at all");
}

// ---- again
{
  make(); await add(mail()); how = () => new Error("lost");
  const at = []; for (let i = 0; i < 8; i++) { await go(); ok(row().state === "waiting" && box.length === i + 1 && row().address !== null && (await sentAt(db, "paid:ch_1")) === null, `try ${i + 1} fails: it waits`); at.push(row().next_at - now); now = row().next_at - 1; await go(); ok(box.length === i + 1, `...and isn't tried a second before its time`); now++; }
  ok(J(at) === J([...AGAIN_S, ...Array(3).fill(AGAIN_S.at(-1))]), "later each time, and then as often as the last", at);
  how = null; ok((await go()) === 1 && new Set(box.map((l) => l.id)).size === 1 && row().state === "sent" && row().tries === 9, "then it goes, under the id that it had from the first try");
  make(); await add(mail()); how = () => ({ ok: false, final: false, why: "busy; for <Ann@Example.org>" }); await go(); ok(row().why === "busy; for <(address)>" && row().state === "waiting", "why, without the address that the service names", row());
  make(); await add(mail()); how = () => ({ ok: false, final: true, why: "no such address" }); await go(); now += 9 * DAY; await go(); ok(box.length === 1 && row().state === "failed" && row().why === "no such address", "it says never: not tried again", row());
  make(); await add(mail()); how = () => new Error("down"); while (now <= T + 14 * DAY) { await go(); now = row().next_at; } const was = box.length; await go(); ok(row().state === "failed" && row().why === "too late" && box.length === was, "two weeks without luck: no more", row());
  make(); await add(mail("x", { until: now + 60 })); now += 61; await go(); ok(box.length === 0 && row("x").why === "too late", "one with a last moment isn't sent after it");
  // the service is down: not every mail uses up a try
  make(); for (let i = 0; i < 9; i++) await add(mail("m" + i)); how = () => new Error("down"); await go(); ok(box.length === 3 && rows().filter((r) => r.tries === 0).length === 6, "three failures in a row: the rest waits for the next run", box.length);
  make(); for (let i = 0; i < 60; i++) await add(mail("m" + String(i).padStart(2, "0"))); ok((await go()) === 50 && (await go()) === 10, "a run has an end; the next takes the rest");
}

// ---- a run that breaks at any call to the database
for (const h of ["before", "after"]) for (let at = 1; ; at++) {
  make(); await add(mail()); plan = { at, how: h }; n = 0; await go(); const made = n; plan = null;
  if (at > made) break;
  const first = box.length; now += AGAIN_S[0]; await go(); now += AGAIN_S[1]; await go();
  ok(row().state === "sent" && first <= 1 && box.length <= 2 && new Set(box.map((l) => l.id)).size === 1 && row().address === null, `call ${at} of ${made} breaks ${h} it took effect: it goes in the end, and only ever under one id`, [first, box.length, row()]);
}

// ---- a try that ends after a later one began: what the service took stays sent, and only the latest try says that it didn't
{
  const LOST = new Error("lost"), NO = { ok: false, final: true, why: "no such address" }, BUSY = { ok: false, final: false, why: "busy" }, YES = (r) => ({ ok: true, receipt: r });
  // two tries, the second begun when the first one's time is over; `order`: which of them ends first
  const two = async (first, second, order, wait = AGAIN_S[0]) => {
    make(); await add(mail());
    const ends = [], calls = []; how = null;
    const held = (l) => { calls.push(l); return new Promise((yes, no) => ends.push((a) => (a instanceof Error ? no(a) : yes(a)))); };
    const start = async () => { const c = calls.length, run = sendDue(env, { post: held, nowS: () => now }); const began = await Promise.race([run.then(() => false), (async () => { while (calls.length === c) await new Promise((f) => setImmediate(f)); return true; })()]); return { run, began }; };
    const a = await start(); now += wait; const b = await start(); const went = {};
    if (!b.began) { ends[0](first); await a.run; return { calls, began: false }; }
    for (const i of order) { now++; ends[i]([first, second][i]); went[i] = await [a, b][i].run; if (i === order[0]) went.between = row(); }
    return { calls, began: true, went, between: went.between };
  };
  ok((await two(YES("a"), YES("b"), [0, 1], AGAIN_S[0] - 1)).began === false, "a second before its time the mail is still the first try's");
  for (const [name, bad] of [["is lost", LOST], ["is refused for now", BUSY], ["is refused for good", NO]]) {
    let x = await two(bad, YES("b"), [1, 0]); const at = T + AGAIN_S[0] + 1;
    ok(x.began && row().state === "sent" && row().sent_at === at && (await sentAt(db, "paid:ch_1")) === at && row().receipt === "b" && row().why === null && row().address === null, `the second went, then the first ${name}: sent, as it was`, row());
    now += 30 * DAY; ok((await go()) === 0 && box.length === 0 && !said.some((s) => s.includes("mail_not_sent")), "...never tried again, and the log doesn't say that it failed", said);
    x = await two(YES("a"), bad, [0, 1]); ok(row().state === "sent" && row().sent_at === at && row().receipt === "a" && row().address === null, `the first went, then the second ${name}: sent`, row());
    x = await two(YES("a"), bad, [1, 0]); ok(x.between.state === (bad === NO ? "failed" : "waiting") && x.between.address !== null && row().state === "sent" && row().sent_at === at + 1 && row().why === null && row().address === null && x.went[0] === 1, `the second ${name}, then the first went after all: sent`, [x.between, row()]);
    now += 30 * DAY; ok((await go()) === 0 && box.length === 0, "...and not tried again");
    x = await two(bad, LOST, [0, 1]); ok(x.between.state === "waiting" && x.between.why === null && x.between.tries === 2 && row().state === "waiting" && row().why === "the mail service wasn't reached" && row().address !== null, `the first ${name} while the second is under way: only the second says how it is`, [x.between, row()]);
    x = await two(bad, BUSY, [1, 0]); ok(row().state === "waiting" && row().why === "busy" && row().address !== null, `the second is refused for now, then the first ${name}: it waits, as the second said`, row());
    now = row().next_at; ok((await go()) === 1 && row().state === "sent" && box[0].id === x.calls[0].id && x.calls[1].id === x.calls[0].id, "...and goes at the next try, under the same id");
  }
  for (const o of [[0, 1], [1, 0]]) { const x = await two(YES("a"), YES("b"), o); ok(row().state === "sent" && row().receipt === "ab"[o[0]] && row().sent_at === T + AGAIN_S[0] + 1 && x.went[0] + x.went[1] === 1, "the service took both: it went when the first of them said so, and counts once", [row(), x.went]); }
  { make(); await add(mail()); let end; const run = sendDue(env, { post: (l) => { box.push(l); return new Promise((yes) => (end = yes)); }, nowS: () => now }); while (!end) await new Promise((f) => setImmediate(f)); await db.batch(closeMails(db, A, H)); end(YES("a")); await run; ok(rows().length === 0, "the account is closed while its mail is under way: nothing of it comes back", rows()); }

  // the service doesn't answer: the call is given up, long before the mail is anybody else's
  ok(CALL_S * 5 <= Math.min(...AGAIN_S), "the time for an answer is far below the time that a try has the mail");
  make(); await add(mail()); await add(mail("paid:ch_2")); const limits = []; let seen = 0;
  const run = sendDue(env, { post: (l, limit) => { box.push(l); if (limit === limits.at(-1).signal) seen++; queueMicrotask(() => limits.at(-1).abort()); return new Promise(() => {}); }, nowS: () => now, limit: () => { limits.push(new AbortController()); return limits.at(-1).signal; } });
  ok((await run) === 0 && box.length === 2 && seen === 2 && rows().every((r) => r.state === "waiting" && r.address !== null && r.why === "the mail service wasn't reached" && r.next_at === T + AGAIN_S[0]), "a service that never answers: the call gets the limit, the run goes on to the next mail, and both wait", rows());
  const real = AbortSignal.timeout; let ms = null; AbortSignal.timeout = (x) => { ms = x; return new AbortController().signal; };
  try { make(); await add(mail()); await go(); } finally { AbortSignal.timeout = real; } ok(ms === CALL_S * 1000 && row().state === "sent", "...the limit is CALL_S where nobody says otherwise", ms);
}

// ---- to whom
{
  make(); await add(mail("n", { account: N })); await add(mail("h", { account: H })); await go(); ok(box.length === 0 && ["n", "h"].every((k) => row(k).state === "failed" && row(k).why === "no address"), "nobody's address is known: said, not sent");
  for (const bad of ["a@b", "x@example.org\r\nBcc: y@example.org", "x@example.org,y@example.org", "Ann <x@example.org>", "x y@example.org", ...[..."\",;<>()"].map((c) => `x${c}y@example.org`)]) { make(); await add(mail()); db.db.query("UPDATE mails SET address = ?").run(bad); await go(); ok(box.length === 0 && row().state === "failed", `not an address: ${J(bad)}`); }
  for (const good of ["o'neil+plan@example.org", "a.b_c-d=e/f@mail.example.org"]) { make(); await add(mail()); db.db.query("UPDATE mails SET address = ?").run(good); await go(); ok(box.length === 1 && box[0].to === good, `an address: ${good}`); }
  for (const site of ["dev", undefined, "Prod"]) {
    make({ AUTH_ENV: site }); await add(mail()); await go(); ok(box.length === 0 && row().state === "held" && row().address === null, `AUTH_ENV ${site}: nobody is written to, and the address isn't kept`, row());
    make({ AUTH_ENV: site, MAIL_ONLY_TO: " bob@example.org , Ann@example.org" }); await add(mail()); await go(); ok(box.length === 1, `AUTH_ENV ${site}: ...but those it was given`);
  }
  make({ AUTH_ENV: "dev", MAIL_ONLY_TO: "joann@example.org,ann@example.org.test" }); await add(mail()); await go(); ok(box.length === 0, "...by the whole address");
}

// ---- no service yet
{
  make(); await add(mail()); ok(provider(env) === null && (await sendDue(env, { nowS: () => now })) === 0 && row().tries === 0 && row().state === "waiting", "without a mail service nothing is sent, and nothing is lost");
  now += 3 * DAY; ok((await go()) === 1, "...it goes once there is one");
}

// ---- what hasn't gone
{
  make(); await add(mail("a")); await add(mail("b")); await add(mail("c", { account: N })); how = () => new Error("down"); await go();
  ok((await stuckCount(db, HOUR, now + HOUR - 1)) === 0 && (await stuckCount(db, HOUR, now + HOUR)) === 3 && (await stuckCount(db, 2 * HOUR, now + HOUR)) === 0 && (await stuckCount(db, 0, now)) === 3, "how many have waited longer than a time");
  const l = await stuck(db, now + HOUR); ok(J(l.map((x) => [x.what, x.state, x.why, x.n, x.since]).sort()) === J([["paid_after_cancel", "failed", "no address", 1, T], ["paid_after_cancel", "waiting", "the mail service wasn't reached", 2, T]]), "the list for /admin: which, why, how many, since when", l);
  ok(!AT.test(J(l)) && !J(l).includes(A), "...no address, no account");
  const page = overview({}, {}, [], [], l), quiet = overview({}, {}, [], [], []); ok(/Mails that haven't gone/.test(page) && page.includes("the mail service wasn&#39;t reached") && page.includes("no address") && !/Mails that/.test(quiet), "/admin's first page says so, and says nothing where all have gone");
  how = null; now += HOUR; await go(); ok((await stuckCount(db, HOUR, now)) === 1, "those that went aren't stuck");
  db.db.query("UPDATE mails SET address = 'ann@example.org' WHERE key = 'c'").run(); now = T + 60 * DAY; await mailDaily(env, { post, nowS: () => now }); ok(row("c").address !== null, "one that failed keeps its address for 60 days"); now++; await mailDaily(env, { post, nowS: () => now }); ok(row("c").address === null && (await stuckCount(db, HOUR, now)) === 0, "...and then it is gone, and off the list");
  ok(said.length > 0 && !AT.test(said.join()) && !said.join().includes(A), "the log has neither an address nor an account", said);
}

// ---- the account is closed
{
  make(); await add(mail("waits")); await add(mail("failed")); await add(mail("went")); await add(mail("bob", { account: B }));
  db.db.query("UPDATE mails SET state = 'failed' WHERE key = 'failed'").run(); db.db.query("UPDATE mails SET state = 'sent', address = NULL WHERE key = 'went'").run();
  await db.batch(closeMails(db, A, H));
  ok(rows().map((r) => r.key).join() === "bob,went" && row("went").account_id === H && row("bob").account_id === B && !J(rows()).includes("ann@"), "closed: what waited or failed is gone with its address, what went is known by the hash; the other person's is as it was", rows());
  await go(); ok(box.map((l) => l.to).join() === "bob@example.org", "...and nothing more is sent to who has left", box);
}

// ---- what we must know doesn't hang on a mail: the daily warning of a payment that is to be given back (billing/late.ts)
{
  make();
  const owes = (charge, account) => { db.db.query("INSERT INTO billing_owed (ref, customer_id, charge_id, account_id, cents, why, at) VALUES (?1, 'cus_1', ?1, ?2, 700, 'not begun', ?3)").run(charge, account, T); db.db.query("INSERT INTO billing_late (charge_id, account_id, cents, cancelled_at, paid_at, at) VALUES (?, ?, 700, ?, ?, ?)").run(charge, account, T - 9, T - 5, T); };
  const warned = async () => { said.length = 0; await warnUs(db, true); return said.map((x) => JSON.parse(x)).find((x) => x.code === "billing_charged_after_cancel")?.not_back ?? 0; };
  owes("ch_open", A); owes("ch_closed", H);
  ok((await warned()) === 2, "nobody was written to: both are warned of, the one whose account is closed too");
  await add(mail("paid_after_cancel:ch_open")); ok((await warned()) === 2, "...while the mail waits"); await go(); db.db.query("UPDATE billing_late SET buyer_at = 1, us_at = 1").run();
  ok((await warned()) === 2, "...after it went, and after everybody was told");
  db.db.query("DELETE FROM mails").run(); db.db.query("UPDATE billing_owed SET settled_at = 1 WHERE ref = 'ch_open'").run(); ok((await warned()) === 1, "...until the money is back: the closed account's stays on");
  db.db.query("DROP TABLE mails").run(); ok((await warned()) === 1, "...and without any outbox at all");
}

// ---- the words
{
  const t = TEXTS.paid_after_cancel.make({ cancelled_at: Date.UTC(2027, 1, 20, 23, 59) / 1000, paid_at: Date.UTC(2027, 1, 21) / 1000, cents: 123405 });
  ok(t.text.includes("on February 20, 2027") && t.text.includes("$1,234.05 still went through on February 21, 2027") && t.text.includes("by March 7, 2027"), "amounts and days, in UTC", t);
  const u = TEXTS.paid_after_giving_up.make({ ...D }).text; ok(/You gave up buying a Sagebrush plan on/.test(u) && /No plan was started\./.test(u) && !/cancelled/.test(u) && /You cancelled your Sagebrush plan on/.test(t.text) && /Your plan stays cancelled\./.test(t.text), "a purchase that was given up before a plan began has words of its own", u);
  ok(money(5) === "$0.05" && money(700) === "$7.00" && day(0) === "January 1, 1970", "...at their edges");
  ok(Object.values(TEXTS).every((x) => { const m = x.make({ ...D }); return !/[\r\n]/.test(m.subject) && m.subject && !/undefined|NaN|Invalid/.test(m.subject + m.text) && x.words; }), "every mail has one line of subject and no hole");
  make(); await add(mail()); db.db.query("UPDATE mails SET what = 'nonsense'").run(); await go(); ok(row().state === "failed" && box.length === 0, "a mail that this server doesn't know isn't sent");
}

print(`${count - failures} of ${count} checks passed`);
process.exit(failures ? 1 : 0);
