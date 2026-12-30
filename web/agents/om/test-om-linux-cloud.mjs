// ci: web-runner order=616 runner=bun
// My files at /cloud in Claude's and Codex's Linux: om/linux-cloud.ts (the operations of the mounted file system) and
// page/linux-cloud.ts (who is at work, and what they may), over a stand-in for this browser's files and the file tools'
// own save. Checks:
// - a file read, listed and measured; a file read again once it changed; a notebook as its .ipynb, read only;
// - saved when its last writer closed it (once, however many writes), at fsync, before a tool answers, at the turn's end;
//   what a stopped turn was still writing isn't;
// - a file changed meanwhile, also between a program's reading and its writing of it, is never written over: what the program wrote is saved beside it, and the person told;
// - a complete text stays while the next one is written, also one that is being saved; an open file keeps its text over a
//   renaming, a replacement and a removal (test-om-linux-cloud-random.mjs: all of that at random);
// - only what the agent made is removed (to the Trash) or renamed; a file written beside and renamed over the old one;
// - within what every chat at work may do; both agents at work: nothing written; each change by the agent that made it.
//   bun web/agents/om/test-om-linux-cloud.mjs
const { dec, enc, files, J, M, open, saver, SETTLE, sleep, START } = await import("./linux-cloud-rig.mjs");
const { LinuxCloud } = await import("./linux-cloud.ts");
const { linuxCloudSide } = await import("../page/linux-cloud.ts");
const { CLOUD_ROOT } = await import("../../workspace/cloud-at.ts");
const { PAGE_READ_MAX } = await import("./read-format.ts");

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 900) : "")); } else console.log("ok   " + what); };

try {
  { // ---- looking and reading
    const B = files(START), { op, cat, c } = open(B);
    const ls = async (p) => { const l = await op("list", { path: p }); return Array.isArray(l) ? l.map((e) => e.name + (e.folder ? "/" : "")).sort().join() : l; };
    ok((await ls(CLOUD_ROOT)) === "My files/" && (await ls(M)) === "Cloud/,data/,log.txt,n.ipynb,notes.md,old.txt,shut/" && (await ls(M + "/Trash")) === "ENOENT", "/cloud has My files, and it what is in it, never the Trash", [await ls(CLOUD_ROOT), await ls(M), await ls(M + "/Trash")]);
    const s = await op("stat", { path: M + "/notes.md" });
    ok(s.kind === "file" && s.size === 8 && s.ro === false && (await op("stat", { path: M + "/no" })) === "ENOENT" && (await op("stat", { path: M })).kind === "folder", "a file's size; a name that isn't there", s);
    ok((await cat("/notes.md")) === "# Notes\n" && (await cat("/Cloud/v1/m.txt")) === "mounted\n", "a file read; one of a mounted volume too");
    const nb = await op("stat", { path: M + "/n.ipynb" }), text = await cat("/n.ipynb");
    ok(nb.ro && text === `{"ipynb of":"/n.ipynb"}` && nb.size === text.length && (await op("open", { path: M + "/n.ipynb", write: true, trunc: true })) === "EACCES", "a notebook is its .ipynb, with that size, and only read", [nb, text]);
    const ro = async (over, p = "") => (await open(files(START), over).op("stat", { path: M + p })).ro;
    ok(!(await ro()) && (await op("stat", { path: CLOUD_ROOT })).ro && !(await ro({ may: (_, q) => (q === "/shut" ? "read" : "write") })) && (await ro({ may: (_, q) => (q === "/shut" ? "read" : "write") }, "/shut")) && (await ro({ may: () => "read" })) && (await ro({ location: () => Object.assign(files(START), { writable: () => false }) })),
      "the top of My files is a folder to make files in, unless the chat may only read there; /cloud isn't");
    B.theirs("/notes.md", "# Later\n");
    c.fresh();
    ok((await cat("/notes.md")) === "# Later\n" && (await op("stat", { path: M + "/notes.md" })).mtime !== s.mtime, "read again once My files changed");
    ok((await op("read", { h: 999999, pos: 0, max: 1 })) === "ESTALE" && (await op("chmod", {})) === "EINVAL" && !B.took().length, "a file that isn't open, an operation there isn't: refused; and nothing was changed by reading");
  }
  { // ---- writing: when it is saved, and how often
    const B = files(START), { op, put, cat, c } = open(B);
    const { h } = await op("create", { path: M + "/new.txt" });
    for (let i = 0; i < 5; i++) await op("write", { h, pos: i * 2 }, enc.encode(i + "\n"));
    await sleep(SETTLE * 3);
    ok(B.now("/new.txt") === null && (await cat("/new.txt")) === "0\n1\n2\n3\n4\n", "a file being written isn't saved yet; the rest of Linux reads it as it is");
    await op("close", { h });
    await sleep(SETTLE * 4);
    ok(B.now("/new.txt") === "0\n1\n2\n3\n4\n" && J(B.took()) === J(["create /new.txt agent:a"]), "its writer closed it: saved, once", B.by);
    const a = await op("open", { path: M + "/log.txt", write: true, trunc: false });
    await op("write", { h: a.h, pos: 4 }, enc.encode("two\n"));
    ok((await op("sync", { h: a.h })) === null && B.now("/log.txt") === "one\ntwo\n", "fsync: saved before it answers", B.now("/log.txt"));
    await op("write", { h: a.h, pos: 8 }, enc.encode("three\n"));
    await op("close", { h: a.h });
    await c.flush();
    ok(B.now("/log.txt") === "one\ntwo\nthree\n" && J(B.took()) === J(["write /log.txt agent:a", "write /log.txt agent:a"]), "flush: what was closed is saved at once, over the version it saved before", B.now("/log.txt"));
    const same = await op("open", { path: M + "/notes.md", write: true, trunc: true });
    await op("write", { h: same.h, pos: 0 }, enc.encode("# Notes\n"));
    await op("close", { h: same.h });
    await c.flush();
    ok(!B.took().length, "written as it was: not saved again");
    await op("truncate", { path: M + "/log.txt", size: 3 });
    await c.flush();
    ok(B.now("/log.txt") === "one", "truncated by its name");
    B.took();
    ok((await op("write", { h: (await op("open", { path: M + "/old.txt", write: false, trunc: false })).h, pos: 0 }, enc.encode("x"))) === "EBADF", "opened to read: not written");
    const big = await op("create", { path: M + "/big.bin" });
    ok((await op("write", { h: big.h, pos: PAGE_READ_MAX }, enc.encode("x"))) === "EFBIG" && (await op("size", { h: big.h, size: 2 ** 40 })) === "EFBIG", "never larger than what is saved here");
    await op("close", { h: big.h });
    await c.flush(); B.took();
    await put("/a.txt", "a");
    await c.end(false);
    ok(B.now("/a.txt") === "a" && (await op("stat", { path: M + "/a.txt" })) === "EBADF", "the turn's end: what was closed is saved, and nothing more is answered");
  }
  { // ---- the turn's end with a file still being written
    for (const stopped of [false, true]) {
      const B = files(START), { op, c } = open(B);
      const { h } = await op("open", { path: M + "/old.txt", write: true, trunc: true });
      await op("write", { h, pos: 0 }, enc.encode("half"));
      await c.end(stopped);
      ok(B.now("/old.txt") === (stopped ? "old\n" : "half"), stopped ? "a turn stopped: a file it was still writing stays as it was" : "a turn that ended: a file still open is saved as it is", B.now("/old.txt"));
    }
  }
  { // ---- a turn stopped while another goes on: what is open to write may be cut in the middle
    const B = files(START), { op, put, c, told } = open(B);
    const half = await op("open", { path: M + "/old.txt", write: true, trunc: true });
    await op("write", { h: half.h, pos: 0 }, enc.encode("the first li"));
    const made = await op("create", { path: M + "/report.txt" });
    await op("write", { h: made.h, pos: 0 }, enc.encode("some"));
    const idle = await op("open", { path: M + "/data/x.csv", write: true, trunc: false });
    await put("/whole.txt", "all of it");
    c.stopping(true);
    const later = await op("open", { path: M + "/log.txt", write: true, trunc: true });
    await op("write", { h: later.h, pos: 0 }, enc.encode("l"));
    c.stopping(false);
    ok((await op("sync", { h: half.h })) === "ESTALE" && B.now("/old.txt") === "old\n", "open to write as a turn is stopped: its fsync doesn't save it over what is there");
    for (const { h } of [half, made, later, idle]) await op("close", { h });
    await c.flush();
    ok(B.now("/old.txt") === "old\n" && B.now("/old (from Linux).txt") === "the first li" && B.now("/log.txt") === "one\n" && B.now("/log (from Linux).txt") === "l", "…nor its end: the file is as it was, what was written is beside it; one opened before the turn's end likewise", (await B.list("/")).map((e) => e.path));
    ok(B.now("/report.txt") === "some" && B.now("/whole.txt") === "all of it", "one it was making is kept, and one it had finished");
    ok(told.length === 3 && told.filter((t) => /is as it was: a turn was stopped/.test(t)).length === 2 && told.some((t) => /^report\.txt may be unfinished/.test(t)), "the person is told of each", told);
    for (const p of ["/old.txt", "/data/x.csv"]) { const { h } = await op("open", { path: M + p, write: true, trunc: true }); await op("write", { h, pos: 0 }, enc.encode("new")); await op("close", { h }); }
    await c.flush();
    ok(B.now("/old.txt") === "new" && B.now("/data/x.csv") === "new", "opened after that: written as ever", [B.now("/old.txt"), B.now("/data/x.csv")]);
    // (written beside and being renamed over, still open)
    const t = await op("create", { path: M + "/n.tmp" });
    await op("write", { h: t.h, pos: 0 }, enc.encode("par"));
    c.stopping(true); c.stopping(false);
    await op("rename", { from: M + "/n.tmp", to: M + "/notes.md" });
    await op("close", { h: t.h }); await c.flush();
    ok(B.now("/notes.md") === "# Notes\n" && B.now("/notes (from Linux).md") === "par", "renamed while it is still being written: likewise under its new name", B.now("/notes.md"));
    const w = await op("create", { path: M + "/w.tmp" });
    await op("write", { h: w.h, pos: 0 }, enc.encode("# All\n"));
    c.stopping(true); c.stopping(false);
    await op("close", { h: w.h });
    await op("rename", { from: M + "/w.tmp", to: M + "/notes.md" });
    await c.flush();
    ok(B.now("/notes.md") === "# All\n", "closed, and then renamed over another: its program went on to the end, so that is saved", B.now("/notes.md"));
  }
  { // ---- changed by someone else meanwhile
    const B = files(START), { op, c, told } = open(B);
    const { h } = await op("open", { path: M + "/old.txt", write: true, trunc: true });
    await op("write", { h, pos: 0 }, enc.encode("the agent's"));
    B.theirs("/old.txt", "the person's");
    await op("close", { h });
    await c.flush();
    ok(B.now("/old.txt") === "the person's" && B.now("/old (from Linux).txt") === "the agent's" && told.length === 1 && /old\.txt was changed/.test(told[0]) && /old \(from Linux\)\.txt/.test(told[0]), "never over a version it hadn't: saved beside it, and the person is told", [B.now("/old.txt"), told]);
    const x = await op("create", { path: M + "/made.txt" });
    await op("write", { h: x.h, pos: 0 }, enc.encode("mine"));
    B.theirs("/made.txt", "theirs");
    const r = await op("sync", { h: x.h });
    await op("close", { h: x.h });
    await c.flush();
    ok(r === "ESTALE" && B.now("/made.txt") === "theirs" && B.now("/made (from Linux).txt") === "mine", "…nor over a file made at its name meanwhile; its fsync says so", [r, B.now("/made (from Linux).txt")]);
  }
  { // ---- changed since a program read it: what it makes of that isn't written over the change
    const B = files(START), { op, put, cat, c, told } = open(B);
    const over = async (p, t) => { const { h } = await op("open", { path: M + p, write: true, trunc: true }); await op("write", { h, pos: 0 }, enc.encode(t)); await op("close", { h }); await c.flush(); };
    const person = (p, t) => { B.theirs(p, t); c.fresh(); };
    await cat("/old.txt");
    person("/old.txt", "the person's");
    await over("/old.txt", "of the old one");
    ok(B.now("/old.txt") === "the person's" && B.now("/old (from Linux).txt") === "of the old one" && told.length === 1, "read, then changed by the person, then written: saved beside it", [B.now("/old.txt"), told]);
    await over("/old.txt", "of the old one, again");
    ok(B.now("/old.txt") === "the person's" && B.now("/old (from Linux).txt") === "of the old one, again" && B.now("/old (from Linux) (2).txt") === null && told.length === 1, "…and again: in that same file", (await B.list("/")).map((e) => e.path));
    await cat("/old.txt");
    await over("/old.txt", "of the person's");
    ok(B.now("/old.txt") === "of the person's", "…until it is read as it is now", B.now("/old.txt"));
    await cat("/notes.md");
    person("/notes.md", "# Mine\n");
    await put("/notes.tmp", "# Notes, edited\n");
    await op("rename", { from: M + "/notes.tmp", to: M + "/notes.md" });
    await c.flush();
    ok(B.now("/notes.md") === "# Mine\n" && B.now("/notes (from Linux).md") === "# Notes, edited\n", "…a file renamed over it likewise", B.now("/notes.md"));
    await put("/out.csv", "1"); await c.flush();
    person("/out.csv", "1, checked");
    await op("truncate", { path: M + "/out.csv", size: 0 });
    await over("/out.csv", "2");
    ok(B.now("/out.csv") === "1, checked" && B.now("/out (from Linux).csv") === "2", "…and one the agent made, which the person changed", B.now("/out.csv"));
    await cat("/data/x.csv");
    person("/data/x.csv", "a,b\n3,4\n");
    const e = await op("open", { path: M + "/data/x.csv", write: true, trunc: false });
    await op("size", { h: e.h, size: 0 }); await op("write", { h: e.h, pos: 0 }, enc.encode("a\n")); await op("close", { h: e.h }); await c.flush();
    ok(B.now("/data/x.csv") === "a,b\n3,4\n" && B.now("/data/x (from Linux).csv") === "a\n", "…and one emptied once it is open", B.now("/data/x.csv"));
    await cat("/log.txt");
    person("/log.txt", "one\nmine\n");
    const a = await op("open", { path: M + "/log.txt", write: true, trunc: false });
    await op("write", { h: a.h, pos: 9 }, enc.encode("two\n")); await op("close", { h: a.h }); await c.flush();
    ok(B.now("/log.txt") === "one\nmine\ntwo\n", "added to: what is there now is kept, and that is its next version", B.now("/log.txt"));
    const big = "x".repeat(10), r = (person("/two.txt", big), await op("open", { path: M + "/two.txt", write: false, trunc: false }));
    await op("read", { h: r.h, pos: 0, max: 5 });
    person("/two.txt", "y".repeat(10));
    ok((await op("read", { h: r.h, pos: 5, max: 5 })) === "yyyyy", "changed while it is read: the rest is what is there now");
    await over("/two.txt", "xxxxxyyyyy");
    ok(B.now("/two.txt") === "y".repeat(10), "…but what is made of the two isn't written over it", B.now("/two.txt"));
  }
  { // ---- what went beside a file: the version it came from, and never written over by another text
    const B = files({ "/notes.txt": "one\n" }), { c, op, put, cat, told } = open(B), over = async (t) => { await op("create", { path: `${M}/notes.txt.tmp` }).then(async ({ h }) => { await op("write", { h, pos: 0 }, enc.encode(t)); await op("close", { h }); }); return op("rename", { from: `${M}/notes.txt.tmp`, to: `${M}/notes.txt` }); };
    B.onChange(() => c.fresh());
    const add = async (t) => { const { h } = await op("open", { path: `${M}/notes.txt`, write: true, trunc: false }), { size } = await op("fstat", { h }); await op("write", { h, pos: size }, enc.encode(t)); await op("close", { h }); };
    await add("agent 1\n");
    const read = await cat("/notes.txt");
    B.theirs("/notes.txt", "one\nperson 1\n");
    await c.flush();
    ok(read === "one\nagent 1\n" && B.now("/notes (from Linux).txt") === read, "what a program wrote and another read is saved beside the person's change", B.now("/notes (from Linux).txt"));
    await over(read + "agent 2\n");
    await c.flush();
    ok(B.now("/notes.txt") === "one\nperson 1\n" && B.now("/notes (from Linux).txt") === "one\nagent 1\nagent 2\n", "a program's text kept beside the person's keeps the version it came from: what the other made of it goes there too", [B.now("/notes.txt"), B.now("/notes (from Linux).txt")]);
    const next = await cat("/notes.txt");
    B.theirs("/notes.txt", "one\nperson 1\nperson 2\n");
    await over(next + "agent 3\n");
    await c.flush();
    ok(B.now("/notes.txt") === "one\nperson 1\nperson 2\n" && B.now("/notes (from Linux).txt") === "one\nagent 1\nagent 2\n" && B.now("/notes (from Linux) (2).txt") === "one\nperson 1\nagent 3\n" && told.length === 2, "another text to be kept beside it: a file of its own, the first as it was", (await B.list("/")).map((e) => [e.path, B.now(e.path)]));

    // (closed by one program, open in another as it is saved)
    await cat("/notes.txt");
    await add("agent 4\n");
    const { h } = await op("open", { path: `${M}/notes.txt`, write: true, trunc: false });
    B.theirs("/notes.txt", "person 3\n");
    await c.flush();
    const { size } = await op("fstat", { h });
    await op("write", { h, pos: size }, enc.encode("agent 5\n"));
    await op("close", { h });
    await c.flush();
    ok(B.now("/notes.txt") === "person 3\n" && B.now("/notes (from Linux) (3).txt") === "one\nperson 1\nperson 2\nagent 4\nagent 5\n", "a program that has it open meanwhile writes on in the file beside it", (await B.list("/")).map((e) => [e.path, B.now(e.path)]));

    for (let i = 0; i < 25; i++) { const x = await op("open", { path: `${M}/notes.txt`, write: true, trunc: true }); await op("write", { h: x.h, pos: 0 }, enc.encode(`round ${i};`)); await op("close", { h: x.h }); await c.flush(); }
    const beside = (await B.list("/")).filter((e) => /from Linux/.test(e.path));
    ok(B.now("/notes.txt") === "person 3\n" && beside.length === 20 && beside.some((e) => B.now(e.path) === "round 24;") && beside.some((e) => /agent 1/.test(B.now(e.path))), "written over and over, never read again: twenty files at most, the last text in the last", beside.length);
    ok(told.length === 20 && told.filter((t) => /20 such files.*replaces what is in this last one/.test(t)).length === 1 && /20 such files/.test(told.at(-1)), "…and the person is told of that, with the last of them", told.at(-1));
  }
  { // ---- written in place, over a version that wasn't read
    const B = files({ "/f.txt": "abc\n", "/g.txt": "abc\n" }), { c, op, cat, told } = open(B);
    B.onChange(() => c.fresh());
    const at = async (p, pos, t) => { const { h } = await op("open", { path: M + p, write: true, trunc: false }); await op("write", { h, pos }, enc.encode(t)); await op("close", { h }); await c.flush(); };
    await cat("/f.txt");
    B.theirs("/f.txt", "xyz\nmore\n");
    await at("/f.txt", 0, "ABC");
    ok(B.now("/f.txt") === "xyz\nmore\n" && /^ABC\n/.test(B.now("/f (from Linux).txt")) && told.length === 1, "read, changed by the person, then written in place: the person's stays, the other is beside it, and it is said", [B.all(), told]);
    await cat("/f.txt");
    await at("/f.txt", 0, "ABC");
    ok(B.now("/f.txt") === "ABC\nmore\n" && told.length === 1, "…read as it is now, then written in place: that is its next version", B.all());
    B.theirs("/f.txt", "ABC\nmore of it\n");
    await op("truncate", { path: `${M}/f.txt`, size: 4 });
    await c.flush();
    ok(B.now("/f.txt") === "ABC\nmore of it\n" && told.length === 2, "…cut short without a look: likewise", B.all());
    await cat("/g.txt");
    B.theirs("/g.txt", "abc\nperson\n");
    await at("/g.txt", 11, "agent\n");
    await at("/g.txt", 0, "ABC");
    ok(B.now("/g.txt") === "abc\nperson\nagent\n", "added to without a look at the person's change: that isn't one, so it isn't written over either", B.all());
  }
  { // ---- a complete text stays while the next one is written
    for (const how of ["stopped", "stopped while another goes on", "ended"]) {
      const B = files({ "/f.txt": "abc" }), { c, op, put, told } = open(B), over = async (t) => { const { h } = await op("open", { path: `${M}/f.txt`, write: true, trunc: true }); if (t) await op("write", { h, pos: 0 }, enc.encode(t)); return h; };
      await op("close", { h: await over("first") });
      const h = await over("");
      await sleep(SETTLE * 3);
      const mid = B.now("/f.txt");
      if (how !== "stopped") await op("write", { h, pos: 0 }, enc.encode("sec"));
      if (how === "stopped while another goes on") { c.stopping(true); await op("close", { h }); c.stopping(false); await c.flush(); } else await c.end(how === "stopped");
      ok(mid === "first" && B.now("/f.txt") === (how === "ended" ? "sec" : "first") && B.now("/f (from Linux).txt") === (how === "stopped while another goes on" ? "sec" : null), `closed, then opened anew and ${how}: ${how === "ended" ? "each saved, the last there" : "the complete text is the file"}`, [mid, B.all(), told]);
    }
    const B = files({ "/f.txt": "abc" }), { c, op } = open(B), a = await op("open", { path: `${M}/f.txt`, write: true, trunc: true });
    await op("write", { h: a.h, pos: 0 }, enc.encode("first"));
    await op("close", { h: a.h });
    await op("open", { path: `${M}/f.txt`, write: true, trunc: true });
    await c.end(true);
    ok(B.now("/f.txt") === "first", "…stopped at once: the complete text, not yet saved, is", B.now("/f.txt"));
    const D = files({ "/log.txt": "one\n" }), d = open(D), idle = await d.op("open", { path: `${M}/log.txt`, write: true, trunc: false }), add = async (h, t) => { const { size } = await d.op("fstat", { h }); await d.op("write", { h, pos: size }, enc.encode(t)); };
    const x = await d.op("open", { path: `${M}/log.txt`, write: true, trunc: false });
    await add(x.h, "two\n"); await d.op("close", { h: x.h }); await d.c.flush();
    ok(D.now("/log.txt") === "one\ntwo\n", "open in another program that writes nothing: saved all the same", D.now("/log.txt"));
    await add(idle.h, "thr");
    const y = await d.op("open", { path: `${M}/log.txt`, write: true, trunc: false });
    await add(y.h, "|four\n"); await d.op("close", { h: y.h }); await d.c.end(true);
    ok(D.now("/log.txt") === "one\ntwo\n" && D.now("/log (from Linux).txt") === "one\ntwo\nthr|four\n" && d.told.length === 1, "stopped while one program writes it and another has finished: what was finished is kept, beside it", [D.all(), d.told]);
  }
  { // ---- written on while it is being saved
    for (const open2 of [false, true]) {
      const B = files({ "/f.txt": "abc\n" }), { c, op, told } = open(B), over = async (t) => { const { h } = await op("open", { path: `${M}/f.txt`, write: true, trunc: true }); await op("write", { h, pos: 0 }, enc.encode(t)); return h; };
      await op("close", { h: await over("first\n") });
      let h;
      B.before = async () => { B.theirs("/f.txt", "person\n"); h = await over("second\n"); if (!open2) await op("close", { h }); };
      await c.flush();
      if (open2) { await op("write", { h, pos: 7 }, enc.encode("third\n")); await op("close", { h }); await c.flush(); }
      ok(B.now("/f.txt") === "person\n" && B.now("/f (from Linux).txt") === (open2 ? "second\nthird\n" : "second\n") && told.length === 1, `a second text ${open2 ? "being written" : "closed"} while the first turns out not to fit: the person's stays, and the second is beside it`, [B.all(), told]);
    }
    const D = files({ "/f.txt": "abc\n" }), d = open(D), put = async (t, pos) => { const { h } = await d.op("open", { path: `${M}/f.txt`, write: true, trunc: !pos }); await d.op("write", { h, pos }, enc.encode(t)); return h; };
    await d.op("close", { h: await put("first\n", 0) });
    let synced;
    D.before = async () => { D.theirs("/f.txt", "person\n"); synced = d.op("sync", { h: await put("second\n", 6) }); };
    await d.c.flush();
    ok((await synced) === null && D.now("/f (from Linux).txt") === "first\nsecond\n", "an fsync that comes just then: answered once that is saved, where it is now", D.all());
    const B = files({ "/f.txt": "abc\n" }), { c, op } = open(B), a = await op("open", { path: `${M}/f.txt`, write: true, trunc: true });
    await op("write", { h: a.h, pos: 0 }, enc.encode("first\n")); await op("close", { h: a.h });
    B.before = async () => { const b = await op("open", { path: `${M}/f.txt`, write: true, trunc: true }); await op("write", { h: b.h, pos: 0 }, enc.encode("second\n")); await op("close", { h: b.h }); };
    await c.flush();
    ok(B.now("/f.txt") === "second\n" && B.all().length === 1, "…and while it is saved as it should be: one after the other", B.all());
  }
  { // ---- read by another program once a text was made: that text isn't of what it read
    const B = files({ "/f.txt": "one\n" }), { c, op, put, cat } = open(B);
    B.onChange(() => c.fresh());
    await cat("/f.txt");
    await put("/f.tmp", "one\nagent\n");
    B.theirs("/f.txt", "one\nperson\n");
    await cat("/f.txt");
    await op("rename", { from: `${M}/f.tmp`, to: `${M}/f.txt` });
    await c.flush();
    ok(B.now("/f.txt") === "one\nperson\n" && B.now("/f (from Linux).txt") === "one\nagent\n", "written beside, the file then changed and read by another program, then renamed over it: the person's stays", B.all());
    const old = await cat("/f.txt"), { h } = await op("open", { path: `${M}/f.txt`, write: true, trunc: false });
    await op("write", { h, pos: old.length }, enc.encode("more\n")); await op("close", { h });
    const got = await cat("/f.txt");
    await put("/f.tmp", got + "and more\n");
    await c.flush();
    await op("rename", { from: `${M}/f.tmp`, to: `${M}/f.txt` });
    await c.flush();
    ok(B.now("/f.txt") === "one\nperson\nmore\nand more\n", "…read before it was saved, and renamed over it once it is: its next version", B.all());
  }
  { // ---- an open file is its text, whatever becomes of its name
    const B = files({ "/old.txt": "old text\n" }), shut = { on: false }, { c, op, put } = open(B, { may: () => (shut.on ? "off" : "write") }), look = async (p) => (await op("open", { path: M + p, write: false, trunc: false })).h, all = (h) => op("read", { h, pos: 0, max: 100 });
    B.onChange(() => c.fresh());
    await put("/a.txt", "of a\n"); await c.flush();
    const r1 = await look("/a.txt"), r2 = await look("/a.txt");
    await op("read", { h: r1, pos: 0, max: 2 });
    await op("rename", { from: `${M}/a.txt`, to: `${M}/b.txt` });
    ok((await all(r1)) === "of a\n" && (await all(r2)) === "of a\n" && (await op("fstat", { h: r2 })).size === 5, "open, then renamed: read on under its new name", [await all(r1), await all(r2)]);
    const r3 = await look("/old.txt"), r4 = await look("/old.txt");
    await op("read", { h: r3, pos: 0, max: 2 });
    await put("/t.tmp", "new\n");
    await op("rename", { from: `${M}/t.tmp`, to: `${M}/old.txt` });
    const before = [await all(r3), await all(r4)];
    await c.flush();
    ok(before.join() === "old text\n,old text\n" && (await all(r3)) === "old text\n" && (await op("fstat", { h: r3 })).size === 9 && B.now("/old.txt") === "new\n", "open, then another file renamed over it: it keeps what it had, before that is saved and after", [before, await all(r3)]);
    {
      // (replaced while a read of it is on its way)
      const D = files({ "/f.txt": "old text\n" }), d = open(D), slow = D.read;
      const { h } = await d.op("open", { path: `${M}/f.txt`, write: false, trunc: false });
      let go;
      await d.put("/f.tmp", "new\n");
      D.read = (p) => { D.read = slow; return new Promise((r) => { go = () => r(slow(p)); }); };
      const reading = d.op("read", { h, pos: 0, max: 100 });
      await sleep(5);
      d.c.fresh();
      await d.op("rename", { from: `${M}/f.tmp`, to: `${M}/f.txt` });
      await d.c.flush(); go();
      const got = await reading;
      ok(got === "old text\n" && D.now("/f.txt") === "new\n", "…also what it was just being asked for", got);
    }
    {
      // (the file beside another, which the person gave another name; then one more is made beside it, under that name)
      const D = files({ "/f.txt": "one\n" }), d = open(D), anew = async (t) => { const { h } = await d.op("open", { path: `${M}/f.txt`, write: true, trunc: true }); await d.op("write", { h, pos: 0 }, enc.encode(t)); await d.op("close", { h }); await d.c.flush(); };
      D.onChange(() => d.c.fresh());
      await d.cat("/f.txt"); D.theirs("/f.txt", "the person's\n"); await anew("two\n");
      const { h } = await d.op("open", { path: `${M}/f (from Linux).txt`, write: false, trunc: false }), first = await d.op("read", { h, pos: 0, max: 100 });
      D.theirMove("/f (from Linux).txt", "/kept.txt"); await anew("three\n");
      const then = await d.op("read", { h, pos: 0, max: 100 });
      ok(first === "two\n" && then === "two\n" && J(D.all().sort()) === J([["/f (from Linux).txt", "three\n"], ["/f.txt", "the person's\n"], ["/kept.txt", "two\n"]]), "…also when the file it has open is given another name, and another comes to have its name", [first, then, D.all()]);
    }
    const w = await op("open", { path: `${M}/b.txt`, write: true, trunc: false });
    await op("remove", { path: `${M}/b.txt` });
    await op("write", { h: w.h, pos: 5 }, enc.encode("more\n"));
    ok((await all(r1)) === "of a\nmore\n" && (await op("stat", { path: `${M}/b.txt` })) === "ENOENT", "open in two programs, then removed: both have the one text still", await all(r1));
    await op("close", { h: w.h }); await c.flush();
    ok(B.now("/b.txt") === null, "…and it doesn't come back", B.all());
    const r5 = await look("/old.txt"), first = await all(r5);
    B.theirMove("/old.txt", null);
    ok(first === "new\n" && (await all(r5)) === "new\n" && (await look("/old.txt")) === undefined, "removed by the person while it is read: read to its end", await all(r5));
    await put("/old.txt", "another\n");
    ok((await all(r5)) === "new\n", "…also once a program made another file of that name", await all(r5));
    shut.on = true;
    ok((await all(r3)) === "ENOENT" && (await op("fstat", { h: r3 })) === "ENOENT" && (await all(r5)) === "ENOENT", "closed to the chat: not read on, whoever has it open", [await all(r3), await all(r5)]);
  }
  { // ---- names
    const B = files(START), { op, put, c } = open(B);
    const r = [await op("remove", { path: M + "/old.txt" }), await op("rename", { from: M + "/old.txt", to: M + "/moved.txt" }), await op("remove", { path: M + "/data" })];
    ok(J(r) === J(["EACCES", "EACCES", "EACCES"]) && !B.took().length, "what was there before isn't removed or renamed", r);
    // (as an editor saves: written beside, then renamed over the old one)
    await put("/old.txt.tmp", "edited");
    ok((await op("rename", { from: M + "/old.txt.tmp", to: M + "/old.txt" })) === null, "a file of its own renamed over one that was there");
    await c.flush();
    ok(B.now("/old.txt") === "edited" && B.now("/old.txt.tmp") === null && J(B.took()) === J(["write /old.txt agent:a"]), "…is one new version of that one", B.by);
    await put("/m.txt", "m"); await c.flush();
    ok((await op("rename", { from: M + "/m.txt", to: M + "/m2.txt" })) === null && B.now("/m2.txt") === "m" && B.now("/m.txt") === null, "one it made and saved: renamed");
    ok((await op("remove", { path: M + "/m2.txt" })) === null && B.now("/m2.txt") === null && B.took().at(-1) === "trash /m2.txt", "…and removed, to the Trash");
    await put("/k.txt", "k"); await c.flush();
    B.theirs("/k.txt", "the person's now"); c.fresh();
    ok((await op("remove", { path: M + "/k.txt" })) === "EACCES" && B.now("/k.txt") === "the person's now", "one it made that the person changed since: not removed");
    // (…nor renamed: over a file that is there, open to write or not, or to a name of its own)
    for (const [how, to, write, late] of [["over another file", "/b.txt"], ["to a name nothing has", "/free.txt"], ["over another file, open to write", "/b.txt", true], ["over another file, changed just then", "/b.txt", false, true]]) {
      const D = files({ "/b.txt": "original" }), d = open(D);
      D.onChange(() => { if (!late) d.c.fresh(); });
      await d.put("/a.txt", "draft"); await d.c.flush();
      if (late) await d.cat("/a.txt");
      D.theirs("/a.txt", "remote");
      const w = write && (await d.op("open", { path: M + "/a.txt", write: true, trunc: false })), r = await d.op("rename", { from: M + "/a.txt", to: M + to });
      if (w) await d.op("close", { h: w.h });
      await d.c.flush(); await d.c.end(false);
      ok(r === "EACCES" && J(D.all().sort()) === J([["/a.txt", "remote"], ["/b.txt", "original"]]), `one it made that the person changed since, renamed ${how}: refused, and both are as they were`, [r, D.all()]);
    }
    B.took();
    ok((await op("mkdir", { path: M + "/dir" })) === null && (await op("mkdir", { path: M + "/dir" })) === "EEXIST" && (await op("mkdir", { path: M + "/no/dir" })) === "ENOENT", "a folder made; not twice, nor in one that isn't there");
    await put("/dir/f.txt", "f"); await c.flush();
    ok((await op("remove", { path: M + "/dir" })) === "ENOTEMPTY" && (await op("remove", { path: M + "/dir/f.txt" })) === null && (await op("remove", { path: M + "/dir" })) === null, "…removed once it is empty");
    ok((await op("create", { path: M + "/Cloud/v1/x.txt" })) === "EACCES" && (await op("create", { path: M + "/Trash/x.txt" })) === "ENOENT" && (await op("create", { path: CLOUD_ROOT + "/x.txt" })) === "EACCES" && (await op("create", { path: M + "/old.txt" })) === "EEXIST", "nothing made in a mounted volume, in the Trash or beside My files, nor over a file that is there");
  }
  { // ---- the page's side: who is at work, and what they may
    const B = files(START), level = {}, made = [], told = [];
    let on = true;
    const side = linuxCloudSide({
      on: () => on, mine: () => B, may: (chat, _l, p) => (p.startsWith("/shut") && chat === "one" ? "off" : level[chat] ?? "write"), how: () => "Ask.", told: (t) => told.push(t),
      save: (by, p, b, base) => saver(B, by.actor)(p, b, base), make: async (...a) => { const c = new LinuxCloud(...a); made.push(c); return c; },
    });
    const claude = { chat: "one", agent: "claude", actor: "agent:claude-in-browser" }, codex = { chat: "two", agent: "codex", actor: "agent:codex-in-browser" }, claude2 = { ...claude, chat: "three" };
    const op = async (who, name, args, body) => { const r = await side.op({ op: name, args, ...(body ? { body: enc.encode(body) } : {}) }, who); return "code" in r ? r.code : "bytes" in r ? dec.decode(r.bytes) : r.value; };
    const write = async (who, p, t) => { const o = await op(who, "create", { path: M + p }); if (typeof o === "string") return o; const w = await op(who, "write", { h: o.h, pos: 0 }, t); await op(who, "close", { h: o.h }); return w ?? "done"; };
    ok((await write([claude], "/c.txt", "c")) === "done", "an agent at work writes");
    ok((await op([claude, codex], "stat", { path: M + "/c.txt" })).ro && J(B.took()) === J(["create /c.txt agent:claude-in-browser"]), "another agent starts: what was written before is saved first, by the one that wrote it", B.by);
    ok((await write([claude, codex], "/d.txt", "d")) === "EACCES" && (await op([claude, codex], "stat", { path: M + "/notes.md" })).ro, "both agents at work: read, never written");
    side.ended(false, [codex]);
    ok(made.length === 1 && (await write([codex], "/d.txt", "d")) === "done", "one of them alone again: it writes");
    await side.flush();
    ok(J(B.took()) === J(["create /d.txt agent:codex-in-browser"]), "…credited to it", B.by);
    ok((await write([claude, claude2], "/e.txt", "e")) === "done", "two chats of one agent: written");
    await side.flush(); B.took();
    ok((await op([claude2], "stat", { path: M + "/shut/s.txt" })).size === 5 && (await op([claude, claude2], "stat", { path: M + "/shut/s.txt" })) === "ENOENT", "a folder off for one chat at work: there for neither");
    level.three = "read";
    ok((await write([claude, claude2], "/f.txt", "f")) === "EACCES" && (await write([claude], "/f.txt", "f")) === "done", "one of the chats only reads: nothing is written while it works");
    level.one = "write";
    const w = await op([claude], "open", { path: M + "/f.txt", write: true, trunc: false });
    level.one = "read";
    ok((await op([claude], "write", { h: w.h, pos: 0 }, "g")) === "EACCES" && (await op([claude], "size", { h: w.h, size: 0 })) === "EACCES", "turned to reading while a file is open to write: not written from then on");
    level.one = "write";
    level.three = "off";
    ok((await op([claude2], "stat", { path: M + "/notes.md" })) === "EACCES" && (await op([claude2], "list", { path: CLOUD_ROOT })).length === 0, "My files off for the chat: nothing is there");
    level.three = "write";
    const was = await op([claude], "stat", { path: M + "/notes.md" });
    B.theirs("/notes.md", "# New\n");
    await sleep(5);
    const n = await op([claude], "open", { path: M + "/notes.md", write: false, trunc: false });
    ok((await op([claude], "read", { h: n.h, pos: 0, max: 100 })) === "# New\n" && was.size === 8 && (await op([claude], "stat", { path: M + "/notes.md" })).size === 6, "changed by the person: measured and read as it is now");
    // (Stop for one of two chats: said to the one file system they share, also when that is made only then)
    const x = await op([claude, claude2], "open", { path: M + "/old.txt", write: true, trunc: true });
    await op([claude, claude2], "write", { h: x.h, pos: 0 }, "hal");
    side.stopping();
    await op([claude2], "close", { h: x.h });
    side.ended(true, [claude2], false);
    await side.flush();
    ok(B.now("/old.txt") === "old\n" && B.now("/old (from Linux).txt") === "hal", "one of two chats stopped in the middle of a file: it is as it was", B.now("/old.txt"));
    side.stopping(); side.stopping();
    side.ended(true, [], true);
    ok((await op([claude2], "stat", { path: M + "/old.txt" })).size === 4 && made.length === 1, "two stopped at once: the file system goes with the last");
    side.ended(false, [], false);
    await sleep(20);
    side.stopping();
    const y = await op([claude], "open", { path: M + "/log.txt", write: true, trunc: true });
    await op([claude], "write", { h: y.h, pos: 0 }, "h"); await op([claude], "close", { h: y.h }); await side.flush();
    side.ended(true, [claude], false);
    const again = async (t) => { const z = await op([claude], "open", { path: M + "/data/x.csv", write: true, trunc: true }); await op([claude], "write", { h: z.h, pos: 0 }, t); await op([claude], "close", { h: z.h }); await side.flush(); return B.now("/data/x.csv") === t; };
    ok(await again("1"), "…and once that turn is over, files are written as ever", B.now("/data/x.csv"));
    ok(made.length === 2 && B.now("/log.txt") === "one\n", "made while a turn is being stopped: it knows", [made.length, B.now("/log.txt")]);
    side.ended(false, [], false);
    await sleep(20);
    side.stopping(); side.ended(true, [], false);
    ok(await again("2"), "…also in the next turn, after the only one was stopped", B.now("/data/x.csv"));
    side.ended(false, [], false);
    await sleep(20);
    ok(B.subs.size === 0 && (await op([claude], "read", { h: n.h, pos: 0, max: 100 })) === "ESTALE" && made.length === 4, "the last turn over: let go of, and a file left open is no longer that one in the next", [B.subs.size, made.length]);
    on = false;
    ok((await op([claude], "stat", { path: M + "/notes.md" })) === "EACCES", "My files turned off, or another account's: nothing is there");
  }
} catch (e) { fails++; console.log("FAIL the run threw: " + String(e?.stack ?? e).slice(0, 700)); }
console.log(fails ? `${fails} of ${checks} FAILED` : `${checks}/${checks} passed`);
process.exit(fails ? 1 : 0);
