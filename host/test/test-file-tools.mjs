// The agents' file tools (host/src/tools/file-tools.ts): addresses (this host's place, ~/ and absolute; bare paths,
// other places and Cloud refused, saying what to write), reads with line numbers and a revision, writes and edits only
// over the version read, and the host's own folder never reached. Every refusal is a result the agent reads.
//   bun host/test/test-file-tools.mjs
// ci: checks.1 order=60 runner=bun
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Place } from "../src/files/place.ts";
import { link as linkAddress } from "../src/address.ts";
import { registerFileTools } from "../src/tools/file-tools.ts";
import { ToolTable } from "../src/tools/table.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("file-tools");
const root = tempHome("sbft-");
const home = join(root, "home"), dir = join(home, ".sagebrush-host");
mkdirSync(dir, { recursive: true }); mkdirSync(join(home, "p"), { recursive: true });
writeFileSync(join(dir, "host-keys.json"), "secret");
writeFileSync(join(home, "p", "x.py"), "a = 1\nb = 2\nc = 3\n");
const T = new ToolTable();
registerFileTools(T, { place: new Place({ home, dir }), placeName: () => "lite" });
const call = (n, a) => T.call("c1", n, a);

ok(["ls", "read", "write", "edit", "search", "copy", "move", "trash"].every((n) => T.names().includes(n)), "the file tools are registered", T.names());
const rd = await call("read", { path: "lite:~/p/x.py" });
const rev = /revision (sha256:[0-9a-f]{16})/.exec(rd.text)?.[1];
ok(!rd.isError && /^lite:~\/p\/x\.py/.test(rd.text) && /     2\tb = 2/.test(rd.text) && rev, "read: the canonical address, numbered lines, and the revision", rd.text);
ok(/     3\tc = 3/.test((await call("read", { path: `lite:${home}/p/x.py` })).text), "an absolute address under home reads the same file");
const part = await call("read", { path: "lite:~/p/x.py", offset: 2, limit: 1 });
ok(/lines 2-2 of 3/.test(part.text) && /more: read with offset 3/.test(part.text), "offset and limit: part of it, and where the rest starts", part.text);
const bare = await call("read", { path: "p/x.py" });
ok(bare.isError && /bare path/.test(bare.text) && /lite:~\/p\/x\.py/.test(bare.text), "a bare path: refused, saying the address to write", bare.text);
const whole = await call("read", { path: `${home}/p/x.py` });
ok(!whole.isError && whole.text === rd.text, "a whole path, as the note of what's open gives it: this host's file, by its address", whole.text);
writeFileSync(join(home, "p", "log:10"), "the file of that name\n");
ok(/the file of that name/.test((await call("read", { path: `${home}/p/log:10` })).text), "…the file of just that name, never a line of another");
ok((await call("read", { path: `${home}/.sagebrush-host/host-keys.json` })).isError, "…and not the host's own folder");
ok((await call("read", { path: "other:~/p/x.py" })).isError && (await call("read", { path: "cloud:/x" })).isError, "another place, or Cloud: refused");
const keys = await call("read", { path: "lite:~/.sagebrush-host/host-keys.json" });
ok(keys.isError && !/secret/.test(keys.text) && /own folder/.test(keys.text), "the host's own folder: refused, nothing of it shown", keys.text);
ok((await call("read", { path: "lite:~/p/../.sagebrush-host/host-keys.json" })).isError && (await call("ls", { path: "lite:~/.sagebrush-host" })).isError, "…through .., or by ls: refused");
ok((await call("read", { path: "lite:~/../../etc" })).isError, "a ~/ address going above home: refused");

// ================= write and edit: only over the version read
const exists = await call("write", { path: "lite:~/p/x.py", content: "gone" });
ok(exists.isError && /is there already/.test(exists.text) && readFileSync(join(home, "p", "x.py"), "utf8").startsWith("a = 1"), "write over an existing file without its revision: refused, nothing written", exists.text);
const nw = await call("write", { path: "lite:~/p/new/y.txt", content: "new\n" });
ok(!nw.isError && readFileSync(join(home, "p", "new", "y.txt"), "utf8") === "new\n" && /a new file/.test(nw.text), "write: a new file, its folder made", nw.text);
const ed = await call("edit", { path: "lite:~/p/x.py", old_string: "b = 2", new_string: "b = 22", expected_revision: rev });
ok(!ed.isError && readFileSync(join(home, "p", "x.py"), "utf8") === "a = 1\nb = 22\nc = 3\n" && /lite:~\/p\/x\.py:2/.test(ed.text), "edit over the version read: changed, with the line", ed.text);
const stale = await call("edit", { path: "lite:~/p/x.py", old_string: "a = 1", new_string: "a = 0", expected_revision: rev });
ok(stale.isError && /changed since you read it/.test(stale.text) && readFileSync(join(home, "p", "x.py"), "utf8").startsWith("a = 1"), "edit with the old revision: refused, saying the revision now", stale.text);
const rev2 = /revision now: (sha256:[0-9a-f]{16})/.exec(ed.text)?.[1];
const rep = await call("write", { path: "lite:~/p/x.py", content: "replaced\n", expected_revision: rev2 });
ok(!rep.isError && readFileSync(join(home, "p", "x.py"), "utf8") === "replaced\n", "write with the current revision: replaced", rep.text);
ok((await call("edit", { path: "lite:~/p/x.py", old_string: "nothing like it", new_string: "x", expected_revision: /revision now: (sha256:[0-9a-f]{16})/.exec(rep.text)?.[1] })).isError, "edit of text that isn't there: refused");
ok((await call("write", { path: "lite:~/.sagebrush-host/sessions.json", content: "{}" })).isError && !existsSync(join(dir, "sessions.json")), "writing into the host's own folder: refused, nothing written");
ok((await call("edit", { path: "lite:~/p/x.py", old_string: "replaced", new_string: "x", expected_revision: "md5:1" })).isError, "a revision that isn't one: refused");

// (edit changes text only: a file that isn't UTF-8 is refused, its bytes untouched)
const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a, 0x78, 0x0a]);
writeFileSync(join(home, "p", "latin1.txt"), latin);
const lrev = /revision (sha256:[0-9a-f]{16})/.exec((await call("read", { path: "lite:~/p/latin1.txt" })).text)?.[1];
const le = await call("edit", { path: "lite:~/p/latin1.txt", old_string: "x", new_string: "y", expected_revision: lrev });
ok(le.isError && /UTF-8/.test(le.text) && Buffer.compare(readFileSync(join(home, "p", "latin1.txt")), latin) === 0, "edit of a file that isn't UTF-8: refused, every byte as it was", le.text);
writeFileSync(join(home, "p", "nul.bin"), Buffer.from("a\u0000b x"));
ok((await call("edit", { path: "lite:~/p/nul.bin", old_string: "x", new_string: "y", expected_revision: "sha256:0000000000000000" })).isError, "edit of a binary file: refused");
// (a move of the root is refused at once: nothing is counted or walked first)
const t0 = Date.now();
const mr = await call("move", { from: "lite:/", to: "lite:/tmp/anything" });
ok(mr.isError && Date.now() - t0 < 1000, "move of the root: refused at once", { ms: Date.now() - t0, text: mr.text });

// ================= review witnesses
// (10) a name that looks like a line range, or ends in a space: the address given back reads back to that file
writeFileSync(join(home, "p", "memo"), "memo"); writeFileSync(join(home, "p", "memo:2"), "memo 2");
const s10 = await call("search", { query: "memo:2", path: "lite:~/p" });
const a10 = s10.text.split("\n").find((x) => x.includes("memo") && x !== s10.text.split("\n")[0]);
const t10 = await call("trash", { path: a10 });
ok(!t10.isError && !existsSync(join(home, "p", "memo:2")) && existsSync(join(home, "p", "memo")), "search gives memo:2 an address that names it (not memo, line 2): trashing it trashes memo:2", { a10, t10: t10.text });
writeFileSync(join(home, "p", "sp "), "trailing space"); writeFileSync(join(home, "p", "sp"), "no space");
const a10b = (await call("search", { query: "sp", path: "lite:~/p" })).text.split("\n").find((x) => /sp%20|sp $/.test(x));
ok(a10b && /trailing space/.test((await call("read", { path: a10b })).text), "a name ending in a space: its address reads that file, not its trimmed neighbour", a10b);
// (11) edit needs the revision read
writeFileSync(join(home, "p", "e11.txt"), "abc two\n");
const e11 = await call("edit", { path: "lite:~/p/e11.txt", old_string: "abc", new_string: "def" });
ok(e11.isError && readFileSync(join(home, "p", "e11.txt"), "utf8") === "abc two\n", "edit without expected_revision: refused, nothing changed", e11.text);
// (12) overlapping matches are ambiguous
writeFileSync(join(home, "p", "aaa.txt"), "aaa");
const r12 = /revision (sha256:[0-9a-f]{16})/.exec((await call("read", { path: "lite:~/p/aaa.txt" })).text)?.[1];
const e12 = await call("edit", { path: "lite:~/p/aaa.txt", old_string: "aa", new_string: "b", expected_revision: r12 });
ok(e12.isError && /overlapping|2 times/.test(e12.text) && readFileSync(join(home, "p", "aaa.txt"), "utf8") === "aaa", "edit of \"aa\" in \"aaa\" (two overlapping matches): refused", e12.text);
// (14) a long read stays under the result cap, says where to go on, and keeps its revision
writeFileSync(join(home, "p", "long.txt"), Array.from({ length: 1000 }, (_, i) => `${String(i + 1).padStart(4, "0")} ${"x".repeat(75)}`).join("\n") + "\n");
const r14 = await call("read", { path: "lite:~/p/long.txt" });
const m14 = /lines 1-(\d+) of 1000/.exec(r14.text), next14 = /read with offset (\d+)/.exec(r14.text);
ok(r14.text.length < 64_000 && m14 && next14 && Number(next14[1]) === Number(m14[1]) + 1 && /revision sha256:/.test(r14.text) && !/\[cut/.test(r14.text), "a read of 1,000 long lines: under the cap, the lines it gives and where to go on, with the revision", { len: r14.text.length, m14: m14?.[0], next14: next14?.[0] });
// (15) a line after 8 MiB is read
writeFileSync(join(home, "p", "huge.txt"), "a".repeat(8 << 20) + "\nlast\n");
const r15 = await call("read", { path: "lite:~/p/huge.txt", offset: 2 });
ok(/     2\tlast/.test(r15.text) && /of 2\)/.test(r15.text), "line 2 after an 8 MiB first line: read", r15.text.slice(0, 200));
// (round 2) an exact edit keeps a UTF-8 byte order mark
writeFileSync(join(home, "p", "bom.txt"), Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63, 0x0a]));
const rbom = /revision (sha256:[0-9a-f]{16})/.exec((await call("read", { path: "lite:~/p/bom.txt" })).text)?.[1];
const ebom = await call("edit", { path: "lite:~/p/bom.txt", old_string: "abc", new_string: "def", expected_revision: rbom });
ok(!ebom.isError && Buffer.compare(readFileSync(join(home, "p", "bom.txt")), Buffer.from([0xef, 0xbb, 0xbf, 0x64, 0x65, 0x66, 0x0a])) === 0, "edit of a file with a byte order mark: the mark kept, only the text named changed", { text: ebom.text, bytes: readFileSync(join(home, "p", "bom.txt")) });
// (round 2) a long address (13 folders of 80 three-byte characters, a name read back only as its link): the answer
//           under the cap, with where to go on and the revision
const deep = join(home, ...Array.from({ length: 13 }, () => "漢".repeat(80)));
mkdirSync(deep, { recursive: true });
writeFileSync(join(deep, "note:1"), Array.from({ length: 1000 }, (_, i) => `${String(i + 1).padStart(4, "0")} ${"y".repeat(75)}`).join("\n") + "\n");
const deepAddr = linkAddress({ place: "lite", path: join(deep, "note:1") }, home);
const rdeep = await call("read", { path: deepAddr });
const mdeep = /lines 1-(\d+) of 1000/.exec(rdeep.text), ndeep = /read with offset (\d+)/.exec(rdeep.text);
ok(!rdeep.isError && rdeep.text.length <= 64_000 && mdeep && ndeep && Number(ndeep[1]) === Number(mdeep[1]) + 1 && /revision sha256:/.test(rdeep.text) && !/\[cut/.test(rdeep.text), "a read by a long encoded address: under the cap, where to go on, and the revision", { len: rdeep.text.length, addr: deepAddr.length, m: mdeep?.[0], n: ndeep?.[0], err: rdeep.isError && rdeep.text.slice(0, 200) });
// (round 2) a long line cut never in the middle of a character
writeFileSync(join(home, "p", "emoji.txt"), "a".repeat(1999) + "😀hi\n");
const remo = await call("read", { path: "lite:~/p/emoji.txt" });
ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(remo.text) && /the line goes on/.test(remo.text), "a long line cut at 2,000: never half a character", remo.text.slice(1990, 2060));
// (an absolute address outside home)
const outside = join(root, "outside.txt"); writeFileSync(outside, "outside\n");
ok(/outside/.test((await call("read", { path: `lite:${outside}` })).text), "an absolute address outside home reads that file");

// ================= a notebook, as Markdown text
{
  const out = [{ output_type: "execute_result", execution_count: 1, data: { "text/plain": "4" }, metadata: {} }];
  const nb = JSON.stringify({ cells: [{ cell_type: "markdown", id: "m", metadata: {}, source: "# Title" }, { cell_type: "code", id: "a", metadata: {}, source: "x = 2\nx + 2", execution_count: 1, outputs: out }, { cell_type: "code", id: "b", metadata: {}, source: "x = 3\nx + 5", execution_count: null, outputs: [] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3" } }, nbformat: 4, nbformat_minor: 5 });
  const at = join(home, "p", "n.ipynb"), path = "lite:~/p/n.ipynb", cells = () => JSON.parse(readFileSync(at, "utf8")).cells, src = (c) => [c.source].flat().join(""), revIn = (t) => /revision (sha256:[0-9a-f]{16})/.exec(t)?.[1];
  writeFileSync(at, nb);
  let n = await call("read", { path });
  ok(!n.isError && /\{code-cell\} python/.test(n.text) && /# Title/.test(n.text) && !/"cell_type"/.test(n.text) && revIn(n.text), "read of a notebook: its Markdown text, never its JSON, with the file's revision", n.text);
  let e = await call("edit", { path, old_string: "x + 5", new_string: "x + 50", expected_revision: revIn(n.text) });
  ok(!e.isError && src(cells()[2]) === "x = 3\nx + 50" && cells()[1].id === "a" && cells()[1].outputs.length === 1 && cells().length === 3, "edit of a cell: that cell changed, the others with their ids and outputs", [e.text, cells()]);
  ok(/Its revision now: sha256:/.test(e.text) && !(await call("edit", { path, old_string: "# Title", new_string: "# A title", expected_revision: /now: (sha256:[0-9a-f]{16})/.exec(e.text)?.[1] })).isError, "…and on, with the revision it gave");
  n = await call("read", { path });
  e = await call("edit", { path, old_string: "x = ", new_string: "y = ", replace_all: true, expected_revision: revIn(n.text) });
  ok(!e.isError && src(cells()[1]) === "y = 2\nx + 2" && src(cells()[2]) === "y = 3\nx + 50" && src(cells()[0]) === "# A title", "replace_all in a notebook: each place", [e.text, cells()]);
  n = await call("read", { path });
  const was = readFileSync(at, "utf8");
  e = await call("edit", { path, old_string: "# A title", new_string: "# A title\n\n```\nnever closed", expected_revision: revIn(n.text) });
  ok(e.isError && /merge or drop cells/.test(e.text) && readFileSync(at, "utf8") === was, "an edit that would swallow the cells after it: refused, nothing changed", e.text);
  e = await call("write", { path, content: "# New\n\n```{code-cell} python\n1 + 1\n```\n", expected_revision: revIn(n.text) });
  ok(!e.isError && cells().length === 2 && cells()[1].cell_type === "code" && src(cells()[1]) === "1 + 1", "write of a notebook: from Markdown text", [e.text, cells()]);
  ok((await call("write", { path: "lite:~/p/bad.ipynb", content: '{"a": 1}' })).isError && !existsSync(join(home, "p", "bad.ipynb")), "…JSON that is no notebook: refused");
}

// ================= ls, search, copy, move, trash
const l = await call("ls", { path: "lite:~" });
ok(!l.isError && /p\//.test(l.text) && !/sagebrush-host/.test(l.text), "ls of home: never the host's folder", l.text);
const s = await call("search", { query: "y.txt" });
ok(/lite:~\/p\/new\/y\.txt/.test(s.text), "search: canonical addresses", s.text);
ok(!(await call("copy", { from: "lite:~/p/new/y.txt", to: "lite:~/p/y2.txt" })).isError && (await call("copy", { from: "lite:~/p/new/y.txt", to: "lite:~/p/y2.txt" })).isError, "copy: once; again onto the same name: refused");
ok(!(await call("move", { from: "lite:~/p/y2.txt", to: "lite:~/p/y3.txt" })).isError && existsSync(join(home, "p", "y3.txt")), "move");
ok((await call("move", { from: "lite:~", to: "lite:/tmp/h" })).isError, "moving the home folder: refused");
const tr = await call("trash", { path: "lite:~/p/y3.txt" });
ok(!tr.isError && !existsSync(join(home, "p", "y3.txt")) && /Trash/.test(tr.text), "trash", tr.text);
ok((await call("trash", { path: "lite:~/.sagebrush-host" })).isError, "trashing the host's folder: refused");
done();
