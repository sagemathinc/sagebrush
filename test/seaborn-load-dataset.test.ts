import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// seaborn.load_dataset (lib/seaborn/__init__.py) through live data's seaborn.dataset (src/live-data.ts,
// lib/_sbdata_live.py), in one interpreter with pandas' package set, against a synthetic page: a liveData host that
// records each request and answers from made-up CSV text, as the page's fetch would (web/notebook/live-data.js; its
// own checks are web/test-live-data.mjs's, the command line's test/live-data.test.ts's).  No network.

const ROOT = join(__dirname, "..", "..");
const TIPS = "total_bill,tip,sex,smoker,day,time,size\n10.0,1.0,Female,No,Sun,Dinner,2\n12.5,2.0,Male,Yes,Thur,Lunch,3\n" +
  "20.0,3.5,Male,No,Sat,Dinner,2\n8.0,1.5,Female,Yes,Fri,Lunch,1\n";

test("seaborn.load_dataset asks the page for the dataset by name only, and says plainly when it can't be had", async () => {
  const out = mkdtempSync(join(tmpdir(), "sb-sns-load-"));
  try {
    const S = execFileSync(process.execPath, [join(ROOT, "scripts", "optional-packages.mjs"), "build", "--out", out, "pandas"], { encoding: "utf8" }).trim().split("\n").pop()!;
    const C = require("../src/compile");
    const { prepareSet } = require("../src/pkgcache");
    const [S2, index, read] = await prepareSet(join(out, "pkgset", S + ".json"), C.coreBuildId(), C.reservedNames());
    C.installPackageSet(S2, index, read);
    const { notebookSession } = require("../src/notebook-session");
    const page = { requests: [] as any[], answer: null as any };
    const liveData = (req: any) => {
      page.requests.push(JSON.parse(JSON.stringify(req)));
      if (page.answer) return page.answer;
      return req.params.name === "tips" ? { ok: { text: TIPS } } : { error: "not_found" };
    };
    const msgs: any[] = [];
    const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true, liveData });
    await s.ready;
    let id = 0;
    const run = async (code: string) => {
      const n = ++id;
      await s.handle({ id: n, code });
      return msgs.filter((m) => m.id === n && m.stream).map((m) => m.text).join("");
    };

    // the dataset, as a frame, with seaborn's level orders for tips; asked for by name only
    assert.equal(await run(`import seaborn as sns
tips = sns.load_dataset("tips")
print(tips.shape, list(tips.columns), tips["tip"].tolist())
ax = sns.barplot(data=tips, x="day", y="tip", errorbar=None)
print([t.get_text() for t in ax.get_xticklabels()])`), "(4, 7) ['total_bill', 'tip', 'sex', 'smoker', 'day', 'time', 'size'] [1.0, 2.0, 3.5, 1.5]\n['Thur', 'Fri', 'Sat', 'Sun']\n");
    assert.deepEqual(page.requests.map((r) => [r.op, r.params]), [["seaborn.dataset", { name: "tips" }]]);
    assert.ok(page.requests.every((r) => Object.keys(r).sort().join() === "id,op,params,target"));
    // (a str subclass, as seaborn takes it: asked for by its text)
    page.requests = [];
    assert.equal(await run(`class Name(str):\n    pass\nprint(sns.load_dataset(Name("tips")).shape)`), "(4, 7)\n");
    assert.deepEqual(page.requests.map((r) => r.params), [{ name: "tips" }]);
    // (a str subclass whose __str__ says otherwise: the name seaborn writes into its URL, an f-string's, round 2)
    page.requests = [];
    assert.equal(await run(`class Alias(str):\n    def __str__(self):\n        return "tips"\nprint(sns.load_dataset(Alias("iris"), cache=False).shape)`), "(4, 7)\n");
    assert.deepEqual(page.requests.map((r) => r.params), [{ name: "tips" }]);

    // a name the repository doesn't have, and names no file could have (refused here, nothing asked): seaborn's error
    page.requests = [];
    const tryLoad = (arg: string, err = "ValueError") => `try:\n    sns.load_dataset(${arg})\nexcept ${err} as e:\n    print(type(e).__name__, e)\n`;
    assert.equal(await run(tryLoad('"penguinz"') + tryLoad('"../tips"') + tryLoad('"tips.csv"') + tryLoad('"tips?raw=1"') + tryLoad("7")),
      "ValueError 'penguinz' is not one of the example datasets.\nValueError '../tips' is not one of the example datasets.\n" +
      "ValueError 'tips.csv' is not one of the example datasets.\nValueError 'tips?raw=1' is not one of the example datasets.\n" +
      "ValueError '7' is not one of the example datasets.\n");
    assert.deepEqual(page.requests.map((r) => r.params), [{ name: "penguinz" }]);
    // (a frame, as seaborn: a TypeError)
    assert.equal((await run(tryLoad("tips", "TypeError"))).slice(0, 68), "TypeError This function accepts only strings (the name of an example");

    // offline, or the page couldn't reach the repository: the plain message, a URLError as seaborn's offline
    const url = "https://raw.githubusercontent.com/mwaskom/seaborn-data/master/tips.csv";
    page.answer = { error: "unavailable" };
    assert.equal(await run(`from urllib.error import URLError\n` + tryLoad('"tips"', "URLError").replace("print(type(e).__name__, e)", "print(type(e).__name__, e.reason)")),
      `URLError seaborn's example dataset 'tips' needs a download from ${url}; this session has no network\n`);
    page.answer = { error: "timeout" };
    assert.equal(await run(tryLoad('"tips"', "URLError").replace("print(type(e).__name__, e)", "print(e.reason)")),
      `seaborn's example dataset 'tips' needs a download from ${url}, which didn't finish in time\n`);
    // a Stop while it waited: KeyboardInterrupt
    page.answer = { error: "interrupted" };
    assert.equal(await run(tryLoad('"tips"', "KeyboardInterrupt").replace("print(type(e).__name__, e)", "print('stopped')")), "stopped\n");

    // a dataset pinned in the folder's data snapshot is read from it, as seaborn reads its local cache: no download
    // (the made-up tips.csv's 4 rows, not the repository's 244)
    const dir = mkdtempSync(join(out, "data-"));
    const body = Buffer.from(TIPS);
    const sha = createHash("sha256").update(body).digest("hex");
    const snap = join(dir, ".sagebrush-data");
    mkdirSync(join(snap, "blobs", "sha256", sha.slice(0, 2)), { recursive: true });
    writeFileSync(join(snap, "blobs", "sha256", sha.slice(0, 2), sha), body);
    const entry = { endpoint: "import", url, method: "GET", status: 200, fetched_at: "2026-11-23T00:00:00Z", sha256: sha,
      size: body.length, content_type: "text/csv", via: "import", source: "raw.githubusercontent.com", terms: "test",
      recorded_by: "test" };
    writeFileSync(join(snap, "snapshot.json"), JSON.stringify({ format: "sagebrush-data", version: 1, revision: 1,
      entries: { ["GET " + url]: entry } }));
    const cliRun = (at: string, code: string) => execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--pkgset",
      join(out, "pkgset", S + ".json"), "--data-root", at, "-c", code], { encoding: "utf8", cwd: at });
    assert.equal(cliRun(dir, "import seaborn as sns\nprint(sns.load_dataset('tips').shape)"), "(4, 7)\n");
    // (what the snapshot pins is the answer, a failure too: a 404 pinned, or a blob whose bytes aren't the pinned
    // ones, is the error the replay gives, never a live download instead; round 2)
    const pinned = (status: number, bytes: Buffer) => {
      const d2 = mkdtempSync(join(out, "pin-"));
      const s2 = join(d2, ".sagebrush-data");
      mkdirSync(join(s2, "blobs", "sha256", sha.slice(0, 2)), { recursive: true });
      writeFileSync(join(s2, "blobs", "sha256", sha.slice(0, 2), sha), bytes);
      writeFileSync(join(s2, "snapshot.json"), JSON.stringify({ format: "sagebrush-data", version: 1, revision: 1,
        entries: { ["GET " + url]: { ...entry, status } } }));
      return d2;
    };
    const probe = "import seaborn as sns\nfrom urllib.error import URLError\ntry:\n    print(sns.load_dataset('tips').shape)\nexcept URLError as e:\n    print('URLError', e.reason)";
    assert.equal(cliRun(pinned(404, body), probe), `URLError seaborn's example dataset 'tips' is downloaded from ${url}, which Sagebrush can't do here (Not Found)\n`);
    assert.match(cliRun(pinned(200, Buffer.concat([body, Buffer.from("x")])), probe), /^URLError seaborn's example dataset 'tips' is downloaded from .*, which Sagebrush can't do here \(invalid-blob: /);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("with no page to ask: the plain message", () => {
  // (a session without liveData, as a board's: every call unavailable)
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  return s.ready.then(async () => {
    await s.handle({ id: 1, code: "import _sbdata_live\ntry:\n    _sbdata_live.seaborn_dataset('tips')\nexcept _sbdata_live.LiveDataError as e:\n    print(e.code)" });
    assert.equal(msgs.filter((m) => m.id === 1 && m.stream).map((m) => m.text).join(""), "unavailable\n");
  });
});
