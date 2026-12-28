// ci: web-runner order=415 runner=bun
// A file first edited before histories were separated by account. The first version for a new
// account must be readable using that file's own format, without the previous account's patches.
//   bun web/timetravel/test-history-accounts.mjs
import { MemoryPatchStore } from "patchflow";
import { createImmerDbCodec, parted, PatchHistory } from "../notebook/history.js";
import { SCHEMA } from "../board/history.ts";
import { TEXT } from "./log.ts";

let passed = 0;
for (const [kind, schema, key] of [
  ["text", TEXT.schema, { type: "text" }],
  ["board", SCHEMA, { type: "item", page: "p", id: "i" }],
]) {
  const c = createImmerDbCodec(schema);
  const h = await new PatchHistory(new MemoryPatchStore(), c).init();
  const edits = ["first", "second", "second edit", "last"].map((text) => h.commit(h.committed().set({ ...key, text })));
  const groups = ["one", "two", "two", "one"], times = edits.map((e) => e.time);
  const by = new Map(times.map((t, i) => [t, groups[i]]));
  const versions = await parted(edits, by, times, schema);
  h.close();
  for (const [i, text] of [[1, "second"], [3, "last"]]) {
    const env = versions.get(times[i]);
    if (!env || env.parents?.length) throw new Error(kind + ": the first change still needs a version of the other account");
    const own = await new PatchHistory(new MemoryPatchStore([env]), c).init();
    if (own.valueAt(env.time).getOne(key)?.text !== text) throw new Error(kind + ": wrong text after separating accounts");
    own.close();
    passed++;
  }
  if (versions.get(times[2]) !== edits[2]) throw new Error(kind + ": consecutive changes by one account should keep their patch");
  passed++;
}
console.log("history accounts: " + passed + " checks passed");
