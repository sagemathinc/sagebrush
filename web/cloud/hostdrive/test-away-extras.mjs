// What a saved copy can't say of a folder's entries (host/src/drive/away-extras.ts): each tag, access list, lock and mark is found, and where the
// system's answer can't be had or isn't understood, the answer is "not known", never "none". With made-up answers, and on a Mac with its own.
//   bun web/cloud/hostdrive/test-away-extras.mjs
// ci: checks.1 order=60 runner=bun
import { spawnSync } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { cloudOnly, DOWNLOADED, extras, flagsIn, flagsOf, listLets, marks, network, networkIn, onlyOurs, ownersIn, setMark, STAT, STATFS } from "../../../host/src/drive/away-extras.ts";

const { ok, done } = check("away-extras");
const root = mkdtempSync(join(tmpdir(), "sbextras-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a);
const HIDDEN = 0x8000, LOCKED = 0x2, SYSLOCKED = 0x20000, COMPRESSED = 0x20, DATALESS = 0x40000000, NEW = 0x10000000;
const d = join(root, "d"); mkdirSync(join(d, "sub/in"), { recursive: true });
for (const f of ["a.txt", "sub/b.txt", "sub/in/c.txt"]) writeFileSync(join(d, f), "one");
symlinkSync("a.txt", join(d, "near"));

/** A system that answers from `say`: { path: { names, flags, list } }; `asked` has every path it was asked about. */
const made = (say = {}, asked = []) => {
  const of = (p) => say[relative(d, p) || "."] ?? {}, had = (v, none) => v === undefined ? none : v, held = {};
  return {
    names: (p) => { asked.push(relative(d, p) || "."); return had(of(p).names, []); }, flags: (p) => had(of(p).flags, 0), list: (p) => had(of(p).list, false),
    get: (p, n) => held[p + n] ?? had(of(p).value, null), set: (p, n, v) => { if (of(p).refuses) return false; held[p + n] = of(p).spoils ? v.subarray(1) : v; return true; },
  };
};
const has = (say, o = {}) => extras(d, { system: made(say), ...o });

{ // ---- what counts
  const asked = [];
  is(await extras(d, { system: made({}, asked) }), [], "a folder without any has none");
  is(asked.sort(), [".", "a.txt", "near", "sub", "sub/b.txt", "sub/in", "sub/in/c.txt"], "each entry is asked about, the folder and a link too");
  is(await has({ "sub/b.txt": { names: ["com.apple.metadata:_kMDItemUserTags"] }, ".": { names: ["user.x"] } }), [".", "sub/b.txt"], "a tag, on a file and on the folder itself");
  is(await has({ near: { list: true }, "sub/in": { list: true } }), ["near", "sub/in"], "an access list, on a link and on a folder");
  is(await has({ "a.txt": { flags: LOCKED }, "sub/b.txt": { flags: HIDDEN }, "sub/in/c.txt": { flags: SYSLOCKED } }), ["a.txt", "sub/b.txt", "sub/in/c.txt"], "a locked one, a hidden one, one the system locked");
  is(await has({ "a.txt": { flags: NEW } }), ["a.txt"], "a flag that isn't known here counts");
  is(await has({ "a.txt": { flags: COMPRESSED, names: ["com.apple.provenance"] }, sub: { names: ["security.selinux"] } }), [], "what the system does by itself doesn't");
  is(await has({ "a.txt": { flags: COMPRESSED | LOCKED, names: ["com.apple.provenance"] } }), ["a.txt"], "nor does it hide the rest");
  is([await has({ "a.txt": { names: [DOWNLOADED] } }), await has({ "a.txt": { names: [DOWNLOADED] } }, { marksKept: true }), await has({ "a.txt": { names: [DOWNLOADED, "x"] } }, { marksKept: true })],
    [["a.txt"], [], ["a.txt"]], "a downloaded mark counts, but for a caller that keeps it");
  is(await has({ ".": { list: true }, "a.txt": { list: true }, sub: { list: true } }, { most: 2 }), [".", "a.txt"], "no more than were asked for");
}
{ // ---- what can't be told
  for (const at of [".", "sub", "sub/in/c.txt"]) for (const k of ["names", "flags", "list"]) is(await has({ [at]: { [k]: null } }), null, `${k} of ${at} not known: none of it is`);
  is([await extras(d, { system: null }), await cloudOnly(d, { system: null }), await marks(d, { system: null }), setMark(join(d, "a.txt"), "61", { system: null })], [null, null, null, false], "a system that can't be asked");
  is([await extras(join(root, "no"), { system: made() }), await cloudOnly(join(root, "no"), { system: made() }), await marks(join(root, "no"), { system: made() })], [null, null, null], "a folder that isn't there");
  const s = made(), gone = join(d, "gone"); writeFileSync(gone, "x");
  is(await extras(d, { system: { ...s, list: (p) => { if (p === gone) rmSync(gone); return false; } } }), null, "one that went away while it was asked about");
}
{ // ---- only in iCloud
  const say = { "a.txt": { flags: DATALESS | COMPRESSED }, sub: { flags: DATALESS } }, asked = [];
  is(await cloudOnly(d, { system: made(say) }), ["a.txt", "sub"], "a file and a folder whose contents are elsewhere are named, and such a folder isn't listed");
  is([await extras(d, { system: made(say, asked) }), asked.includes("sub/b.txt")], [["a.txt", "sub"], false], "they count as well, and nothing below is asked for");
  is(asked.sort(), [".", "near"], "nor is anything more asked of themselves");
  for (const [at, flags, what] of [["sub", DATALESS, "a folder that is only there"], ["a.txt", DATALESS, "a file that is"], ["sub", NEW, "a flag that isn't known"]])
    is(await marks(d, { system: made({ [at]: { flags }, "sub/b.txt": { names: [DOWNLOADED], value: Buffer.from("v") } }) }), null, `with ${what}: the marks aren't known`);
  const top = []; is([await cloudOnly(d, { system: made({ ".": { flags: DATALESS } }) }), await extras(d, { system: made({ ".": { flags: DATALESS } }, top) }), top], [["."], ["."], []], "the folder itself, which isn't listed either");
  is(await cloudOnly(d, { system: made({ "a.txt": { flags: LOCKED | HIDDEN | COMPRESSED } }) }), [], "other flags say nothing of that");
  is([await cloudOnly(d, { system: made({ "a.txt": { flags: NEW } }) }), await cloudOnly(d, { system: made({ sub: { flags: null } }) })], [null, null], "with a flag that isn't known here, or none to be had, it isn't known");
}
{ // ---- downloaded marks
  const v = Buffer.from("0081;00;Safari;"), s = made({ "sub/b.txt": { names: ["x", DOWNLOADED], value: v }, "a.txt": { names: ["x"], value: v } });
  is(await marks(d, { system: s }), [{ path: "sub/b.txt", value: v.toString("hex") }], "each with its bytes, and no other attribute's");
  is([await marks(d, { system: made({ near: { names: null } }) }), await marks(d, { system: made({ near: { names: [DOWNLOADED] } }) })], [null, null], "names or a mark that can't be read: not known");
  const t = made({ "a.txt": { refuses: true }, "sub/b.txt": { spoils: true } }), set = (p, h) => setMark(join(d, p), h, { system: t });
  is([set("near", "0081ff"), set("a.txt", "0081ff"), set("sub/b.txt", "0081ff"), set("near", ""), set("near", "0g"), set("near", "123")], [true, false, false, false, false, false], "set again, and true only if it's there just so");
}
if (process.getuid?.() !== 0) { // ---- a folder that can't be listed
  chmodSync(join(d, "sub/in"), 0);
  try { is([await cloudOnly(d, { system: made() }), await marks(d, { system: made() })], [null, null], "what is below isn't known"); } finally { chmodSync(join(d, "sub/in"), 0o755); }
}
{ // ---- a Mac's answer is taken only for the file it's of
  const st = lstatSync(join(d, "a.txt"), { bigint: true }), b = Buffer.alloc(STAT.bytes);
  b.writeUInt16LE(Number(st.mode), STAT.mode); b.writeBigUInt64LE(BigInt.asUintN(64, st.ino), STAT.ino); b.writeBigInt64LE(st.size, STAT.size); b.writeBigInt64LE(st.blocks, STAT.blocks); b.writeInt32LE(Number(st.blksize), STAT.blksize); b.writeUInt32LE(0x80000022, STAT.flags);
  is(flagsIn(b, st), 0x80000022, "its flags, the highest too");
  is([STAT.mode, STAT.ino, STAT.size, STAT.blocks, STAT.blksize].map((at) => { const c = Buffer.from(b); c[at] ^= 1; return flagsIn(c, st); }), [null, null, null, null, null], "another kind, number, size, room or block: not known");
}
{ // ---- a drive on the network, by a Mac's answer
  const st = { bsize: 4096n, blocks: 244190646n }, of = (kind, flags, on = "/Volumes/x") => { const b = Buffer.alloc(STATFS.bytes); b.writeUInt32LE(4096, STATFS.bsize); b.writeBigUInt64LE(st.blocks, STATFS.blocks); b.writeUInt32LE(flags, STATFS.flags); b.write(kind, STATFS.kind, "latin1"); b.write(on, STATFS.on, "latin1"); return b; };
  is(["apfs", "hfs", "exfat", "msdos"].map((k) => networkIn(of(k, 0x1000 | 0x4000001), st)), [false, false, false, false], "disks of the computer's own");
  is([["smbfs", 0], ["nfs", 0x10], ["webdav", 0], ["afpfs", 0], ["apfs", 0]].map(([k, f]) => networkIn(of(k, f), st)), [true, true, true, true, true], "drives on the network");
  is([networkIn(of("macfuse", 0x1000), st), networkIn(of("", 0x1000), st), networkIn(of("", 0), st)], [null, null, null], "a kind that isn't known, or none: not known");
  is([networkIn(of("apfs", 0x1000), { ...st, bsize: 512n }), networkIn(of("apfs", 0x1000), { ...st, blocks: 1n }), networkIn(of("apfs", 0x1000, "x"), st), networkIn(of("smbfs", 0, ""), st)], [null, null, null, null], "another disk's answer, or one laid out otherwise: not known");
  is([of("apfs", 0x1000), of("hfs", 0x5000), of("apfs", 0x201000), of("exfat", 0x1000), of("msdos", 0x1000), of("smbfs", 0), of("macfuse", 0x1000)].map((b) => ownersIn(b, st)), [true, true, false, false, false, null, null], "whether rights count on a disk: not where owners are ignored or not kept, and on a network drive it isn't known");
}
if (process.platform !== "darwin") is(network(d), null, "elsewhere it isn't asked here");
if (process.platform === "linux") is([await cloudOnly(d), await marks(d), setMark(join(d, "a.txt"), "61")], [[], [], false], "on Linux there are neither");
is([flagsOf(join(d, "a.txt"), { system: made({ "a.txt": { flags: LOCKED } }) }), flagsOf(join(d, "no"), { system: made() }), flagsOf(join(d, "a.txt"), { system: null })], [LOCKED, null, null], "one entry's flags");
if (process.platform === "darwin") { // ---- its own answers
  const run = (c, ...a) => { const r = spawnSync(c, a, { encoding: "utf8" }); ok(r.status === 0, `${c} ${a[0]}`, r.stderr); };
  const v = "0081;00000000;Sagebrush;", hex = Buffer.from(v).toString("hex"), a = join(d, "a.txt"), b = join(d, "sub/b.txt");
  is([network(d), network("/"), network(join(d, "no"))], [false, false, null], "this folder and the Mac's own disk aren't on the network; one that isn't there can't be told");
  is([await cloudOnly(d), await marks(d)], [[], []], "nothing is only in iCloud, and nothing marked");
  is(await extras(d), null, "access lists aren't asked about yet: not known");
  for (const [word, flag] of [["uchg", LOCKED], ["hidden", HIDDEN]]) {
    is(flagsOf(a), 0, `not ${word} yet`); run("/usr/bin/chflags", word, a); is(flagsOf(a), flag, `${word}: its flag is seen`); run("/usr/bin/chflags", `no${word}`, a); is(flagsOf(a), 0, `not ${word} any more`);
  }
  run("/usr/bin/xattr", "-w", DOWNLOADED, v, b); is(await marks(d), [{ path: "sub/b.txt", value: hex }], "the mark that a command set");
  is([setMark(a, hex), spawnSync("/usr/bin/xattr", ["-p", DOWNLOADED, a], { encoding: "utf8" }).stdout.trim()], [true, v], "one set here, as a command reads it");
  run("/usr/bin/chflags", "uchg", a); try { is(setMark(a, hex + "61"), false, "a locked file takes none, and that's said"); is(await cloudOnly(d), [], "a lock is a known flag"); } finally { run("/usr/bin/chflags", "nouchg", a); }
}
{ // ---- who can enter a folder that was made for this account only
  const line = (sign, ...l) => [`drwx------${sign} 2 501  20  64 Jan  1 10:00 /Users/x/new`, ...l, ""].join("\n"), A = " 0: group:everyone inherited allow list,search,readattr", D = " 0: group:everyone deny delete", at = mkdtempSync(join(tmpdir(), "sbown-"));
  is([line("@"), line(""), line("+", D), line("+", A), line("@", A), line("+", D, A.replace("0:", "1:"))].map(listLets), [false, false, false, true, true, true], "a Mac's list: each entry that allows counts, also where the sign for it isn't shown");
  is([line("+"), "", "ls: no", line("+", " 0: something else"), line("+").replace(/^d/, "l")].map(listLets), [null, null, null, null, null], "…and what isn't understood isn't known");
  try {
    chmodSync(at, 0o700); const mac = (own, said) => onlyOurs(at, "darwin", () => own, async () => said);
    is([await mac(true, line("")), await mac(true, line("+", A)), await mac(false, line("")), await mac(null, line("")), await mac(true, null), await mac(true, line("+"))], [true, false, false, null, null, null], "a Mac: only this account where the mode, the disk and the list all say so");
    is([await onlyOurs(at, "linux"), await onlyOurs(at, "win32"), await onlyOurs(join(at, "none"), "linux")], [true, null, null], "Linux: the mode says it; elsewhere, or where there's none, it isn't known");
    chmodSync(at, 0o710); is([await onlyOurs(at, "linux"), await mac(true, line(""))], [false, false], "a mode that lets others in");
    if (process.platform === "darwin") { chmodSync(at, 0o700); const before = await onlyOurs(at), to = join(at, "in"); spawnSync("/bin/chmod", ["+a", "everyone allow list,search,file_inherit,directory_inherit", at]); mkdirSync(to, { mode: 0o700 }); is([before, await onlyOurs(at), await onlyOurs(to)], [true, false, false], "a real Mac: a list, and one that a new folder got from the one above"); }
  } finally { rmSync(at, { recursive: true, force: true }); }
}
done();
