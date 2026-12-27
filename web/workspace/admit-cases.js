// The workspace's admit option (plan-bash-shell r3 §2.3, §9.1: "admit covers every identity"), in a real
// browser: for each verb, admit is asked about every path the grant check needs, holding the lock, before
// anything changes; a grant covering only one of the paths is refused, with nothing changed; a folder grant
// names the folder's fid and follows it; agents never get admit.  Run by test-workspace-admit.mjs.
import * as W from "./ws.js";

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

// A folder grant, as ShellHost's principals make one: admitted if the entry, or a folder above it, is one of the
// granted folders, by fid (design/capabilities.md §6).  `seen` records every check.  The refusal is an object of
// its own, so a test can tell it is what the verb rejected with.
// (an OutOfScope: the one refusal list() leaves an entry out for; anything else is list's error)
class Refused extends W.OutOfScope {}
function grant(...fids) {
  const g = new Set(fids), seen = [];
  const admit = (c) => {
    seen.push({ op: c.op, role: c.role, path: c.path, entry: c.entry?.path ?? null, chain: c.chain.map((e) => e.path) });
    const ok = c.chain.some((e) => g.has(e.fid)) || (c.entry?.kind === "folder" && g.has(c.entry.fid));
    if (!ok) throw new Refused(`EACCES ${c.path}`);
  };
  return { admit, seen, g };
}

export async function run() {
  const out = [];
  const check = (ok, what) => out.push([!!ok, what]);
  // (a case that throws is a failed check, said, not a lost run)
  try {
    await cases(check);
  } catch (e) {
    check(false, `the cases threw: ${e?.constructor?.name}: ${e?.message}`);
  }
  return out;
}

async function cases(check) {
  localStorage.clear();
  const w = await W.Workspace.open({ name: "admit-cases", mainName: "admit-cases-main" });
  const A = await w.mkdir("/A"), B = await w.mkdir("/B");
  await w.create("/A/f.txt", { content: enc("a") });
  await w.create("/B/g.txt", { content: enc("b") });
  const nOps = async () => (await w.ops()).length;
  // (a refusal: rejects with admit's own object, and the workspace's op log is unchanged)
  async function refused(what, f) {
    const before = await nOps();
    let err = null;
    try { await f(); } catch (e) { err = e; }
    const after = await nOps();
    check(err instanceof Refused && after === before, `${what}: refused with admit's error, nothing logged (${err?.constructor?.name}: ${err?.message}; ops ${before} -> ${after})`);
    return err;
  }

  // ---- stat: present and absent, refused alike (an absent path in B isn't told apart from a present one)
  {
    const a = grant(A.fid);
    check((await w.stat("/A/f.txt", { admit: a.admit }))?.path === "/A/f.txt", "stat in the granted folder answers");
    await refused("stat of a file outside the grant", () => w.stat("/B/g.txt", { admit: a.admit }));
    await refused("stat of an absent path outside the grant", () => w.stat("/B/none.txt", { admit: a.admit }));
    const s = a.seen.find((x) => x.path === "/B/none.txt");
    check(s && s.entry === null && s.chain.join() === "/B", `the absent path's check carries the folders above it: ${JSON.stringify(s)}`);
  }

  // ---- readUpTo
  {
    const a = grant(A.fid);
    check(dec((await w.readUpTo("/A/f.txt", 100, { admit: a.admit })).content) === "a", "readUpTo in the grant reads");
    await refused("readUpTo outside the grant", () => w.readUpTo("/B/g.txt", 100, { admit: a.admit }));
  }

  // ---- list: the folder refused whole; with the top admitted, entries outside the grant left out
  {
    const a = grant(A.fid);
    check((await w.list("/A", { admit: a.admit })).map((e) => e.path).join() === "/A/f.txt", "list of the granted folder");
    await refused("list of a folder outside the grant", () => w.list("/B", { admit: a.admit }));
    const top = (c) => { if (c.path === "/" && c.role === "target") return; a.admit(c); };
    const all = (await w.list("/", { recursive: true, admit: top })).map((e) => e.path).sort();
    check(all.join() === "/A,/A/f.txt", `a recursive list from the top shows only what the grant covers: ${all}`);
  }

  // ---- list: only an out-of-scope refusal leaves an entry out; a revocation or a fault in a child's check is list's error
  {
    class Revoked extends Error {}
    let n = 0;
    const revokeAtChild = (c) => { if (c.role === "child" && ++n === 1) throw new Revoked("revoked at a child"); };
    let err = null;
    try { await w.list("/A", { admit: revokeAtChild }); } catch (e) { err = e; }
    check(err instanceof Revoked, `a child's check that throws anything but OutOfScope fails the list, never hides the entry (${err?.constructor?.name})`);
    err = null;
    try { await w.list("/", { recursive: true, admit: (c) => { if (c.role === "child" && c.path === "/A/f.txt") throw new TypeError("a fault"); } }); } catch (e) { err = e; }
    check(err instanceof TypeError, `and a fault in a recursive list's child check too (${err?.constructor?.name})`);
  }

  // ---- read: admitted, then the entry and its contents in the same locked hold
  {
    const a = grant(A.fid);
    await w.create("/B/doc.board.json", { content: { title: "b", nodes: [] } });
    check((await w.read("/A/f.txt", { admit: a.admit })).entry.path === "/A/f.txt", "read in the grant answers");
    await refused("read of a document outside the grant", () => w.read("/B/doc.board.json", { admit: a.admit }));
    const s = a.seen.find((x) => x.op === "read" && x.path === "/B/doc.board.json");
    check(s && s.role === "target" && s.entry === "/B/doc.board.json", `read's admit is given the entry: ${JSON.stringify(s)}`);
    // (holding the lock: a change waiting for it runs only after the read is done)
    let order = [];
    const slow = (c) => { order.push("admit"); };
    const reading = w.read("/A/f.txt", { admit: slow }).then(() => order.push("read done"));
    const writing = w.write("/A/f.txt", enc("a3")).then(() => order.push("write done"));
    await Promise.all([reading, writing]);
    check(order.join() === "admit,read done,write done", `read with admit holds the lock: a write asked meanwhile waits for it (${order})`);
    const ag = w.forAgent("agent:test");
    check((await ag.read("/B/doc.board.json", { admit: () => { throw new Refused("never"); } })).entry.path === "/B/doc.board.json", "an agent's read ignores admit");
  }

  // ---- create: the destination, by the folders above it, including a parent that isn't there yet
  {
    const a = grant(A.fid), b = grant(B.fid);
    await refused("create in a folder outside the grant", () => w.create("/B/new.txt", { content: enc("x"), admit: a.admit }));
    check(!(await w.stat("/B/new.txt")), "nothing made");
    await refused("create under an absent folder outside the grant", () => w.create("/B/sub/new.txt", { content: enc("x"), admit: a.admit }));
    check(!(await w.stat("/B/sub")), "the absent folder isn't made either");
    const e = await w.create("/B/sub/new.txt", { content: enc("x"), admit: b.admit });
    const s = b.seen.find((x) => x.op === "create");
    check(e.path === "/B/sub/new.txt" && s.role === "target" && s.entry === null && s.chain.join() === "/B", `create under an absent folder, granted by the folder above it: ${JSON.stringify(s)}`);
  }

  // ---- mkdir
  {
    const a = grant(A.fid);
    await refused("mkdir outside the grant", () => w.mkdir("/B/d1/d2", { admit: a.admit }));
    check(!(await w.stat("/B/d1")), "no folder made");
    check((await w.mkdir("/A/d1/d2", { admit: a.admit })).path === "/A/d1/d2", "mkdir inside the grant");
  }

  // ---- write
  {
    const a = grant(A.fid);
    await refused("write outside the grant", () => w.write("/B/g.txt", enc("changed"), { admit: a.admit }));
    check(dec((await w.readUpTo("/B/g.txt", 100)).content) === "b", "the file is unchanged");
    const before = (await w.stat("/A/f.txt")).rev;
    check((await w.write("/A/f.txt", enc("a2"), { admit: a.admit })).rev === before + 1, "write inside the grant");
  }

  // ---- rename: both ends; a grant on one of them only is refused, either way round
  {
    const a = grant(A.fid), b = grant(B.fid), ab = grant(A.fid, B.fid);
    await refused("rename into a folder outside the grant (source granted)", () => w.rename("/A/f.txt", "/B/f.txt", { admit: a.admit }));
    await refused("rename out of a folder outside the grant (destination granted)", () => w.rename("/A/f.txt", "/B/f.txt", { admit: b.admit }));
    check((await w.stat("/A/f.txt")) && !(await w.stat("/B/f.txt")), "nothing moved");
    const roles = b.seen.filter((x) => x.op === "rename").map((x) => `${x.role}:${x.path}`);
    check(roles[0] === "source:/A/f.txt", `the source is asked first: ${roles}`);
    await w.rename("/A/f.txt", "/B/f.txt", { admit: ab.admit });
    const both = ab.seen.filter((x) => x.op === "rename").map((x) => `${x.role}:${x.path}`).join();
    check(both === "source:/A/f.txt,destination:/B/f.txt" && (await w.stat("/B/f.txt")), `rename with both ends granted: ${both}`);
    await w.rename("/B/f.txt", "/A/f.txt");
  }

  // ---- duplicate: both ends, the destination once it is chosen
  {
    const a = grant(A.fid), b = grant(B.fid), ab = grant(A.fid, B.fid);
    await refused("duplicate into a folder outside the grant", () => w.duplicate("/A/f.txt", "/B/copy.txt", { admit: a.admit }));
    await refused("duplicate out of a folder outside the grant", () => w.duplicate("/A/f.txt", "/B/copy.txt", { admit: b.admit }));
    check(!(await w.stat("/B/copy.txt")), "no copy made");
    await w.duplicate("/A/f.txt", "/B/copy.txt", { admit: ab.admit });
    const both = ab.seen.filter((x) => x.op === "duplicate").map((x) => `${x.role}:${x.path}`).join();
    check(both === "source:/A/f.txt,destination:/B/copy.txt", `duplicate with both ends granted: ${both}`);
    const c = grant(A.fid);
    await w.duplicate("/A/f.txt", undefined, { admit: c.admit });
    const chosen = c.seen.filter((x) => x.role === "destination").map((x) => x.path);
    check(chosen.length === 1 && chosen[0].startsWith("/A/f (2)"), `a chosen name is asked about too: ${chosen}`);
  }

  // ---- duplicate's expect: the source entry by identity, and the revision of the very record cloned, checked holding
  // the lock before the destination is asked about; a mismatch is a conflict, nothing made (a notebook, a board, a file)
  {
    const docs = [
      ["/A/n.ipynb", { cells: [{ cell_type: "code", source: "1", outputs: [] }] }, (i) => ({ cells: [{ cell_type: "code", source: String(i % 10), outputs: [] }] }), (i) => ({ cells: Array.from({ length: 20 + i }, () => ({ cell_type: "code", source: "y".repeat(50), outputs: [] })) })],
      ["/A/b.board.json", { title: "b", nodes: [] }, (i) => ({ title: "c", nodes: [], n: i }), (i) => ({ title: "b", nodes: [], big: "z".repeat(500 + i) })],
    ];
    let k = 0;
    const expectOf = async (p) => { const r = await w.read(p); return { kind: r.entry.kind, ref: r.entry.ref, fid: r.entry.fid, created: r.entry.created, rev: r.rev }; };
    for (const [p, first, small, large] of docs) {
      const kind = p.endsWith(".ipynb") ? "notebook" : "board", ext = kind === "notebook" ? ".ipynb" : ".board.json";
      const to = () => `/A/seam-${++k}${ext}`;
      await w.create(p, { content: first });
      const tries = [
        ["an in-place, record-only edit", async () => { const r = await w.read(p); await w.write(p, small(k), { base: r.rev }); }],
        ["a larger edit", async () => { const r = await w.read(p); await w.write(p, large(k), { base: r.rev }); }],
        ["a replacement (removed, made again: another ref)", async () => { await w.remove(p); await w.create(p, { content: first }); }],
      ];
      for (const [what, change] of tries) {
        const x = await expectOf(p);
        await change();
        const d = to(), a = grant(A.fid);
        let err = null;
        try { await w.duplicate(p, d, { admit: a.admit, expect: x }); } catch (e) { err = e; }
        check(err instanceof W.WorkspaceError && err.code === "conflict" && !(await w.stat(d)) && !a.seen.some((s) => s.role === "destination"),
          `duplicate's expect, a ${kind}: ${what} between the expected rev and the copy is a conflict, nothing made, the destination never asked (${err?.code}: ${err?.message})`);
      }
      // (a replacement at the SAME revision: only the identity tells it from the record expected)
      {
        const q = p.replace(/(\.ipynb|\.board\.json)$/, "-same$1");
        await w.create(q, { content: first });
        const x = await expectOf(q);
        await w.remove(q);
        await w.create(q, { content: first });
        const now = await expectOf(q), d = to();
        let err = null;
        try { await w.duplicate(q, d, { expect: x }); } catch (e) { err = e; }
        check(now.rev === x.rev && now.ref !== x.ref && err instanceof W.WorkspaceError && err.code === "conflict" && !(await w.stat(d)),
          `duplicate's expect, a ${kind} replaced by another at the same revision (${x.rev} and ${now.rev}): a conflict, nothing made (${err?.code}: ${err?.message})`);
      }
      const x = await expectOf(p), d = to();
      await w.duplicate(p, d, { expect: x });
      const src = await w.read(p), got = await w.read(d);
      check(got.entry.kind === kind && JSON.stringify(kind === "notebook" ? got.content.cells : got.content) === JSON.stringify(kind === "notebook" ? src.content.cells : src.content), `duplicate's expect, a ${kind} unchanged: copied`);
      const d2 = to(), old = await expectOf(p);
      await w.write(p, small(k + 100), { base: old.rev });
      await w.duplicate(p, d2);
      check((await w.stat(d2))?.kind === kind, `a ${kind}'s duplicate without expect: as before (the file browser's Duplicate)`);
    }
    await w.create("/A/seam.txt", { content: enc("one") });
    const f0 = await w.stat("/A/seam.txt"), x = { kind: f0.kind, ref: f0.ref, fid: f0.fid, created: f0.created, rev: f0.rev ?? 0 };
    await w.write("/A/seam.txt", enc("two"), { base: f0.rev, fid: f0.fid });
    let err = null;
    try { await w.duplicate("/A/seam.txt", "/A/seam-copy.txt", { expect: x }); } catch (e) { err = e; }
    check(err instanceof W.WorkspaceError && err.code === "conflict" && !(await w.stat("/A/seam-copy.txt")), `a file through the same seam: a changed rev is a conflict, nothing made (${err?.code})`);
    await w.duplicate("/A/seam.txt", "/A/seam-copy.txt", { expect: { ...x, rev: (await w.stat("/A/seam.txt")).rev ?? 0 } });
    check(dec((await w.readUpTo("/A/seam-copy.txt", 100)).content) === "two", "a file through the seam, unchanged since: copied");
  }

  // ---- remove
  {
    const a = grant(A.fid);
    await refused("remove outside the grant", () => w.remove("/B/g.txt", undefined, undefined, { admit: a.admit }));
    check(await w.stat("/B/g.txt"), "not moved to Trash");
  }

  // ---- the grant names the folder's fid: it follows a rename, and a folder made again is another
  {
    const a = grant(A.fid);
    await w.rename("/A", "/A2");
    check((await w.create("/A2/after-rename.txt", { content: enc("x"), admit: a.admit })).path === "/A2/after-rename.txt", "a folder grant follows its folder's rename");
    await w.rename("/A2", "/A");
    await w.mkdir("/C");
    const C = await w.stat("/C"), c = grant(C.fid);
    await w.remove("/C");
    await w.mkdir("/C");
    await refused("a folder removed and made again is another: its old grant doesn't cover it", () => w.create("/C/x.txt", { content: enc("x"), admit: c.admit }));
  }

  // ---- what admit is given: the entry there now, by identity
  {
    let seen = null;
    const probe = (c) => { if (c.op === "write") seen = c; };
    const now = await w.stat("/B/g.txt");
    await w.write("/B/g.txt", enc("b2"), { admit: probe });
    check(seen?.entry?.fid === now.fid && seen.entry.rev === now.rev && seen.chain.map((e) => e.fid).join() === B.fid, "write's admit is given the file's entry (fid, rev) and its folder's");
  }

  // ---- the host's alone: an agent's admit is dropped; a bad admit is invalid
  {
    const ag = w.forAgent("agent:test");
    const deny = () => { throw new Refused("never"); };
    check((await ag.create("/B/agent.txt", { content: enc("x"), admit: deny })).path === "/B/agent.txt", "an agent's create ignores admit");
    check((await ag.stat("/B/agent.txt", { admit: deny }))?.path === "/B/agent.txt", "an agent's stat ignores admit");
    check((await ag.list("/B", { admit: deny })).length >= 1, "an agent's list ignores admit");
    await ag.rename("/B/agent.txt", "/B/agent2.txt", { admit: deny });
    check(await w.stat("/B/agent2.txt"), "an agent's rename ignores admit");
    let bad = null;
    try { await w.stat("/A", { admit: "yes" }); } catch (e) { bad = e; }
    check(bad instanceof W.WorkspaceError && bad.code === "invalid", `a non-function admit is invalid: ${bad?.code}`);
  }

  // ---- an agent's write at a revision is of the very file it was given, never of another at its path (made again, or
  //      brought by a sync): a revision counts one file's writes only, so both are at 0 here
  {
    const ag = w.forAgent("agent:test"), p = "/B/note.txt", code = (f) => f().then(() => null, (e) => e?.code);
    const again = async (text) => { await w.remove(p); return w.create(p, { content: enc(text) }); };
    const first = await w.create(p, { content: enc("the first") }), read = await ag.read(p), second = await again("another file");
    check(first.fid !== second.fid && read.rev === (second.rev ?? 0), "the file made again is another, at the revision the agent read");
    check((await code(() => ag.write(p, enc("the agent's"), { base: read.rev }))) === "conflict" && dec((await w.read(p)).content) === "another file", "an agent's write of a file replaced since it read it: refused, the new one as it was");
    const now = await ag.read(p), wrote = await ag.write(p, enc("another file, edited"), { base: now.rev });
    check((await ag.write(p, enc("and again"), { base: wrote.rev })).rev > wrote.rev && dec((await w.read(p)).content) === "and again", "read again, it writes; and on from its own write without reading");
    // (known from a listing, a stat or its own create, as from a read)
    for (const [how, f] of [["list", async () => (await ag.list("/B")).find((e) => e.path === p)], ["stat", () => ag.stat(p)], ["create", async () => { await w.remove(p); return ag.create(p, { content: enc("made by it") }); }]]) {
      await again("one"); const e = await f(); await again("two");
      check((await code(() => ag.write(p, enc("x"), { base: e.rev ?? 0 }))) === "conflict" && dec((await w.read(p)).content) === "two", `the same, for a file known from ${how}`);
    }
    // (many agents share a page: whatever another of them was given of the new file, by a listing, a stat, a read or its own
    //  create, the first one's write is still of the file it read. And the other goes on with the number it was given)
    const other = w.forAgent("agent:other"), rev = (e) => e.rev ?? 0;
    for (const who of [other, ag]) for (const [how, f] of [
      ["listed", async () => rev((await who.list("/B")).find((e) => e.path === p))], ["asked about", async () => rev(await who.stat(p))], ["read", async () => (await who.read(p)).rev],
      ["made", async () => { await w.remove(p); return rev(await who.create(p, { content: enc("two") })); }], ["wrote whole", async () => (await who.write(p, enc("two"))).rev],
      ["renamed into place", async () => { await w.remove(p); await w.create("/B/new.txt", { content: enc("two") }); return rev(await who.rename("/B/new.txt", p)); }],
      ["copied into place", async () => { await w.remove(p); await w.create("/B/src.txt", { content: enc("two") }); const e = await who.duplicate("/B/src.txt", p); await w.remove("/B/src.txt"); return rev(e); }],
      ["put back from Trash", async () => { const t = await w.remove(p); return rev(await who.restore(t.path)); }],
    ]) {
      const what = `${who === ag ? "the same agents' connection" : "another agent"} ${how} the new file`;
      await again("one"); const old = await ag.read(p); if (how === "wrote whole") await w.write(p, enc("one b"));
      const at = how === "wrote whole" ? (await ag.read(p)).rev : old.rev;
      await again("two"); const n = await f();
      check((await code(() => ag.write(p, enc("one, edited"), { base: at }))) === "conflict" && dec((await w.read(p)).content) === "two", `${what}: a write of the file read before it is refused`);
      const out = await who.write(p, enc("two, edited"), { base: n }).catch((e) => e);
      check(dec((await w.read(p)).content) === "two, edited" && who.realRev(p, out.rev) === rev(await w.stat(p)), `…and one at the revision it was given is written: ${out.code ?? out.rev}`);
      check((await code(() => who.write(p, enc("on"), { base: out.rev }))) === null && (await code(() => who.write(p, enc("x"), { base: n }))) === "conflict", "…on from that one too, once");
    }
    {
      await again("one"); await ag.stat(p); await again("two");
      const e = await ag.stat(p), l = (await ag.list("/B")).find((x) => x.path === p);
      check(e.rev === l.rev && e.realRev === 0 && rev(await w.stat(p)) === 0, "a file given a number of its own: the same each time, the real one beside it, the file as it was");
      check((await ag.rename(p, "/B/moved.txt", { expect: e })).path === "/B/moved.txt" && (await ag.rename("/B/moved.txt", p)) && (await code(() => ag.remove(p, e))) === null, "…and it is that file to a rename and a removal");
      await w.create(p, { content: enc("two") });
    }
    // (a page loaded since, which never gave the agent this file: one from before the page is written; one newer is not)
    const w2 = await W.Workspace.open({ name: "admit-cases", mainName: "admit-cases-main" }), ag2 = w2.forAgent("agent:test");
    const old = await w2.stat(p);
    check((await code(() => ag2.write(p, enc("on"), { base: old.rev ?? 0 }))) === null, "after a reload, an agent goes on with a file from before it");
    await new Promise((r) => setTimeout(r, 5));
    const newer = await again("made after the reload");
    check((await code(() => ag2.write(p, enc("x"), { base: newer.rev ?? 0 }))) === "conflict" && dec((await w.read(p)).content) === "made after the reload", "after a reload, a file newer than the page has to be read first");
    // (…but only where another was there before: a new file's revision may be known another way, as a branch's copies are)
    const fresh = await w.create("/B/fresh.txt", { content: enc("new") });
    check((await code(() => ag2.write("/B/fresh.txt", enc("on"), { base: fresh.rev ?? 0 }))) === null, "a file newer than the page, the first at its path: written");
    // (the page's own save of a file it read, by its identity: the LaTeX editor's comments)
    const c = await w.stat(p); await again("a third");
    check((await code(() => w.write(p, enc("x"), { base: c.rev ?? 0, fid: c.fid }))) !== null && dec((await w.read(p)).content) === "a third", "a save bound to the file read: refused for another at its path");
    w2.close();
  }

  // ---- a new file's identity, chosen by the page's sync before the file is made; never an agent's to choose
  for (const [p, id, content] of [["/B/id.txt", "00112233445566aa", enc("a")], ["/B/id.ipynb", crypto.randomUUID(), { cells: [] }], ["/B/id.board.json", "0011223344aa", undefined]]) {
    const e = await w.create(p, { ident: id, ...(content ? { content } : {}) }), r = await w.read(p), twice = await w.create(p.replace("id.", "id2."), { ident: id }).catch((x) => x);
    check(W.identOf(e) === id && W.identOf(await w.stat(p)) === id && r.rev === (e.kind === "file" ? 0 : 1), `${p}: made as the identity given, at its first revision: ${r.rev}`);
    check(twice.code === "storage" && !(await w.stat(p.replace("id.", "id2."))) && (await w.read(p)).rev === r.rev, `…and no second file as the same: ${twice.code}`);
    const mine = await w.forAgent("agent:test").create(p.replace("id.", "id3."), { ident: "ffffffffffffffff" });
    check(W.identOf(mine) !== "ffffffffffffffff", "an agent's create doesn't take one");
  }
  w.close();
}
