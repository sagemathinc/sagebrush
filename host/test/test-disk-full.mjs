// ci: checks.1 order=71 runner=bun
// What is said where the disk is full: one sentence everywhere, with what still works (host/src/disk-full.ts).
//   bun host/test/test-disk-full.mjs
import { DISK_FULL, sayFull } from "../src/disk-full.ts";
import { ToolTable } from "../src/tools/table.ts";
import { VerbTable, VerbError } from "../src/verbs.ts";
import { FsError, fsError } from "../src/files/place.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("disk full"), err = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }), same = (a, b, what) => ok(a === b, what, a);
same(sayFull("chat.send failed: ENOSPC: no space left on device, write"), `chat.send failed. ${DISK_FULL}`, "the system's words are left out");
same(sayFull("Not started: it couldn't be saved, so it wasn't started: ENOSPC: no space left on device, write."), `Not started: it couldn't be saved, so it wasn't started. ${DISK_FULL}`, "with a full stop after them too");
same(sayFull("the disk is full"), DISK_FULL, "the words of Files alone"); same(sayFull(`x. ${DISK_FULL}`), `x. ${DISK_FULL}`, "said once");
same(sayFull("2 of its notes are put away, the rest couldn't be saved: ENOSPC: no space left on device, write. Undo it again to go on"), `2 of its notes are put away, the rest couldn't be saved: ENOSPC: no space left on device, write. Undo it again to go on. ${DISK_FULL}`, "in the middle: nothing else of it is lost");
for (const s of ["your share of the disk is full", "permission denied", "EIO: i/o error, write"]) same(sayFull(s), s, `as it is: ${s}`);
const schema = { type: "object", properties: {}, additionalProperties: false }, T = new ToolTable(() => {}), tool = (name, handler) => T.register({ name, description: name, inputSchema: schema, handler });
tool("throws", () => { throw err; }); tool("refuses", () => ({ text: "it couldn't be saved: ENOSPC: no space left on device, write", isError: true })); tool("reads", () => "a file's text: ENOSPC: no space left on device, write");
let r = await T.call("c", "throws", {}); ok(r.isError && r.text === `throws failed. ${DISK_FULL}`, "a tool that throws", r); r = await T.call("c", "refuses", {}); ok(r.isError && r.text === `it couldn't be saved. ${DISK_FULL}`, "a tool that refuses", r);
r = await T.call("c", "reads", {}); ok(!r.isError && r.text === "a file's text: ENOSPC: no space left on device, write", "what a tool read is never changed", r);
const V = new VerbTable(() => {}), ctx = { peer: { kind: "browser" } }, verb = (name, e) => V.register({ name, params: (p) => p, handler: () => { throw e; } });
verb("chat.send", err); verb("fs.trash", new VerbError(-1, fsError(err).message));
let v = await V.call("chat.send", {}, ctx); ok(v.error?.message === `chat.send failed. ${DISK_FULL}`, "a page's call that throws", v); v = await V.call("fs.trash", {}, ctx); ok(v.error?.message === DISK_FULL && fsError(err) instanceof FsError, "…and one that Files refuses", v);
// (a text that another program printed, with a long run of what stands around the words: the host waits for it. The quickest of a few tries, as this computer may be busy)
const quickest = async (f) => { let ms = Infinity; for (let i = 0; i < 8 && ms >= 50; i++) { const t = performance.now(); await f(); const x = performance.now() - t; ms = Math.min(ms, x); if (x > 1000) break; } return Math.round(ms); };
for (const c of [" ", ":", "(", ".", ")", "\n", " :"]) for (const [at, text] of Object.entries({ after: (r) => `x ENOSPC: no space left on device${r}y`, before: (r) => `x${r}y ENOSPC`, right_before: (r) => `x${r}ENOSPC: no space left on device, write${r}`, after_files_words: (r) => `the disk is full${r}y` })) {
  const s = text(c.repeat(64_000 / c.length)), name = `long_${at}_${[...c].map((x) => x.charCodeAt(0)).join("_")}`; tool(name, () => ({ text: s, isError: true })); let q; const ms = await quickest(async () => { q = await T.call("c", name, {}); });
  ok(ms < 50 && q.isError && q.text.length <= 64_000, `64,000 of ${JSON.stringify(c)}, ${at}: no waiting`, [ms, q.text.length]);
}
for (const [what, s] of [["nothing cut first", `ENOSPC: no space left on device${" ".repeat(64_000)}x`], ["the words themselves, 4,000 times", "the disk is full, ENOSPC, write ".repeat(4000)]]) { const ms = await quickest(() => sayFull(s)); ok(ms < 50, `${what}: no waiting`, ms); }
done();
