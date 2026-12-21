// The agents' file tools (host/src/tools/file-tools.ts): addresses (this host's place, ~/ and absolute; bare paths,
// other places and Cloud refused, saying what to write), reads with line numbers and a revision, writes and edits only
// over the version read, and the host's own folder never reached. Every refusal is a result the agent reads.
//   bun host/test/test-file-tools.mjs
// ci: checks.1 order=60 runner=bun
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Place } from "../src/files/place.ts";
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
ok((await call("edit", { path: "lite:~/p/x.py", old_string: "nothing like it", new_string: "x" })).isError, "edit of text that isn't there: refused");
ok((await call("write", { path: "lite:~/.sagebrush-host/sessions.json", content: "{}" })).isError && !existsSync(join(dir, "sessions.json")), "writing into the host's own folder: refused, nothing written");
ok((await call("edit", { path: "lite:~/p/x.py", old_string: "replaced", new_string: "x", expected_revision: "md5:1" })).isError, "a revision that isn't one: refused");

// (edit changes text only: a file that isn't UTF-8 is refused, its bytes untouched)
const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a, 0x78, 0x0a]);
writeFileSync(join(home, "p", "latin1.txt"), latin);
const le = await call("edit", { path: "lite:~/p/latin1.txt", old_string: "x", new_string: "y" });
ok(le.isError && /UTF-8/.test(le.text) && Buffer.compare(readFileSync(join(home, "p", "latin1.txt")), latin) === 0, "edit of a file that isn't UTF-8: refused, every byte as it was", le.text);
writeFileSync(join(home, "p", "nul.bin"), Buffer.from("a\u0000b x"));
ok((await call("edit", { path: "lite:~/p/nul.bin", old_string: "x", new_string: "y" })).isError, "edit of a binary file: refused");
// (a move of the root is refused at once: nothing is counted or walked first)
const t0 = Date.now();
const mr = await call("move", { from: "lite:/", to: "lite:/tmp/anything" });
ok(mr.isError && Date.now() - t0 < 1000, "move of the root: refused at once", { ms: Date.now() - t0, text: mr.text });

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
