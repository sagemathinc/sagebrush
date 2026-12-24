// ci: web-sync.11 order=70
// Tests for the fund ledger (web/cloud/fund/ledger.ts; class GPU budget design r5 §3, §4 and §7's Money, Caps and
// Concurrency rows, with r6 §D's ledger conditions), in Miniflare with a real D1 and a SQLite-backed Durable Object.
// Synthetic data only.
//
//   node web/cloud/fund/test-fund.mjs     (after `cd web/cloud/site && npm ci`: Miniflare comes from web/cloud/site's install)
// In CI it runs inside scripts/with-core.sh's core worktree, which doesn't overlay web/cloud/fund: by its path in the
// cloud checkout, with Miniflare from the worktree's installed web/cloud/site (the current directory's).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const siteDir = [join(process.cwd(), "web/cloud/site"), join(here, "../site")].find((d) => existsSync(join(d, "node_modules/miniflare")));
if (!siteDir) throw new Error("no web/cloud/site install with Miniflare (cd web/cloud/site && npm ci)");
const require = createRequire(join(siteDir, "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}

const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "fund", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FUND_DB"], durableObjects: { FUND_LEDGER: { className: "FundLedger", useSQLite: true } } }],
}));
const db = await mf.getD1Database("FUND_DB", "fund");
for (const f of readdirSync(join(here, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(here, "migrations", f), "utf8").split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  for (const s of sql.split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
}

const call = async (method, args, opts = {}, object) => (await dispatch(mf, `https://fund.test/__test/${method}`, { method: "POST", body: JSON.stringify({ args, opts, object }) })).json();
const rows = async (sql, ...p) => (await db.prepare(sql).bind(...p).all()).results;
const one = async (sql, ...p) => (await rows(sql, ...p))[0];
const DAY = 86_400_000;
const T0 = Date.now();
const ENDS = T0 + 150 * DAY;
/** Moves a fund's object's clock to T0 + ms (its own clock only). */
const clocks = new Map();
const clock = (fund, ms) => (clocks.set(fund, ms), call("testClock", ms, {}, fund));
// the ledger's own week arithmetic and fence statement, bundled and run here
const ledgerJs = execFileSync("bun", ["build", join(here, "ledger.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8" }).replace(/^import .*cloudflare:workers.*$/m, "const DurableObject = class {};");
const { weekOf, fence } = await import("data:text/javascript;base64," + Buffer.from(ledgerJs).toString("base64"));

const ym = (ms) => new Date(ms).toISOString().slice(0, 7);
const startOfNextMonth = (ms) => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) + DAY; };
/** One run's usage charged in full at an instant: reserved, settled at its cost and released. */
async function charge(fund, ms, gen, cost) {
  await clock(fund, ms - T0);
  const r = await reserve(fund, "s1", cost, { gen, until: ms + 15 * 60_000 });
  const s = await call("settle", { fund_id: fund, res_id: r.res_id, interval_idx: 0, cost });
  await call("release", { fund_id: fund, res_id: r.res_id });
  if (!r.ok || !s.ok) throw new Error(`charge ${fund} ${cost}: ${JSON.stringify([r, s])}`);
  return r;
}
/** Waits until an object has an operation parked at a test gate. */
async function parked(object, name) {
  for (let i = 0; i < 200; i++) {
    if (await call("testParked", name, {}, object)) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
}

/** A fund and one group, the group's amounts set by its manager. */
async function setup(fund, { ceiling = 100_000, memberMax = 5_000, weeklyMax = 20_000, seats = 4, amount = 5_000, tz = "Europe/London", ends = ENDS } = {}) {
  const c = await call("createFund", { fund_id: fund, currency: "GBP", ceiling, starts_at: T0 - DAY, ends_at: ends, per_member_weekly_max: memberMax, markup_bp: 2500 });
  const g = await call("setGroup", { fund_id: fund, group_id: "g1", manager: "inst", weekly_max: weeklyMax, seat_ceiling: seats, tz });
  const s = await call("setAmounts", { fund_id: fund, group_id: "g1", actor: "inst", version: 1, default_amount: amount });
  if (!c.ok || !g.ok || !s.ok) throw new Error(`setup ${fund}: ${JSON.stringify([c, g, s])}`);
}
const reserve = (fund, account, amount, extra = {}) => call("reserve", { fund_id: fund, group_id: "g1", account, resource_id: extra.resource ?? `vm-${fund}-${account}-${extra.gen ?? 1}`, resource_gen: extra.gen ?? 1, amount, until: extra.until ?? T0 + 15 * 60_000 }, extra.opts ?? {});

/** The ledger's books balance: the fund's totals are its allowances', its live reservations' and its segments', less credits. */
async function balanced(fund) {
  const f = await one("SELECT spent, reserved, ceiling FROM fund WHERE fund_id = ?", fund);
  const al = await one("SELECT coalesce(sum(spent), 0) AS spent, coalesce(sum(reserved), 0) AS reserved FROM allowance WHERE fund_id = ?", fund);
  const held = await one("SELECT coalesce(sum(held), 0) AS s FROM reservation WHERE fund_id = ? AND state <> 'closed'", fund);
  const closedHeld = await one("SELECT coalesce(sum(held), 0) AS s FROM reservation WHERE fund_id = ? AND state = 'closed'", fund);
  const charged = await one("SELECT coalesce(sum(charged), 0) AS s FROM segment WHERE fund_id = ?", fund);
  const credited = await one("SELECT coalesce(sum(amount), 0) AS s FROM credit WHERE fund_id = ?", fund);
  const why = { f, al, held: held.s, closedHeld: closedHeld.s, charged: charged.s, credited: credited.s };
  // and every group's current week, by the fund's object's clock (the week its current caps apply to: a cap may be
  // lowered once an earlier week is over): funded members within its seats, their ceilings and what they hold within
  // its weekly maximum
  const now = Date.now() + (clocks.get(fund) ?? 0);
  const weeks = [];
  for (const g of await rows("SELECT group_id, seat_ceiling, weekly_max, tz FROM fund_group WHERE fund_id = ?", fund))
    weeks.push({ group_id: g.group_id, seat_ceiling: g.seat_ceiling, weekly_max: g.weekly_max, week: weekOf(now, g.tz),
      ...(await one("SELECT count(CASE WHEN ceiling > 0 THEN 1 END) AS n, coalesce(sum(CASE WHEN ceiling > 0 THEN ceiling END), 0) AS c, coalesce(sum(spent + reserved), 0) AS used FROM allowance WHERE fund_id = ? AND group_id = ? AND week = ?", fund, g.group_id, weekOf(now, g.tz))) });
  const badWeeks = weeks.filter((w) => w.n > w.seat_ceiling || w.c > w.weekly_max || w.used > w.weekly_max);
  const good = f.reserved === al.reserved && f.reserved === held.s && closedHeld.s === 0 && al.spent === charged.s && f.spent === al.spent - credited.s && f.spent + f.reserved <= f.ceiling && badWeeks.length === 0;
  return good ? true : JSON.stringify({ ...why, badWeeks });
}

// ---- Caps
{
  await setup("caps");
  const v = (await one("SELECT version FROM fund_group WHERE fund_id = 'caps'")).version;
  const notMgr = await call("setAmounts", { fund_id: "caps", group_id: "g1", actor: "student-1", version: v, default_amount: 100 });
  ok(!notMgr.ok && notMgr.code === "not_manager", `an allocation by anyone but the group's manager is refused (${notMgr.code})`);
  const overMax = await call("setAmounts", { fund_id: "caps", group_id: "g1", actor: "inst", version: v, default_amount: 5_001 });
  ok(!overMax.ok && overMax.code === "over_member_max", `an amount past the fund's per-member weekly maximum is refused (${overMax.code})`);
  const overOv = await call("setAmounts", { fund_id: "caps", group_id: "g1", actor: "inst", version: v, overrides: [["s1", 5_001]] });
  ok(!overOv.ok && overOv.code === "over_member_max", `an override past the per-member maximum is refused (${overOv.code})`);
  const self = await call("setAmounts", { fund_id: "caps", group_id: "g1", actor: "inst", version: v, overrides: [["inst", 100]] });
  ok(!self.ok && self.code === "manager_not_member", `the manager can't allocate to themselves (${self.code})`);
  const stale = await call("setAmounts", { fund_id: "caps", group_id: "g1", actor: "inst", version: v - 1, default_amount: 100 });
  ok(!stale.ok && stale.code === "stale_version", `a change naming an old version is refused (${stale.code})`);
  const bad = [];
  for (const amt of [-1, 1.5, Number.NaN, 2 ** 53, 1e13, "100", null, Infinity]) {
    const r = await call("setAmounts", { fund_id: "caps", group_id: "g1", actor: "inst", version: v, default_amount: amt });
    bad.push(r.ok ? `ok:${amt}` : r.code);
  }
  ok(bad.every((c) => c === "amount"), `negative, fractional, NaN, past-safe-integer, oversized, string, null and infinite amounts are all refused (${bad})`);
  const r1 = await reserve("caps", "s1", 5_001);
  ok(!r1.ok && r1.code === "allowance_ceiling", `a reservation past the member's weekly allowance is refused (${r1.code})`);
  const mgr = await reserve("caps", "inst", 100);
  ok(!mgr.ok && mgr.code === "manager_not_member", `the manager can't spend from the group (${mgr.code})`);
  ok((await balanced("caps")) === true, `caps: the books balance (${await balanced("caps")})`);
}
{
  // overcommit off: a full group at the amounts must fit the group's weekly maximum
  await setup("over", { weeklyMax: 10_000, seats: 4, amount: 2_500 });
  const v = (await one("SELECT version FROM fund_group WHERE fund_id = 'over'")).version;
  const over = await call("setAmounts", { fund_id: "over", group_id: "g1", actor: "inst", version: v, default_amount: 3_000 });
  ok(!over.ok && over.code === "overcommit", `amounts whose full group passes the weekly maximum are refused (4 x 3,000 > 10,000: ${over.code})`);
  const ovr = await call("setAmounts", { fund_id: "over", group_id: "g1", actor: "inst", version: v, overrides: [["s1", 5_000]] });
  ok(!ovr.ok && ovr.code === "overcommit", `so is an override that tips it over (5,000 + 3 x 2,500: ${ovr.code})`);
  const fenced = await call("setAmounts", { fund_id: "over", group_id: "g1", actor: "inst", version: v, default_amount: 3_000 }, { skipPrecheck: true });
  ok(!fenced.ok && fenced.code === "fenced", `and the batch's own fence refuses it with no precheck (${fenced.code})`);
  const fencedMgr = await call("setAmounts", { fund_id: "over", group_id: "g1", actor: "student-1", version: v, default_amount: 100 }, { skipPrecheck: true });
  ok(!fencedMgr.ok && fencedMgr.code === "fenced", `the fence also refuses a non-manager on its own (${fencedMgr.code})`);
  const fencedVer = await call("setAmounts", { fund_id: "over", group_id: "g1", actor: "inst", version: v + 7, default_amount: 100 }, { skipPrecheck: true });
  ok(!fencedVer.ok && fencedVer.code === "fenced", `and a stale version (${fencedVer.code})`);
  const seats = await call("setAmounts", { fund_id: "over", group_id: "g1", actor: "inst", version: v, default_amount: 0, overrides: [["a", 1], ["b", 1], ["c", 1], ["d", 1], ["e", 1]] });
  ok(!seats.ok && seats.code === "over_seats", `more funded members than seats is refused (${seats.code})`);
  const fits = await call("setAmounts", { fund_id: "over", group_id: "g1", actor: "inst", version: v, overrides: [["s1", 2_500]] });
  ok(fits.ok && fits.version === v + 1, `amounts that fit are taken, and the version moves (${JSON.stringify(fits)})`);
}
{
  // the seat ceiling at reserve time: at most `seats` members with a funded allowance in a week
  await setup("seats", { seats: 2, weeklyMax: 20_000, amount: 5_000 });
  const a = await reserve("seats", "s1", 1_000), b = await reserve("seats", "s2", 1_000), c = await reserve("seats", "s3", 1_000);
  ok(a.ok && b.ok && !c.ok && c.code === "over_seats", `a third member is refused when the group has 2 seats, though the weekly maximum has room (${c.code})`);
  const cf = await reserve("seats", "s3", 1_000, { opts: { skipPrecheck: true } });
  ok(!cf.ok && cf.code === "fenced", `and the fence refuses it with no precheck (${cf.code})`);
  ok((await rows("SELECT 1 FROM allowance WHERE fund_id = 'seats'")).length === 2, "no allowance row is left behind by the refused third member");
}
{
  // the fund's ceiling reached mid-week: last week's spending leaves less than this week's allowance
  await setup("tight", { ceiling: 3_000, memberMax: 2_000, weeklyMax: 2_000, seats: 1, amount: 2_000 });
  const a = await reserve("tight", "s1", 2_000);
  await call("settle", { fund_id: "tight", res_id: a.res_id, interval_idx: 0, cost: 2_000 });
  await call("release", { fund_id: "tight", res_id: a.res_id });
  await clock("tight", 7 * DAY);
  const b = await reserve("tight", "s1", 1_500, { gen: 2, until: T0 + 7 * DAY + 15 * 60_000 });
  ok(a.ok && !b.ok && b.code === "fund_ceiling", `a reservation past the fund's ceiling is refused, though the member's new week has room (${b.code})`);
  const bf = await reserve("tight", "s1", 1_500, { gen: 2, until: T0 + 7 * DAY + 15 * 60_000, opts: { skipPrecheck: true } });
  ok(!bf.ok && bf.code === "fenced", `the fence refuses it too (${bf.code})`);
  const c = await reserve("tight", "s1", 1_000, { gen: 2, until: T0 + 7 * DAY + 15 * 60_000 });
  ok(c.ok && (await one("SELECT spent + reserved AS t, ceiling FROM fund WHERE fund_id = 'tight'")).t === 3_000, "exactly up to the ceiling is allowed");
  ok((await balanced("tight")) === true, `tight: the books balance (${await balanced("tight")})`);
}

// ---- Money
{
  await setup("money", { amount: 5_000 });
  const r = await reserve("money", "s1", 1_000);
  const s1 = await call("settle", { fund_id: "money", res_id: r.res_id, interval_idx: 0, cost: 400 });
  const s2 = await call("settle", { fund_id: "money", res_id: r.res_id, interval_idx: 0, cost: 400 });
  const segs = await rows("SELECT * FROM segment WHERE fund_id = 'money'");
  const al = await one("SELECT spent, reserved FROM allowance WHERE fund_id = 'money' AND account = 's1'");
  ok(s1.ok && s1.charged === 400 && s2.ok && s2.duplicate && segs.length === 1 && al.spent === 400 && al.reserved === 600, `a segment written twice is one row, charged once (${segs.length}, spent ${al.spent}, reserved ${al.reserved})`);
  const other = await reserve("money", "s2", 100, { resource: `vm-money-s1-1` });
  const clash = await call("settle", { fund_id: "money", res_id: other.res_id, interval_idx: 0, cost: 10 });
  ok(other.ok && !clash.ok && clash.code === "segment_conflict", `a segment key already written under another reservation is refused, never answered as this one's (${clash.code})`);
  await call("release", { fund_id: "money", res_id: other.res_id });
  const sf = await call("settle", { fund_id: "money", res_id: r.res_id, interval_idx: 0, cost: 400 }, { skipPrecheck: true });
  ok(!sf.ok && sf.code === "duplicate" && (await rows("SELECT * FROM segment WHERE fund_id = 'money'")).length === 1, `with no precheck, the key itself refuses the second (${sf.code})`);
  // cost past what the reservation holds: the rest is the platform's
  const s3 = await call("settle", { fund_id: "money", res_id: r.res_id, interval_idx: 1, cost: 900 });
  const ov = await rows("SELECT amount, source FROM platform_overrun WHERE fund_id = 'money'");
  const al2 = await one("SELECT spent, reserved FROM allowance WHERE fund_id = 'money' AND account = 's1'");
  ok(s3.ok && s3.charged === 600 && s3.overrun === 300 && ov.length === 1 && ov[0].amount === 300 && al2.spent === 1_000 && al2.reserved === 0, `cost past the reservation is charged up to what it holds; the rest is a platform overrun (${JSON.stringify(s3)}, spent ${al2.spent})`);
  // a late meter reading after release: nothing is charged; it's all the platform's
  const rel = await call("release", { fund_id: "money", res_id: r.res_id });
  const late = await call("settle", { fund_id: "money", res_id: r.res_id, interval_idx: 2, cost: 50 });
  ok(rel.ok && rel.released === 0 && late.ok && late.charged === 0 && late.overrun === 50, `a reading landing after the release bills nothing past it (${JSON.stringify(late)})`);
  ok((await balanced("money")) === true, `money: the books balance (${await balanced("money")})`);
  // a provider credit after the week ends: to the fund, never the allowance
  await clock("money", 8 * DAY);
  const fBefore = await one("SELECT spent FROM fund WHERE fund_id = 'money'");
  const cr = await call("credit", { fund_id: "money", ref: "boot-refund-1", amount: 250 });
  const cr2 = await call("credit", { fund_id: "money", ref: "boot-refund-1", amount: 250 });
  const fAfter = await one("SELECT spent FROM fund WHERE fund_id = 'money'");
  const alAfter = await one("SELECT spent FROM allowance WHERE fund_id = 'money' AND account = 's1'");
  ok(cr.ok && cr2.ok && cr2.duplicate && fAfter.spent === fBefore.spent - 250 && alAfter.spent === 1_000, `a provider credit after the week ends goes to the fund once, and the old week's allowance is unchanged (fund ${fBefore.spent} -> ${fAfter.spent}, allowance ${alAfter.spent})`);
  const tooBig = await call("credit", { fund_id: "money", ref: "boot-refund-2", amount: 10_000 });
  ok(!tooBig.ok && tooBig.code === "credit_exceeds_spent", `a credit past what the fund has spent is refused (${tooBig.code})`);
  // a reconciliation's excess: an overrun row, no re-rating
  const rec = await call("recordOverrun", { fund_id: "money", ref: "balance-2026-11-23", amount: 70 });
  const rec2 = await call("recordOverrun", { fund_id: "money", ref: "balance-2026-11-23", amount: 70 });
  const fRec = await one("SELECT spent FROM fund WHERE fund_id = 'money'");
  ok(rec.ok && rec2.duplicate && fRec.spent === fAfter.spent && (await rows("SELECT 1 FROM platform_overrun WHERE fund_id = 'money' AND source = 'reconcile'")).length === 1, "a reconciliation's excess is one overrun row, and nothing settled is re-rated");
  ok((await balanced("money")) === true, `money, after the credit: the books balance (${await balanced("money")})`);
}
{
  // closing months: invoiced on the cumulative net, never past the ceiling, and an overrun is never on it
  await setup("close", { ceiling: 3_000, memberMax: 3_000, weeklyMax: 3_000, seats: 1, amount: 3_000 });
  const m1 = T0, m2 = startOfNextMonth(m1), m3 = startOfNextMonth(m2), m4 = startOfNextMonth(m3);
  // month 1: 3,000 charged, plus 200 past the reservation (the platform's)
  await clock("close", m1 - T0);
  const r1 = await reserve("close", "s1", 3_000, { until: m1 + 15 * 60_000 });
  await call("settle", { fund_id: "close", res_id: r1.res_id, interval_idx: 0, cost: 3_200 });
  await call("release", { fund_id: "close", res_id: r1.res_id });
  const open = await call("closeMonth", { fund_id: "close", month: ym(m1) });
  ok(!open.ok && open.code === "month_open", `the current month can't be closed (${open.code})`);
  // month 2: the provider credits all 3,000 back
  await clock("close", m2 - T0);
  await call("credit", { fund_id: "close", ref: "refund", amount: 3_000 });
  // month 3: 3,000 charged again
  await clock("close", m3 - T0);
  const r3 = await reserve("close", "s1", 3_000, { gen: 2, until: m3 + 15 * 60_000 });
  await call("settle", { fund_id: "close", res_id: r3.res_id, interval_idx: 0, cost: 3_000 });
  await call("release", { fund_id: "close", res_id: r3.res_id });
  await clock("close", m4 - T0);
  const early = await call("closeMonth", { fund_id: "close", month: ym(m3) });
  ok(!early.ok && early.code === "earlier_month_open", `months close in order: a month with an earlier open month is refused (${early.code})`);
  const c1 = await call("closeMonth", { fund_id: "close", month: ym(m1) });
  const c1b = await call("closeMonth", { fund_id: "close", month: ym(m1) });
  const c2 = await call("closeMonth", { fund_id: "close", month: ym(m2) });
  const c3 = await call("closeMonth", { fund_id: "close", month: ym(m3) });
  const total = (await one("SELECT sum(invoiced_total) AS s FROM month_close WHERE fund_id = 'close'")).s;
  const monthOver = await one("SELECT amount FROM platform_overrun WHERE fund_id = 'close' AND source = 'month'");
  ok(c1.ok && c1.invoiced_total === 3_000 && c1b.duplicate && c1b.invoiced_total === 3_000 && (await rows("SELECT 1 FROM month_close WHERE fund_id = 'close'")).length === 3, `closing a month twice is one row; month 1 invoices only what was charged (3,000), not the 200 overrun (${JSON.stringify(c1)})`);
  const settleOver = await one("SELECT amount FROM platform_overrun WHERE fund_id = 'close' AND source = 'settle'");
  ok(c2.ok && c2.invoiced_total === 0 && c2.credit_carry === 3_000 && c3.ok && c3.charged === 3_000 && c3.invoiced_total === 0 && c3.credit_carry === 0 && total === 3_000 && !monthOver && settleOver?.amount === 200,
    `invoiced on the net: months 1, 2 and 3 invoice 3,000, 0 and 0; month 2's credit is carried (3,000) and month 3's usage uses it up; no month overrun, only the 200 past the reservation (${JSON.stringify([c2, c3])}, total ${total})`);
  ok((await balanced("close")) === true, `close: the books balance (${await balanced("close")})`);
}

{
  // a credit larger than its month's usage, then more usage: the carry is used before anything is invoiced
  await setup("carry", { ceiling: 5_000, memberMax: 3_000, weeklyMax: 3_000, seats: 1, amount: 3_000 });
  const m1 = T0, m2 = startOfNextMonth(m1), m3 = startOfNextMonth(m2), m4 = startOfNextMonth(m3);
  await charge("carry", m1, 1, 2_000);
  await charge("carry", m2, 2, 300);
  await call("credit", { fund_id: "carry", ref: "refund", amount: 1_000 });
  await charge("carry", m3, 3, 1_000);
  await clock("carry", m4 - T0);
  const [c1, c2, c3] = [await call("closeMonth", { fund_id: "carry", month: ym(m1) }), await call("closeMonth", { fund_id: "carry", month: ym(m2) }), await call("closeMonth", { fund_id: "carry", month: ym(m3) })];
  ok(c1.invoiced_total === 2_000 && c2.invoiced_total === 0 && c2.credit_carry === 700 && c3.invoiced_total === 300 && c3.credit_carry === 0, `a month whose credit passes its usage invoices nothing and carries 700; the next month's 1,000 invoices only 300 (${[c1, c2, c3].map((c) => `${c.invoiced_total}/${c.credit_carry}`)})`);
  // a closed month takes no new segment or credit
  await clock("carry", m2 - T0);
  const r = await reserve("carry", "s1", 100, { gen: 9, until: m2 + 15 * 60_000 });
  const late = await call("settle", { fund_id: "carry", res_id: r.res_id, interval_idx: 0, cost: 50 });
  const lateF = await call("settle", { fund_id: "carry", res_id: r.res_id, interval_idx: 0, cost: 50 }, { skipPrecheck: true });
  const lateC = await call("credit", { fund_id: "carry", ref: "late", amount: 10 });
  const lateCF = await call("credit", { fund_id: "carry", ref: "late", amount: 10 }, { skipPrecheck: true });
  ok(!late.ok && late.code === "month_closed" && !lateF.ok && lateF.code === "fenced" && !lateC.ok && lateC.code === "month_closed" && !lateCF.ok && lateCF.code === "fenced", `a settlement or credit written in a closed month is refused, by the precheck and by the fence alone (${late.code}, ${lateF.code}, ${lateC.code}, ${lateCF.code})`);
  await call("release", { fund_id: "carry", res_id: r.res_id });
  ok((await balanced("carry")) === true, `carry: the books balance (${await balanced("carry")})`);

  // a credit with no later usage: the carry stays, for the credit note
  await setup("carry2", { ceiling: 5_000, memberMax: 3_000, weeklyMax: 3_000, seats: 1, amount: 3_000 });
  const n2 = startOfNextMonth(T0), n3 = startOfNextMonth(n2);
  await charge("carry2", T0, 1, 2_000);
  await clock("carry2", n2 - T0);
  await call("credit", { fund_id: "carry2", ref: "refund", amount: 500 });
  await clock("carry2", n3 - T0);
  await call("closeMonth", { fund_id: "carry2", month: ym(T0) });
  await call("closeMonth", { fund_id: "carry2", month: ym(n2) });
  const cc = await call("creditCarry", { fund_id: "carry2" });
  ok(cc.ok && cc.month === ym(n2) && cc.credit_carry === 500 && cc.fund_ended === false, `a credit with no later usage stays as carry, exposed for the credit note (${JSON.stringify(cc)})`);

  // net usage past the ceiling (only possible from a row written outside the ledger): a real month overrun
  await setup("overmonth", { ceiling: 1_000, memberMax: 1_000, weeklyMax: 1_000, seats: 1, amount: 1_000 });
  const om = await charge("overmonth", T0, 1, 1_000);
  await db.prepare("INSERT INTO segment (resource_id, resource_gen, interval_idx, res_id, fund_id, cost, charged, month, at) VALUES ('outside', 1, 0, ?, 'overmonth', 500, 500, ?, ?)").bind(om.res_id, ym(T0), T0).run();
  await clock("overmonth", startOfNextMonth(T0) - T0);
  const oc = await call("closeMonth", { fund_id: "overmonth", month: ym(T0) });
  const oo = await one("SELECT amount FROM platform_overrun WHERE fund_id = 'overmonth' AND source = 'month'");
  ok(oc.ok && oc.net_to_date === 1_500 && oc.invoiced_total === 1_000 && oo?.amount === 500, `net usage past the ceiling invoices the ceiling, and the excess is a month overrun (${JSON.stringify(oc)}, overrun ${oo?.amount})`);
}
{
  // races between two objects bound to one fund (what one object per fund prevents, and the fences must catch anyway)
  await setup("race");
  const M = ym(T0), n1 = startOfNextMonth(T0), n2 = startOfNextMonth(n1), n3 = startOfNextMonth(n2);
  const r = await reserve("race", "s1", 1_000);
  await call("settle", { fund_id: "race", res_id: r.res_id, interval_idx: 0, cost: 100 });
  // a settle committing while a close of its month has read its sums: the close aborts, nothing is lost
  await clock("race", n1 - T0);
  await call("testClock", 0, {}, "race-b");
  await call("testGate", "close_after_reads", {}, "race");
  const closing = call("closeMonth", { fund_id: "race", month: M });
  const p1 = await parked("race", "close_after_reads");
  const s1 = await call("settle", { fund_id: "race", res_id: r.res_id, interval_idx: 1, cost: 50 }, {}, "race-b");
  await call("testRelease", "close_after_reads", {}, "race");
  const c1 = await closing;
  const again = await call("closeMonth", { fund_id: "race", month: M });
  ok(p1 && s1.ok && !c1.ok && c1.code === "fenced" && again.ok && again.charged === 150, `a settlement landing between a close's reads and its commit aborts the close; closed again, the month has it (${c1.code}, then charged ${again.charged})`);
  // a close committing while a settle of that month has read: the settle aborts, the closed month gains nothing
  await call("testClock", n1 - T0, {}, "race-b");
  await clock("race", n2 - T0);
  await call("testGate", "settle_after_reads", {}, "race-b");
  const settling = call("settle", { fund_id: "race", res_id: r.res_id, interval_idx: 2, cost: 30 }, {}, "race-b");
  const p2 = await parked("race-b", "settle_after_reads");
  const c2 = await call("closeMonth", { fund_id: "race", month: ym(n1) });
  await call("testRelease", "settle_after_reads", {}, "race-b");
  const s2 = await settling;
  const seg2 = await one("SELECT count(*) AS n FROM segment WHERE res_id = ? AND interval_idx = 2", r.res_id);
  ok(p2 && c2.ok && !s2.ok && s2.code === "fenced" && seg2.n === 0, `a close landing between a settlement's reads and its commit aborts the settlement (${s2.code}; segment rows ${seg2.n})`);
  // the same for a credit
  await call("testClock", n2 - T0, {}, "race-b");
  await clock("race", n3 - T0);
  await call("testGate", "credit_after_reads", {}, "race-b");
  const crediting = call("credit", { fund_id: "race", ref: "late-refund", amount: 10 }, {}, "race-b");
  const p3 = await parked("race-b", "credit_after_reads");
  const c3 = await call("closeMonth", { fund_id: "race", month: ym(n2) });
  await call("testRelease", "credit_after_reads", {}, "race-b");
  const cr = await crediting;
  ok(p3 && c3.ok && !cr.ok && cr.code === "fenced" && (await rows("SELECT 1 FROM credit WHERE fund_id = 'race'")).length === 0, `and a close landing inside a credit aborts the credit (${cr.code})`);
  await call("release", { fund_id: "race", res_id: r.res_id });
  ok((await balanced("race")) === true, `race: the books balance (${await balanced("race")})`);
  // a credit committing while a close of its month has read its sums: the close aborts, the credit is kept
  await setup("race2");
  const q = await reserve("race2", "s1", 1_000);
  await call("settle", { fund_id: "race2", res_id: q.res_id, interval_idx: 0, cost: 100 });
  await clock("race2", n1 - T0);
  await call("testClock", 0, {}, "race2-b");
  await call("testGate", "close_after_reads", {}, "race2");
  const closing2 = call("closeMonth", { fund_id: "race2", month: M });
  const p4 = await parked("race2", "close_after_reads");
  const cr2 = await call("credit", { fund_id: "race2", ref: "refund", amount: 30 }, {}, "race2-b");
  await call("testRelease", "close_after_reads", {}, "race2");
  const cl2 = await closing2;
  const again2 = await call("closeMonth", { fund_id: "race2", month: M });
  ok(p4 && cr2.ok && !cl2.ok && cl2.code === "fenced" && again2.ok && again2.credited === 30 && again2.charged === 100, `a credit landing between a close's reads and its commit aborts the close; closed again, the month has it (${cl2.code}, then credited ${again2.credited})`);
  await call("release", { fund_id: "race2", res_id: q.res_id });
  ok((await balanced("race2")) === true, `race2: the books balance (${await balanced("race2")})`);
}
{
  // lifetime totals: every total a close reads is exact, and none passes LIFETIME_MAX (2^53 - 1)
  const MAX = 9_007_199_254_740_991n;
  /**
   * Writes n settled-and-closed segments (and, if credits, a credit for each) straight into the tables, outside the
   * ledger, each amount <= 10^12 and in its own group and week bound: amountSql gives row i's amount, monthSql its month.
   */
  const seed = async (fund, n, amountSql, monthSql, credits) => {
    const ct = `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${n - 1}) `;
    for (const sql of [
      ct + `INSERT INTO fund_group (fund_id, group_id, manager, weekly_max, seat_ceiling, tz, default_amount) SELECT '${fund}', 'z' || i, 'inst', ${amountSql}, 1, 'UTC', ${amountSql} FROM n`,
      ct + `INSERT INTO allowance (fund_id, group_id, account, week, ceiling, spent, reserved, generation) SELECT '${fund}', 'z' || i, 'member', '2026-W04', ${amountSql}, ${amountSql}, 0, 1 FROM n`,
      ct + `INSERT INTO reservation (res_id, fund_id, group_id, account, week, resource_id, resource_gen, held, authorized_until, fund_gen, allowance_gen, renewals, save_window, state, created) SELECT '${fund}-r' || i, '${fund}', 'z' || i, 'member', '2026-W04', '${fund}-vm-' || i, 1, 0, 1790000000000, 1, 1, 0, 0, 'closed', 1760000000000 FROM n`,
      ct + `INSERT INTO segment (resource_id, resource_gen, interval_idx, res_id, fund_id, cost, charged, month, at) SELECT '${fund}-vm-' || i, 1, 0, '${fund}-r' || i, '${fund}', ${amountSql}, ${amountSql}, ${monthSql}, 1760000000000 FROM n`,
      ...(credits ? [ct + `INSERT INTO credit (fund_id, ref, amount, month, at) SELECT '${fund}', 'refund-' || i, ${credits}, '2026-01', 1760000000000 FROM n WHERE (${credits}) > 0`] : []),
    ]) await db.prepare(sql).run();
  };
  const exact = async (fund) => db.prepare("SELECT CAST((SELECT sum(charged) FROM segment WHERE fund_id = ?1) AS TEXT) AS charges, CAST((SELECT sum(amount) FROM credit WHERE fund_id = ?1) AS TEXT) AS credits").bind(fund).first();
  const made = (fund) => call("createFund", { fund_id: fund, currency: "GBP", ceiling: 1_000_000_000_000, starts_at: Date.UTC(2020, 0, 1), ends_at: Date.UTC(2030, 0, 1), per_member_weekly_max: 1_000_000_000_000, markup_bp: 0 });

  // past the bound (an audit's fixture): 9,008 settled and refunded segments in January, each <= 10^12, summing to
  // 2^53 both ways, and February's one-cent charge; the exact net is 1 cent. Read as numbers, January's totals round
  // and February would close with a net of 0; the close refuses instead, and records nothing.
  await made("lifetime-z10");
  const amt = "CASE WHEN i = 9008 THEN 1 ELSE min(1000000000000, 9007199254740992 - i * 1000000000000) END";
  await seed("lifetime-z10", 9009, amt, "CASE WHEN i = 9008 THEN '2026-02' ELSE '2026-01' END", `CASE WHEN i = 9008 THEN 0 ELSE ${amt} END`);
  const z = await exact("lifetime-z10");
  const zJan = await call("closeMonth", { fund_id: "lifetime-z10", month: "2026-01" });
  const zFeb = await call("closeMonth", { fund_id: "lifetime-z10", month: "2026-02" });
  const zRows = await rows("SELECT month FROM month_close WHERE fund_id = 'lifetime-z10'");
  ok(BigInt(z.charges) - BigInt(z.credits) === 1n && BigInt(z.credits) === MAX + 1n && !zJan.ok && zJan.code === "lifetime_max" && !zFeb.ok && zFeb.code === "earlier_month_open" && zRows.length === 0,
    `a total past 2^53 - 1 (charges ${z.charges}, credits ${z.credits}, exact net 1) is refused at the close, not rounded, and nothing is recorded (${JSON.stringify([zJan, zFeb])}, ${zRows.length} rows)`);

  // at the bound, exactly: January's charges are 2^53 - 1 and its credits 2^53 - 2; the close is exact, net 1
  await made("lifetime-edge");
  await seed("lifetime-edge", 9008, "CASE WHEN i = 9007 THEN 199254740991 ELSE 1000000000000 END", "'2026-01'", null);
  await db.prepare("WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 9007) INSERT INTO credit (fund_id, ref, amount, month, at) SELECT 'lifetime-edge', 'refund-' || i, CASE WHEN i = 9007 THEN 199254740990 ELSE 1000000000000 END, '2026-01', 1760000000000 FROM n").run();
  await db.prepare("UPDATE fund SET spent = 10 WHERE fund_id = 'lifetime-edge'").run();
  const e = await exact("lifetime-edge");
  const eJan = await call("closeMonth", { fund_id: "lifetime-edge", month: "2026-01" });
  const eRow = await db.prepare("SELECT CAST(charged AS TEXT) AS c, CAST(credited AS TEXT) AS cr, net_to_date, invoiced_total FROM month_close WHERE fund_id = 'lifetime-edge'").first();
  ok(BigInt(e.charges) === MAX && eJan.ok && eJan.charged === Number.MAX_SAFE_INTEGER && eJan.credited === Number.MAX_SAFE_INTEGER - 1 && eJan.net_to_date === 1 && eJan.invoiced_total === 1 && eRow?.c === MAX.toString() && eRow?.cr === (MAX - 1n).toString() && eRow.net_to_date === 1,
    `totals at 2^53 - 1 close exactly: charged ${eJan.charged}, credited ${eJan.credited}, net 1, invoiced 1 (${JSON.stringify(eJan)}; recorded ${JSON.stringify(eRow)})`);

  // the writes keep a fund within it: a credit that would take lifetime credits past 2^53 - 1 is refused; one that
  // reaches it exactly is written
  const cPast = await call("credit", { fund_id: "lifetime-edge", ref: "past", amount: 2 });
  const cAt = await call("credit", { fund_id: "lifetime-edge", ref: "at", amount: 1 });
  const e2 = await exact("lifetime-edge");
  // (each write's replay at the bound is its duplicate, as below for the close, settle and overrun: a retry after a lost
  // reply is not refused)
  const cAgain = await call("credit", { fund_id: "lifetime-edge", ref: "at", amount: 1 });
  ok(cAgain.ok && cAgain.duplicate === true && (await exact("lifetime-edge")).credits === e2.credits, `a credit's replay at lifetime credits of 2^53 - 1 is its duplicate (${JSON.stringify(cAgain)})`);
  const eAgain = await call("closeMonth", { fund_id: "lifetime-edge", month: "2026-01" });
  ok(eAgain.ok && eAgain.duplicate === true && eAgain.net_to_date === 1 && eAgain.invoiced_total === 1, `a close's replay at totals of 2^53 - 1 is its duplicate (${JSON.stringify(eAgain)})`);
  ok(!cPast.ok && cPast.code === "lifetime_max" && cAt.ok && BigInt(e2.credits) === MAX, `a credit past lifetime credits of 2^53 - 1 is refused (${cPast.code}); one to exactly 2^53 - 1 is written (${e2.credits})`);
  // and, written past the precheck, the batch's own fence aborts it
  const cFenced = await call("credit", { fund_id: "lifetime-edge", ref: "fenced", amount: 1 }, { skipPrecheck: true });
  ok(!cFenced.ok && cFenced.code === "fenced" && !(await one("SELECT 1 AS x FROM credit WHERE fund_id = 'lifetime-edge' AND ref = 'fenced'")), `past the precheck, the lifetime fence aborts the credit (${cFenced.code})`);

  // a settle that would take lifetime charges past 2^53 - 1 is refused, and its reservation keeps what it holds
  await setup("lifetime-settle", { ceiling: 100_000, memberMax: 5_000, weeklyMax: 20_000, seats: 4, amount: 5_000 });
  await seed("lifetime-settle", 9008, "CASE WHEN i = 9007 THEN 199254739991 ELSE 1000000000000 END", "'2026-01'", null);
  const rs = await reserve("lifetime-settle", "s1", 2_000);
  const sPast = await call("settle", { fund_id: "lifetime-settle", res_id: rs.res_id, interval_idx: 0, cost: 1_001 });
  const sAt = await call("settle", { fund_id: "lifetime-settle", res_id: rs.res_id, interval_idx: 0, cost: 1_000 });
  const s2 = await exact("lifetime-settle");
  const sAgain = await call("settle", { fund_id: "lifetime-settle", res_id: rs.res_id, interval_idx: 0, cost: 1_000 });
  ok(sAgain.ok && sAgain.duplicate === true && sAgain.charged === 1_000 && (await exact("lifetime-settle")).charges === s2.charges, `a settle's replay at lifetime charges of 2^53 - 1 is its duplicate (${JSON.stringify(sAgain)})`);
  ok(rs.ok && !sPast.ok && sPast.code === "lifetime_max" && sAt.ok && sAt.charged === 1_000 && BigInt(s2.charges) === MAX, `a settle past lifetime charges of 2^53 - 1 is refused (${sPast.code}); one to exactly 2^53 - 1 is written (${s2.charges})`);
  // an overrun past it, from a reconciliation, likewise
  await db.prepare("INSERT INTO platform_overrun (fund_id, source, ref, amount, at) VALUES ('lifetime-settle', 'reconcile', 'seed', 9007199254740990, 1760000000000)").run();
  const oPast = await call("recordOverrun", { fund_id: "lifetime-settle", ref: "rec-past", amount: 2 });
  const oAt = await call("recordOverrun", { fund_id: "lifetime-settle", ref: "rec-at", amount: 1 });
  ok(!oPast.ok && oPast.code === "lifetime_max" && oAt.ok, `an overrun past lifetime overruns of 2^53 - 1 is refused (${oPast.code}); one to exactly 2^53 - 1 is written`);
  const oAgain = await call("recordOverrun", { fund_id: "lifetime-settle", ref: "rec-at", amount: 1 });
  const oRows = await rows("SELECT amount FROM platform_overrun WHERE fund_id = 'lifetime-settle' AND ref = 'rec-at'");
  ok(oAgain.ok && oAgain.duplicate === true && oRows.length === 1, `an overrun's replay at lifetime overruns of 2^53 - 1 is its duplicate, not refused (${JSON.stringify(oAgain)}; ${oRows.length} row)`);
  // and a settle past it, written past the precheck, is aborted by its batch's fence
  await db.prepare("DELETE FROM platform_overrun WHERE fund_id = 'lifetime-settle'").run();
  const sFenced = await call("settle", { fund_id: "lifetime-settle", res_id: rs.res_id, interval_idx: 1, cost: 1 }, { skipPrecheck: true });
  const s3 = await exact("lifetime-settle");
  ok(!sFenced.ok && sFenced.code === "fenced" && BigInt(s3.charges) === MAX, `past the precheck, the lifetime fence aborts the settle (${sFenced.code}); charges stay ${s3.charges}`);
  await call("release", { fund_id: "lifetime-settle", res_id: rs.res_id });

  // a close's month overrun is guarded by its batch's fence alone (the close reads only month-sourced overruns): with
  // reconciliation overruns at 2^53 - 2, a close whose overrun is 2 is aborted and records nothing; one whose overrun
  // is 1, reaching 2^53 - 1 exactly, is written
  for (const [fund, charged, want] of [["lifetime-over-past", 1_002, "past"], ["lifetime-over-at", 1_001, "at"]]) {
    await call("createFund", { fund_id: fund, currency: "GBP", ceiling: 1_000, starts_at: Date.UTC(2020, 0, 1), ends_at: Date.UTC(2030, 0, 1), per_member_weekly_max: 1_000, markup_bp: 0 });
    await seed(fund, 1, String(charged), "'2026-01'", null);
    await db.prepare("INSERT INTO platform_overrun (fund_id, source, ref, amount, at) VALUES (?, 'reconcile', 'seed', 9007199254740990, 1760000000000)").bind(fund).run();
    const c = await call("closeMonth", { fund_id: fund, month: "2026-01" });
    const closed = await rows("SELECT month FROM month_close WHERE fund_id = ?", fund);
    const over = await rows("SELECT amount FROM platform_overrun WHERE fund_id = ? AND source = 'month'", fund);
    const total = (await db.prepare("SELECT CAST(sum(amount) AS TEXT) AS t FROM platform_overrun WHERE fund_id = ?").bind(fund).first()).t;
    if (want === "past")
      ok(!c.ok && c.code === "fenced" && closed.length === 0 && over.length === 0 && BigInt(total) === MAX - 1n, `a close whose overrun takes lifetime overruns past 2^53 - 1 is aborted, recording no close and no overrun (${c.code}; ${closed.length} closes, ${over.length} overruns, total ${total})`);
    else {
      ok(c.ok && c.invoiced_total === 1_000 && closed.length === 1 && over.length === 1 && over[0].amount === 1 && BigInt(total) === MAX, `a close whose overrun reaches lifetime overruns of 2^53 - 1 exactly is written (${JSON.stringify(c)}; total ${total})`);
      const again = await call("closeMonth", { fund_id: fund, month: "2026-01" });
      const over2 = await rows("SELECT amount FROM platform_overrun WHERE fund_id = ? AND source = 'month'", fund);
      ok(again.ok && again.duplicate === true && again.invoiced_total === 1_000 && over2.length === 1, `that close's replay, at lifetime overruns of 2^53 - 1, is its duplicate (${JSON.stringify(again)})`);
    }
  }
  // an overrun's replay is found by its own source's key only: a month's overrun whose ref is the month does not make
  // a reconciliation with that ref a duplicate
  await made("overrun-sources");
  await db.prepare("INSERT INTO platform_overrun (fund_id, source, ref, amount, at) VALUES ('overrun-sources', 'month', '2026-01', 5, 1760000000000)").run();
  const oRec = await call("recordOverrun", { fund_id: "overrun-sources", ref: "2026-01", amount: 7 });
  const oSrc = await rows("SELECT source, amount FROM platform_overrun WHERE fund_id = 'overrun-sources' AND ref = '2026-01' ORDER BY source");
  ok(oRec.ok && oRec.duplicate === undefined && oSrc.length === 2 && oSrc[1].source === "reconcile" && oSrc[1].amount === 7, `a reconciliation whose ref is a month with a month overrun is written, not a duplicate (${JSON.stringify(oRec)}; ${JSON.stringify(oSrc)})`);
}

// ---- Concurrency
{
  // one member, two starts at once (two tabs): one reservation
  await setup("twotabs");
  const [a, b] = await Promise.all([reserve("twotabs", "s1", 500), reserve("twotabs", "s1", 500, { gen: 2 })]);
  ok([a, b].filter((r) => r.ok).length === 1 && [a, b].some((r) => !r.ok && r.code === "busy"), `two starts at once by one member: one is reserved, the other sees it (${a.code ?? "ok"}, ${b.code ?? "ok"})`);
  const fenced = await reserve("twotabs", "s1", 500, { gen: 3, opts: { skipPrecheck: true } });
  ok(!fenced.ok && fenced.code === "fenced", `the fence refuses a second live reservation on its own (${fenced.code})`);
  ok((await balanced("twotabs")) === true, `twotabs: the books balance (${await balanced("twotabs")})`);
}
{
  // 50 members at once against the group's weekly maximum (lowered by our admin after the amounts were set)
  await setup("fifty", { seats: 50, weeklyMax: 50_000, amount: 1_000, memberMax: 1_000 });
  await call("setGroup", { fund_id: "fifty", group_id: "g1", manager: "inst", weekly_max: 30_000, seat_ceiling: 50, tz: "Europe/London" });
  const res = await Promise.all(Array.from({ length: 50 }, (_, i) => reserve("fifty", `s${i}`, 100)));
  const n = res.filter((r) => r.ok).length;
  const wk = await one("SELECT count(*) AS n, sum(ceiling) AS c FROM allowance WHERE fund_id = 'fifty'");
  ok(n === 30 && wk.n === 30 && wk.c === 30_000 && res.filter((r) => !r.ok).every((r) => r.code === "group_weekly_max"), `50 members starting at once: exactly 30 fit the group's weekly maximum of 30,000 (${n} reserved, ${wk.n} allowances, ${wk.c})`);
  ok((await balanced("fifty")) === true, `fifty: the books balance (${await balanced("fifty")})`);
}
{
  // a start racing a budget decrease: the lower amount applies to the next money added
  await setup("decrease", { amount: 5_000 });
  const [r, dec] = await Promise.all([reserve("decrease", "s1", 3_000), call("setAmounts", { fund_id: "decrease", group_id: "g1", actor: "inst", version: 2, default_amount: 2_000 })]);
  const al = await one("SELECT ceiling, reserved FROM allowance WHERE fund_id = 'decrease' AND account = 's1'");
  const ren = r.ok ? await call("renew", { fund_id: "decrease", res_id: r.res_id, seq: 1, amount: 100, until: T0 + 30 * 60_000 }) : null;
  ok(dec.ok && al.ceiling === 2_000 && (!r.ok ? r.code === "allowance_ceiling" : al.reserved === 3_000 && !ren.ok && ren.code === "allowance_ceiling"), `a start racing a decrease: either refused at the new amount, or kept (not clawed back) with its next renewal refused (${r.code ?? "reserved"}, ceiling ${al.ceiling}, renewal ${ren?.code})`);
  ok((await balanced("decrease")) === true, `decrease: the books balance (${await balanced("decrease")})`);
}
{
  // a renewal racing a revocation, and the kill switch
  await setup("revoke");
  const r = await reserve("revoke", "s1", 500);
  const [ren, rev] = await Promise.all([call("renew", { fund_id: "revoke", res_id: r.res_id, seq: 1, amount: 100, until: T0 + 30 * 60_000 }), call("revokeMember", { fund_id: "revoke", group_id: "g1", account: "s1" })]);
  const next = await call("renew", { fund_id: "revoke", res_id: r.res_id, seq: ren.ok ? 2 : 1, amount: 100, until: T0 + 45 * 60_000 });
  ok(rev.ok && (ren.ok || ren.code === "stale_generation") && !next.ok && next.code === "stale_generation", `a renewal racing a revocation: whichever lands first, no renewal passes after it (${ren.code ?? "ok"}, then ${next.code})`);
  const nf = await call("renew", { fund_id: "revoke", res_id: r.res_id, seq: ren.ok ? 2 : 1, amount: 100, until: T0 + 45 * 60_000 }, { skipPrecheck: true });
  ok(!nf.ok && nf.code === "fenced", `the fence refuses it on its own (${nf.code})`);
  const again = await reserve("revoke", "s1", 100, { gen: 2 });
  ok(!again.ok, `a revoked member can't reserve again (${again.code})`);
  // restored by the manager: the allowance has room again, but the old reservation's generation is gone
  const ver = (await one("SELECT version FROM fund_group WHERE fund_id = 'revoke'")).version;
  const back = await call("setAmounts", { fund_id: "revoke", group_id: "g1", actor: "inst", version: ver, overrides: [["s1", 5_000]] });
  const seqNow = ren.ok ? 2 : 1;
  const old = await call("renew", { fund_id: "revoke", res_id: r.res_id, seq: seqNow, amount: 100, until: T0 + 45 * 60_000 });
  const oldF = await call("renew", { fund_id: "revoke", res_id: r.res_id, seq: seqNow, amount: 100, until: T0 + 45 * 60_000 }, { skipPrecheck: true });
  ok(back.ok && (await one("SELECT ceiling FROM allowance WHERE fund_id = 'revoke' AND account = 's1'")).ceiling === 5_000 && !old.ok && old.code === "stale_generation" && !oldF.ok && oldF.code === "fenced", `revoked and then restored, the member's old reservation still can't renew: its generation is gone (${old.code}, fence ${oldF.code})`);

  await setup("kill");
  const k = await reserve("kill", "s1", 500);
  const [kren, kk] = await Promise.all([call("renew", { fund_id: "kill", res_id: k.res_id, seq: 1, amount: 100, until: T0 + 30 * 60_000 }), call("kill", { fund_id: "kill" })]);
  const after = await call("renew", { fund_id: "kill", res_id: k.res_id, seq: kren.ok ? 2 : 1, amount: 100, until: T0 + 45 * 60_000 });
  const fresh = await reserve("kill", "s2", 100);
  const afterF = await call("renew", { fund_id: "kill", res_id: k.res_id, seq: kren.ok ? 2 : 1, amount: 100, until: T0 + 45 * 60_000 }, { skipPrecheck: true });
  const freshF = await reserve("kill", "s2", 100, { opts: { skipPrecheck: true } });
  ok(kk.ok && !after.ok && after.code === "fund_disabled" && !fresh.ok && fresh.code === "fund_disabled", `after the kill switch, no renewal and no new reservation (${after.code}, ${fresh.code})`);
  ok(!afterF.ok && afterF.code === "fenced" && !freshF.ok && freshF.code === "fenced", `and the fences refuse both on their own (${afterF.code}, ${freshF.code})`);
  const ks = await call("settle", { fund_id: "kill", res_id: k.res_id, interval_idx: 0, cost: 300 });
  const kr = await call("release", { fund_id: "kill", res_id: k.res_id });
  ok(ks.ok && kr.ok, "settlement and release still run after the kill switch");
  ok((await balanced("revoke")) === true && (await balanced("kill")) === true, "revoke and kill: the books balance");
}
{
  // two provisioner instances renewing the same interval at once: one renewal
  await setup("twoprov");
  const r = await reserve("twoprov", "s1", 500);
  const [a, b] = await Promise.all([1, 2].map(() => call("renew", { fund_id: "twoprov", res_id: r.res_id, seq: 1, amount: 200, until: T0 + 30 * 60_000 })));
  const held = (await one("SELECT held FROM reservation WHERE res_id = ?", r.res_id)).held;
  ok([a, b].filter((x) => x.ok).length === 1 && [a, b].some((x) => !x.ok && x.code === "stale_renewal") && held === 700, `two instances renewing the same interval: one renewal, held once (${a.code ?? "ok"}, ${b.code ?? "ok"}, held ${held})`);
  const sf = await call("renew", { fund_id: "twoprov", res_id: r.res_id, seq: 1, amount: 200, until: T0 + 31 * 60_000 }, { skipPrecheck: true });
  ok(!sf.ok && sf.code === "fenced", `the fence refuses a repeated renewal number on its own (${sf.code})`);
  // two settlements of one interval at once
  const [s1, s2] = await Promise.all([1, 2].map(() => call("settle", { fund_id: "twoprov", res_id: r.res_id, interval_idx: 0, cost: 300 })));
  ok(s1.ok && s2.ok && [s1, s2].filter((x) => x.duplicate).length === 1 && (await rows("SELECT 1 FROM segment WHERE res_id = ?", r.res_id)).length === 1, "two settlements of one interval at once: one segment");
  ok((await balanced("twoprov")) === true, `twoprov: the books balance (${await balanced("twoprov")})`);
}

// ---- the group's caps hold for the week, on every write that can change either side
{
  // a zero override (a member revoked, or any account at 0) fills no seat: the default can't rise past the weekly maximum
  await setup("gc1", { seats: 4, weeklyMax: 10_000, amount: 2_500 });
  for (const m of ["s1", "s2", "s3", "s4"]) await reserve("gc1", m, 100);
  const v1 = (await one("SELECT version FROM fund_group WHERE fund_id = 'gc1'")).version;
  const z = await call("setAmounts", { fund_id: "gc1", group_id: "g1", actor: "inst", version: v1, default_amount: 3_000, overrides: [["s5", 0]] });
  const zF = await call("setAmounts", { fund_id: "gc1", group_id: "g1", actor: "inst", version: v1, default_amount: 3_000, overrides: [["s5", 0]] }, { skipPrecheck: true });
  await call("revokeMember", { fund_id: "gc1", group_id: "g1", account: "s4" });
  const rv = await call("setAmounts", { fund_id: "gc1", group_id: "g1", actor: "inst", version: v1, default_amount: 3_000 });
  const rvF = await call("setAmounts", { fund_id: "gc1", group_id: "g1", actor: "inst", version: v1, default_amount: 3_000 }, { skipPrecheck: true });
  ok(!z.ok && z.code === "overcommit" && !zF.ok && zF.code === "fenced" && !rv.ok && rv.code === "overcommit" && !rvF.ok && rvF.code === "fenced", `a zero override, or a revoked member's 0, frees no budget for the default to rise past the weekly maximum (${z.code}, ${zF.code}, ${rv.code}, ${rvF.code})`);
  ok((await balanced("gc1")) === true, `gc1: the books balance (${await balanced("gc1")})`);

  // restoring a revoked member into a week whose seats are taken: refused on this week's allowances as written
  await setup("gc2", { seats: 2, weeklyMax: 20_000, amount: 5_000 });
  await reserve("gc2", "s1", 100);
  await reserve("gc2", "s2", 100);
  await call("revokeMember", { fund_id: "gc2", group_id: "g1", account: "s1" });
  const s3 = await reserve("gc2", "s3", 100);
  const v2 = (await one("SELECT version FROM fund_group WHERE fund_id = 'gc2'")).version;
  const back = await call("setAmounts", { fund_id: "gc2", group_id: "g1", actor: "inst", version: v2, overrides: [["s1", 5_000]] });
  const backF = await call("setAmounts", { fund_id: "gc2", group_id: "g1", actor: "inst", version: v2, overrides: [["s1", 5_000]] }, { skipPrecheck: true });
  ok(s3.ok && !back.ok && back.code === "over_seats" && !backF.ok && backF.code === "fenced", `restoring a revoked member when the week's seats are taken is refused, by the precheck and by the fence on the written allowances (${back.code}, ${backF.code})`);
  ok((await balanced("gc2")) === true, `gc2: the books balance (${await balanced("gc2")})`);

  // our admin lowering the weekly maximum below what this week already has: refused (no claw-back; retry next week)
  await setup("gc3", { seats: 4, weeklyMax: 10_000, amount: 2_500 });
  const held = [];
  for (const m of ["s1", "s2", "s3", "s4"]) held.push(await reserve("gc3", m, 100));
  const low = await call("setGroup", { fund_id: "gc3", group_id: "g1", manager: "inst", weekly_max: 5_000, seat_ceiling: 4, tz: "Europe/London" });
  const lowF = await call("setGroup", { fund_id: "gc3", group_id: "g1", manager: "inst", weekly_max: 5_000, seat_ceiling: 4, tz: "Europe/London" }, { skipPrecheck: true });
  const fewer = await call("setGroup", { fund_id: "gc3", group_id: "g1", manager: "inst", weekly_max: 10_000, seat_ceiling: 3, tz: "Europe/London" });
  const exact = await call("setGroup", { fund_id: "gc3", group_id: "g1", manager: "inst", weekly_max: 10_000, seat_ceiling: 4, tz: "Europe/London" });
  ok(!low.ok && low.code === "group_cap_below_allocated" && !lowF.ok && lowF.code === "fenced" && !fewer.ok && fewer.code === "group_cap_below_allocated" && exact.ok, `a weekly maximum or seat ceiling below this week's allocation is refused; one exactly at it is taken (${low.code}, ${lowF.code}, ${fewer.code}, ${exact.ok})`);
  // a cap lowered behind the ledger's back (a direct write): renewals refuse past the current group row
  await db.prepare("UPDATE fund_group SET weekly_max = 450 WHERE fund_id = 'gc3'").run();
  const past = await call("renew", { fund_id: "gc3", res_id: held[0].res_id, seq: 1, amount: 100, until: T0 + 30 * 60_000 });
  const pastF = await call("renew", { fund_id: "gc3", res_id: held[0].res_id, seq: 1, amount: 100, until: T0 + 30 * 60_000 }, { skipPrecheck: true });
  const pastS = await call("saveWindow", { fund_id: "gc3", res_id: held[1].res_id, amount: 100, until: T0 + 16 * 60_000 }, { skipPrecheck: true });
  await db.prepare("UPDATE fund_group SET weekly_max = 10000 WHERE fund_id = 'gc3'").run();
  ok(!past.ok && past.code === "group_weekly_max" && !pastF.ok && pastF.code === "fenced" && !pastS.ok && pastS.code === "fenced", `a renewal or save window past the group's current weekly maximum is refused, by the precheck and by the fence (${past.code}, ${pastF.code}, ${pastS.code})`);
  ok((await balanced("gc3")) === true, `gc3: the books balance (${await balanced("gc3")})`);
  // the manager is never a member: our admin can't make a funded member the manager, and a member made manager
  // behind the ledger's back can't renew
  await setup("gc4", { seats: 2, weeklyMax: 10_000, amount: 5_000 });
  const m1 = await reserve("gc4", "s1", 100);
  const mg = await call("setGroup", { fund_id: "gc4", group_id: "g1", manager: "s1", weekly_max: 10_000, seat_ceiling: 2, tz: "Europe/London" });
  const mgF = await call("setGroup", { fund_id: "gc4", group_id: "g1", manager: "s1", weekly_max: 10_000, seat_ceiling: 2, tz: "Europe/London" }, { skipPrecheck: true });
  await db.prepare("UPDATE fund_group SET manager = 's1' WHERE fund_id = 'gc4'").run();
  const mr = await call("renew", { fund_id: "gc4", res_id: m1.res_id, seq: 1, amount: 100, until: T0 + 30 * 60_000 });
  const mrF = await call("renew", { fund_id: "gc4", res_id: m1.res_id, seq: 1, amount: 100, until: T0 + 30 * 60_000 }, { skipPrecheck: true });
  await db.prepare("UPDATE fund_group SET manager = 'inst' WHERE fund_id = 'gc4'").run();
  ok(!mg.ok && mg.code === "manager_is_member" && !mgF.ok && mgF.code === "fenced" && !mr.ok && mr.code === "manager_not_member" && !mrF.ok && mrF.code === "fenced", `a funded member can't be made the manager, and a manager can't renew a member's reservation (${mg.code}, ${mgF.code}, ${mr.code}, ${mrF.code})`);
  ok((await balanced("gc4")) === true, `gc4: the books balance (${await balanced("gc4")})`);
  // a cap lowered once an earlier week is over: taken, and that week's higher allocation isn't held to the new cap
  await setup("gc5", { seats: 4, weeklyMax: 10_000, amount: 2_500 });
  const w1 = await reserve("gc5", "s1", 100);
  await call("release", { fund_id: "gc5", res_id: w1.res_id });
  await clock("gc5", 7 * DAY);
  const later = await call("setGroup", { fund_id: "gc5", group_id: "g1", manager: "inst", weekly_max: 1_000, seat_ceiling: 4, tz: "Europe/London" });
  ok(later.ok && (await balanced("gc5")) === true, `a cap lowered in a later week is taken, and the books still balance with the earlier week's higher allocation (${later.code ?? "ok"}, ${await balanced("gc5")})`);
}

// ---- the reservation's life: weeks, the fund's end, the save window, uncertainty, the object's own fund
{
  await setup("life", { amount: 5_000, tz: "Europe/London" });
  const r = await reserve("life", "s1", 500);
  // a new week: the reservation renews no more, keeps its money until released, and the member reserves on the new week
  const nextMonday = (() => { const d = new Date(T0); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7), 12); })();
  await clock("life", nextMonday - T0);
  const wkF = await call("renew", { fund_id: "life", res_id: r.res_id, seq: 1, amount: 100, until: nextMonday + 30 * 60_000 }, { skipPrecheck: true });
  ok(!wkF.ok && wkF.code === "fenced", `with no precheck, the fence refuses a renewal into a new week (${wkF.code})`);
  const wk = await call("renew", { fund_id: "life", res_id: r.res_id, seq: 1, amount: 100, until: nextMonday + 30 * 60_000 });
  const st1 = (await one("SELECT state, held FROM reservation WHERE res_id = ?", r.res_id));
  const r2 = await reserve("life", "s1", 400, { gen: 2, until: nextMonday + 15 * 60_000 });
  ok(!wk.ok && wk.code === "week_ended" && st1.state === "ended" && st1.held === 500 && r2.ok && r2.week !== r.week, `the week boundary: the old reservation ends but keeps its money; the next draws on the new week (${wk.code}, ${r.week} -> ${r2.week})`);
  // the fund's end
  const past = await call("renew", { fund_id: "life", res_id: r2.res_id, seq: 1, amount: 100, until: ENDS + 1 });
  ok(!past.ok && past.code === "past_fund_end", `no renewal past the fund's end (${past.code})`);
  // the save window: once, bounded, and the end of renewals
  const tooLong = await call("saveWindow", { fund_id: "life", res_id: r2.res_id, amount: 100, until: nextMonday + 15 * 60_000 + 5 * 60_000 + 1 });
  const save = await call("saveWindow", { fund_id: "life", res_id: r2.res_id, amount: 100, until: nextMonday + 20 * 60_000 });
  const save2 = await call("saveWindow", { fund_id: "life", res_id: r2.res_id, amount: 100, until: nextMonday + 21 * 60_000 });
  const renAfter = await call("renew", { fund_id: "life", res_id: r2.res_id, seq: 1, amount: 100, until: nextMonday + 25 * 60_000 });
  const saveF = await call("saveWindow", { fund_id: "life", res_id: r2.res_id, amount: 100, until: nextMonday + 21 * 60_000 }, { skipPrecheck: true });
  ok(!tooLong.ok && tooLong.code === "save_window_too_long" && save.ok && !save2.ok && save2.code === "save_window_used" && !renAfter.ok && renAfter.code === "not_active" && !saveF.ok && saveF.code === "fenced", `the save window: at most 5 minutes, once per run, and no renewal after it (${tooLong.code}, ${save2.code}, ${renAfter.code}, fence ${saveF.code})`);
  // uncertain: money stays held until inventory answers
  await call("markUncertain", { fund_id: "life", res_id: r2.res_id });
  const relU = await call("release", { fund_id: "life", res_id: r2.res_id });
  const relUF = await call("release", { fund_id: "life", res_id: r2.res_id }, { skipPrecheck: true });
  const busy = await reserve("life", "s1", 100, { gen: 3, until: nextMonday + 15 * 60_000 });
  await call("resolveUncertain", { fund_id: "life", res_id: r2.res_id });
  const relOk = await call("release", { fund_id: "life", res_id: r2.res_id });
  ok(!relU.ok && relU.code === "uncertain" && !relUF.ok && relUF.code === "fenced" && !busy.ok && busy.code === "busy" && relOk.ok && relOk.released === 500, `an uncertain reservation is never released and blocks new starts; after inventory answers, its money comes back (${relU.code}, ${relUF.code}, ${busy.code}, released ${relOk.released})`);
  // the same run in a new week: its save window was taken, under its earlier reservation
  await clock("life", nextMonday + 7 * DAY - T0);
  const r3 = await reserve("life", "s1", 300, { gen: 2, until: nextMonday + 7 * DAY + 15 * 60_000 });
  const save3 = await call("saveWindow", { fund_id: "life", res_id: r3.res_id, amount: 100, until: nextMonday + 7 * DAY + 20 * 60_000 });
  const save3F = await call("saveWindow", { fund_id: "life", res_id: r3.res_id, amount: 100, until: nextMonday + 7 * DAY + 20 * 60_000 }, { skipPrecheck: true });
  ok(r3.ok && !save3.ok && save3.code === "save_window_used" && !save3F.ok && save3F.code === "fenced", `a run's one save window holds across weeks: a new week's reservation for the same run can't take a second (${save3.code}, ${save3F.code})`);
  await call("release", { fund_id: "life", res_id: r3.res_id });
  // one object per fund
  const wrong = await call("inspect", { fund_id: "money" }, {}, "life");
  ok(!wrong.ok && wrong.code === "wrong_fund", `a fund's object refuses calls for another fund (${wrong.code})`);
  ok((await balanced("life")) === true, `life: the books balance (${await balanced("life")})`);
}
{
  // weeks in a time zone: ISO weeks, Monday 00:00 local
  // (weekOf and fence: the ledger module imported at the top)
  // the fence's own statement, run on its own: a true condition passes; a false one, and one whose subquery finds no row, abort
  const runFence = async (cond, ...p) => { const f = fence(cond, ...p); try { await db.prepare(f.sql).bind(...f.params).run(); return "passed"; } catch (e) { return /fund_fence/.test(String(e)) ? "aborted" : String(e); } };
  const fTrue = await runFence("1 = 1"), fFalse = await runFence("1 = 0"), fNone = await runFence("(SELECT enabled = 1 FROM fund WHERE fund_id = ?)", "no-such-fund");
  ok(fTrue === "passed" && fFalse === "aborted" && fNone === "aborted" && (await rows("SELECT 1 FROM fence")).length === 0, `a fence passes a true condition and aborts on a false one and on a missing row (${fTrue}, ${fFalse}, ${fNone})`);
  const cases = [
    [Date.UTC(2026, 10, 22, 23, 30), "Europe/London", "2026-W47"], // Sunday night in London
    [Date.UTC(2026, 10, 23, 0, 30), "Europe/London", "2026-W48"], // Monday 00:30 in London
    [Date.UTC(2026, 10, 22, 23, 30), "Europe/Berlin", "2026-W48"], // already Monday in Berlin
    [Date.UTC(2027, 0, 1, 12), "UTC", "2026-W53"], // 2026 has 53 ISO weeks
    [Date.UTC(2027, 0, 4, 12), "UTC", "2027-W01"],
    [Date.UTC(2024, 11, 30, 12), "UTC", "2025-W01"],
  ];
  const got = cases.map(([ms, tz]) => weekOf(ms, tz));
  ok(got.every((w, i) => w === cases[i][2]), `ISO weeks in the group's time zone (${got})`);
}
{
  // no deployed Worker binds the ledger or its database: DEV and PROD configs alike
  const web = join(here, "../..");
  const configs = readdirSync(web).flatMap((d) => ["cloudflare.config.ts", "wrangler.toml", "wrangler.jsonc"].map((f) => join(web, d, f))).filter(existsSync);
  const named = configs.filter((f) => /FundLedger|FUND_DB|FUND_LEDGER|web\/fund|fund\/migrations/.test(readFileSync(f, "utf8")));
  ok(configs.length > 0 && named.length === 0, `no deploy config names the fund ledger (${configs.length} configs read; ${named})`);
}

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
