// ci: web-sync.15 order=249 runner=bun
//   bun web/cloud/sync/test-cloud-reopen.mjs
import { createHash } from "node:crypto";
import { memClient, memWorkspace } from "./marks-model.mjs";
import { workspaceFiles } from "../../workspace/cloud-volume-ws.ts";
import { myFilesFiles } from "../../workspace/my-files-ws.ts";
import { tokenOf } from "../../workspace/cloud-marks.ts";
import { VolumeSync } from "../../workspace/cloud-volume.ts";
import { CloudError } from "../../workspace/cloud-client.ts";
import { mockCore } from "../../workspace/cloud-core-mock.ts";
import { mergeBoth } from "../../workspace/merge-both.ts";
import { RecordStore } from "../../workspace/record-store.ts";
import { fakeIndexedDB, KeyRange } from "../../workspace/fake-idb.mjs";

globalThis.IDBKeyRange = KeyRange;
const J = JSON.stringify, enc = new TextEncoder(), dec = new TextDecoder();
let checks = 0, fails = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail === undefined ? "" : "  " + J(detail)?.slice(0, 900))); } };

// ---- a file brought back by a pull. Stop just after the write, before the record says it succeeded.
//      My files knows which file it made by ID. A mounted drive has only the contents to go by.
{
  const model = { shaOf: (bytes) => createHash("sha256").update(bytes).digest("hex"), tokenOf };
  const original = "zero\none\n";
  const returned = async (drive, late, there, edit, gone) => {
    const client = memClient(CloudError), vid = await VolumeSync.create(client, mockCore, "pass");
    const dir = drive ? "/Cloud/" + vid : "", path = dir + "/k.md";
    const device = async (device) => {
      const ws = memWorkspace(model, device), idb = fakeIndexedDB(), m = new Map();
      const store = { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) };
      const folder = drive && await ws.mkdir(dir);
      const d = { ws, all: () => ws.files().map((e) => dec.decode(e.bytes)).sort() };
      d.open = async () => {
        const files = drive ? workspaceFiles(ws, folder) : myFilesFiles(ws, { scope: vid, store });
        const how = drive ? { store } : { merge: mergeBoth, record: (key) => new RecordStore(key, null, idb.page({ gone: () => false, full: () => false })) };
        d.files = files;
        d.sync = new VolumeSync(files, { vid, client, device, repo: await VolumeSync.open(client, mockCore, vid, "pass"), ...how });
      };
      await d.open();
      return d;
    };
    const a = await device("a"), b = await device("b");
    await a.ws.create(path, { content: enc.encode(original) });
    await a.sync.sync(); await b.sync.sync();
    if (late) {
      const list = b.files.list;
      b.files.list = async (...args) => {
        const l = await list.apply(b.files, args);
        b.files.list = list;
        await b.ws.remove(path);
        return l;
      };
    } else await b.ws.remove(path);
    await a.ws.write(path, enc.encode(there)); await a.sync.sync();
    const write = b.files.write;
    let close;
    const closed = new Promise((r) => { close = r; });
    b.files.write = async (...args) => {
      const done = await write.apply(b.files, args);
      if (done !== true) return done;
      close(true);
      return new Promise(() => {});
    };
    if ((await Promise.race([b.sync.sync(), closed])) !== true || J(b.all()) !== J([there])) return "didn't stop after the write";
    if (edit) await b.ws.write(path, enc.encode(original));
    if (gone) { await a.ws.remove(path); await a.sync.sync(); }
    await b.open();
    for (const d of [b, a, b, a, b]) if ((await d.sync.sync()).state !== "idle") return "not at rest";
    const want = edit ? (drive && !gone ? [original, there].sort() : [original]) : (gone ? [] : [there]);
    return [a, b].every((d) => J(d.all()) === J(want)) ? null : { a: a.all(), b: b.all(), want };
  };
  for (const late of [false, true]) for (const there of ["extra\n" + original, "one\n"]) {
    const wrong = [];
    for (const drive of [false, true]) for (const edit of [false, true]) for (const gone of [false, true]) {
      const why = await returned(drive, late, there, edit, gone);
      if (why) wrong.push({ drive, edit, gone, why });
    }
    ok(!wrong.length, `file removed ${late ? "after" : "before"} listing, a line ${there === "one\n" ? "removed" : "added"} in Cloud, then reopened`, wrong);
  }
}
console.log(fails ? `${fails} of ${checks} FAILED` : `ok: ${checks} checks`);
process.exit(fails ? 1 : 0);
