// ci: web-runner order=201 runner=bun
// A change of a whiteboard made elsewhere (an agent's, with its version) and taken in by a page that has the board open:
// TimeTravel has each change once, in its order and as its maker's, however late the notice of a stored version comes to the
// page and however many more are stored before the page shows it (web/board/history.ts caughtUp and holds, mount.ts recordOne).
//   bun web/board/test-history-taken-in.mjs
import { check } from "../../host/test/kit.mjs";
import * as mod from "../notebook/patch-history.js";
import { boardHistory } from "../agents/om/whiteboard-tools.ts";
import { cleanDoc } from "./doc.ts";
import { BoardHistory } from "./history.ts";
import { boardMerge3 } from "./merge.ts";

const { ok, done } = check("history-taken-in");
const board = (text, more = []) => cleanDoc({ title: "t", nodes: [{ id: "a", text, x: 0, y: 0 }, ...more] });
/** One place for the versions, as the browser's: the page hears of another's by a notice, when `deliver` lets it. */
async function open() {
  const kept = [], notices = [];
  let hears = () => {};
  const store = (page) => ({
    loadInitial: async () => ({ patches: [...kept], hasMore: false }), appended: async () => ({ kept: true }),
    others: async (has) => kept.filter((e) => !has(e.time)),
    append(env) { kept.push(env); if (!page) notices.push(() => hears(env)); return true; },
    subscribe(f) { if (page) hears = f; return () => {}; },
  });
  const page = await new BoardHistory(mod, store(true), (b, h, l) => boardMerge3(b, h, l, { work: 2_000_000 })).init();
  let from = null;
  return {
    /** an agent's change: the version before it, then its result */
    async agent(before, after) { const h = await boardHistory(mod, store(false)); await h.keep(before, { step: "before" }); await h.keep(after, { step: "after" }); h.close(); },
    /** as mount.ts recordOne: what the page shows now, its own change or one taken in */
    async shows(d, taken) { if (taken) await page.caughtUp(); const base = from ?? { noVersions: true }; if (!(taken && page.holds(d, base))) page.record(d, base); from = d; },
    deliver() { for (const f of notices.splice(0)) f(); },
    texts: () => page.versions().map((v) => page.docAt(v.time).nodes.map((n) => n.text).join("+")),
    named: () => page.versions().filter((v) => v.meta?.step === "after").length,
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const late of [false, true]) {
  const when = late ? "the notices after it" : "the notices before it";
  { const t = await open(), a = board("first"), b = board("changed");
    await t.shows(a); await t.agent(a, b); if (!late) t.deliver();
    await t.shows(b, true); t.deliver();
    ok(same(t.texts(), ["first", "changed"]) && t.named() === 1, `a change taken in, ${when}: one version, its maker's`, t.texts()); }
  { const t = await open(), a = board("first"), b = board("changed"), c = board("third");
    await t.shows(a); await t.agent(a, b); await t.agent(b, c); if (!late) t.deliver();
    await t.shows(b, true); await t.shows(c, true); t.deliver();
    ok(same(t.texts(), ["first", "changed", "third"]) && t.named() === 2, `the next one stored before the first is shown, ${when}: two versions, the later one not taken back`, t.texts()); }
  { const t = await open(), a = board("first"), b = board("changed"), mine = [{ id: "m", text: "mine", x: 9, y: 9 }], c = board("third");
    await t.shows(a); await t.agent(a, b); await t.agent(b, c); if (!late) t.deliver();
    await t.shows(b, true); await t.shows(board("changed", mine)); t.deliver();
    ok(same(t.texts(), ["first", "changed", "third", "third+mine"]), `…and what the person adds then is a version of its own, over the newest, ${when}`, t.texts()); }
}
{ const t = await open(), a = board("first"), b = board("by a program that keeps no versions");
  await t.shows(a); await t.shows(b, true);
  ok(same(t.texts(), ["first", b.nodes[0].text]) && t.named() === 0, "a change that nobody kept a version of: the page keeps it", t.texts()); }
{ const t = await open(), a = board("first"), b = board("changed");
  await t.shows(a); await t.agent(a, b); await t.shows(b, true); await t.agent(b, a); await t.shows(a, true);
  ok(same(t.texts(), ["first", "changed", "first"]) && t.named() === 2, "changed and changed back: both are there", t.texts()); }
done();
