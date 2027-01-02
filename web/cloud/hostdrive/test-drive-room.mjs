// A computer whose disk gets full (host/src/drive/short-room.ts): which large folders nothing has changed in, what isn't named, when it's
// looked for, and that the person is asked once.
//   bun web/cloud/hostdrive/test-drive-room.mjs
// ci: checks.1 order=61 runner=bun
import { spawn } from "node:child_process";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { Drive } from "../../../host/src/drive/drive.ts";
import { writeState } from "../../../host/src/state-file.ts";
import { inSynced, syncedFolders } from "../../../host/src/drive/synced.ts";
import { quietFolders, ShortRoom } from "../../../host/src/drive/short-room.ts";

const { ok, done } = check("drive-room");
const root = mkdtempSync(join(tmpdir(), "sbroom-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const DAY = 86_400_000, put = (p, n = 10) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, Buffer.alloc(n, 1)); };
const is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a);
let nth = 0;
/** (a file's own time of change can't be set: so what's "old" here is all of now, and what's new has a time after `before`) */
const before = Date.now() + 60_000, late = new Date(before + 3600_000);
const home = () => { const h = join(root, `h${++nth}`); mkdirSync(h); return h; };
const find = async (h, o = {}, x = {}) => (await quietFolders({ home: h, homes: [h], never: [], own: [], before, least: 100_000, ...o }, { platform: "linux", extras: async () => [], step: 5, ...x })).map((f) => f.path.slice(h.length + 1));

{ // ---- which
  const h = home();
  put(join(h, "big/a.bin"), 300_000); put(join(h, "big/deep/b.bin"), 200_000); put(join(h, "small/a.bin"), 50_000); put(join(h, "mid/a.bin"), 200_000);
  put(join(h, "work/new.txt")); utimesSync(join(h, "work/new.txt"), late, late); put(join(h, "work/data/x.bin"), 400_000);
  is(await find(h), ["big", "work/data", "mid"], "the large ones, the largest first, each as a whole; in one where something is new, the old one in it");
  const l = await quietFolders({ home: h, homes: [h], never: [], own: [], before, least: 100_000 }, { platform: "linux", extras: async () => [] });
  ok(l[0].bytes === 500_000 && l[0].unchanged_since <= Date.now() && l[0].unchanged_since > Date.now() - 60_000, "with their bytes, and when something in it last changed", l[0]);
  is(await find(h, { before: Date.now() - DAY }), [], "nothing is old: none");
  for (const p of ["big/a.bin", "big/deep/b.bin", "big/deep", "big"]) utimesSync(join(h, p), new Date("2020-01-01"), new Date("2020-01-01"));
  is(await find(h, { before: Date.now() - DAY }), [], "files and folders with old times that came here today: not old");
  is(await find(h, {}, { platform: "darwin" }), [], "where nothing can be put away yet, none is named");
}
{ // ---- what isn't named
  const h = home(), own = join(h, "Sagebrush");
  for (const p of [".cache/a.bin", "proj/node_modules/a.bin", "proj/.hidden/a.bin", "Sagebrush/a.bin", "Documents/thesis/a.bin", "with/Saved/a.bin"]) put(join(h, p), 200_000);
  put(join(h, "proj/new.txt")); utimesSync(join(h, "proj/new.txt"), late, late);
  is(await find(h, { own: [own, join(h, "with/Saved")] }), ["Documents/thesis"], "settings, hidden ones, what a program makes again, the host's own, the one that's saved and what it's in: not named; Documents is a place, what's in it isn't");
  const g = home(); put(join(g, "a/one/x.bin"), 300_000); put(join(g, "a/two/x.bin"), 200_000); const f = join(g, "a/two/x.bin");
  is(await find(g, {}, { extras: async (r) => (existsSync(join(r, "two")) ? ["two/x.bin"] : r.endsWith("two") ? ["x.bin"] : []) }), ["a/one"], "one that can't be put away for what's in it: the large ones in it that can");
  is(await find(g, {}, { extras: async () => null }), [], "it can't be told: none"); ok(existsSync(f), "(and all is there)");
  const s = home(); put(join(s, "sparse/x.bin")); truncateSync(join(s, "sparse/x.bin"), 500_000_000); mkdirSync(join(s, "links")); symlinkSync(join(g, "a"), join(s, "links/a"));
  is(await find(s), [], "a file with a size and nothing on the disk, and what a link leads to, make no room");
  if (process.getuid?.() !== 0) { const c = home(); put(join(c, "shut/in/x.bin"), 200_000); put(join(c, "open/x.bin"), 200_000); chmodSync(join(c, "shut/in"), 0); is(await find(c), ["open"], "one that can't be read isn't known to be old"); chmodSync(join(c, "shut/in"), 0o700); }
  const y = home(), N = (d, m) => { put(join(y, d, "x.bin"), 200_000); if (m) put(join(y, d, m)); };
  N("Nextcloud"); N("files", ".sync_0a1b2c.db"); N("notes", ".stfolder/x"); N("Dropbox (Personal)"); N("Example Dropbox"); N("OneDrive - School"); N("MEGA"); N("Sync"); N("team", ".dropbox"); N("peer", ".sync/ID"); N("in/deep/oc", ".owncloudsync.log"); N("in/own"); N("boxes"); N("synchrotron");
  is((await find(y)).sort(), ["boxes", "in/own", "synchrotron"], "what another program keeps the same on other devices, by its marks or its name: not it, nor what it's in; one beside it, and one that's only called a little like it, is");
  put(join(y, ".stfolder/x")); is(await find(y), [], "a home folder that is such a one: none");
  const z = home(); mkdirSync(join(z, ".dropbox")); writeFileSync(join(z, ".dropbox/info.json"), JSON.stringify({ personal: { path: "/elsewhere/Dropbox" } })); put(join(z, ".sync/settings.dat")); for (const d of ["old", "work/share", "Share", "SynologyDrive", "kDrive"]) put(join(z, d, "x.bin"), 200_000);
  is((await find(z)).sort(), ["old", "work"], "settings that Dropbox and Resilio Sync keep in the home folder say nothing of it; a common word counts only right in it; two more names");
  const w = home(); let looked = []; put(join(w, "p/q/r/s/bad.bin"), 200_000); for (const x of ["p/one", "p/q/two", "p/q/r/three"]) put(join(w, x, "x.bin"), 200_000);
  is((await find(w, {}, { extras: async (r) => { looked.push(r.slice(w.length + 1)); return existsSync(join(w, "p/q/r/s/bad.bin")) && join(w, "p/q/r/s/bad.bin").startsWith(r + "/") ? [join(w, "p/q/r/s/bad.bin").slice(r.length + 1)] : []; } })).sort(), ["p/one", "p/q/r/three", "p/q/two"], "one with something in it that stops it: all the others in it");
  is([looked.length, looked[0]], [4, "p"], "…and none on the way there is looked at again");
  const t = home(); put(join(t, "in/x.bin"), 300_000); linkSync(join(t, "in/x.bin"), join(t, "elsewhere.bin")); put(join(t, "both/x.bin"), 200_000); linkSync(join(t, "both/x.bin"), join(t, "both/y.bin"));
  is((await quietFolders({ home: t, homes: [t], never: [], own: [], before, least: 100_000 }, { platform: "linux", extras: async () => [] })).map((f) => [f.path.slice(t.length + 1), f.bytes]), [["both", 200_000], ["in", 150_000]], "a file with a second name elsewhere counts for its part, one with both here for the whole");
  const m = home(); for (let i = 1; i <= 7; i++) put(join(m, `f${i}/x.bin`), 100_000 + i * 10_000);
  is(await find(m), ["f7", "f6", "f5", "f4", "f3"], "five at most, the largest");
}
{ // ---- one that's looked at by itself (away-look.ts)
  const h = home(); put(join(h, "Nextcloud/.sync_1.db")); put(join(h, "Nextcloud/a/b/x")); put(join(h, "Sync/x")); put(join(h, "plain/x"));
  is(["Nextcloud", "Nextcloud/a/b", "Sync", "plain"].map((p) => inSynced(join(h, p), [h])), ["synced", "synced", false, false], "such a folder, and what lies in one; a name that's a common word isn't enough");
  put(join(h, ".sync/settings.dat")); put(join(h, "team/.dropbox")); is(["plain", "team"].map((p) => inSynced(join(h, p), [h])), [false, "synced"], "those programs' settings in the home folder: what's in it isn't one for that");
  put(join(h, ".stfolder/x")); is(inSynced(join(h, "plain"), [h]), "synced", "a home folder that Syncthing keeps the same: all in it is");
}
{ // ---- what those programs' own settings say
  const text = (p, t) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };
  const says = {
    Dropbox: (d) => [".dropbox/info.json", JSON.stringify({ personal: { path: d, host: 1, is_team: false }, business: { path: "/nowhere/team", host: 2 } })],
    Syncthing: (d) => [".local/state/syncthing/config.xml", `<configuration version="37">\n  <!-- <folder id="x" path="/"> -->\n  <folder id="a" label="A" path="/nowhere/a" type="sendreceive">\n  </folder>\n  <folder id="b" label="B &amp; C" path="${d.replaceAll("&", "&amp;").replaceAll("\u00e9", "&#xE9;")}" type="sendonly"></folder>\n  <defaults>\n    <folder id="" label="" path="~" type="sendreceive"></folder>\n  </defaults>\n</configuration>\n`],
    "an older Syncthing": (d, h) => [".config/syncthing/config.xml", `<configuration><folder id="a" path='~${d.slice(h.length)}'/></configuration>`],
    Nextcloud: (d) => [".config/Nextcloud/nextcloud.cfg", `[General]\nclientVersion=3.14\n\n[Accounts]\n0\\Folders\\1\\ignoreHiddenFiles=false\n0\\Folders\\1\\localPath="${d.replaceAll("\u00e9", "\\xe9")}/"\n0\\Folders\\1\\targetPath=/\n`],
    OneDrive: (d) => [".config/onedrive/config", `# sync_dir = "~/Other"\nsync_dir = "${d}"\nsync_dir_permissions = "700"\n`],
    "OneDrive, a second account": (d) => [".config/library-2/config", `sync_dir = "${d}"\n`, ".config/library-2/refresh_token"],
    "Nextcloud from Flatpak": (d) => [".var/app/com.example.App/config/Nextcloud/nextcloud.cfg", `[Accounts]\n0\\Folders\\1\\localPath=${d.replaceAll("\u00e9", "\\xe9")}/\n`],
    "Syncthing from Snap": (d) => ["snap/an-app/current/.local/state/syncthing/config.xml", `<configuration><folder id="a" label="a > b" path="${d.replaceAll("&", "&amp;")}"></folder></configuration>`],
    Unison: (d) => [".unison/work.prf", `# root = /nowhere\nroot = ${d}\nroot = ssh://box//srv/share\n`],
    "Unison, parts of the home folder": (d, h) => [".unison/work.prf", `root = ${h}\nroot = //box/srv\npath = ${d.slice(h.length + 1)}\n`],
    "our own sb-cloud": (d) => [".sb-cloud/my-volume.json", JSON.stringify({ [d]: { base: "0a1b", client: "c", state_version: 3 }, "/nowhere/b": { base: "", aside: true } })],
    "Unison, a root as an address": (d) => [".unison/work.prf", `root = file://${d}\nroot = socket://box:1234//srv\n`],
    "Unison, a root in a file that it takes in": (d) => [".unison/work.prf", "root = ssh://box//srv/work\n  include common\n", ".unison/common", `root = ${d}\nignore = Name *.o\n`],
    "Unison, a part in one that that one takes in": (d, h) => [".unison/work.prf", `root = ${h}\nroot = //box/srv\npath = Pictures\ninclude? parts\ninclude? none\n`, ".unison/parts.prf", `source more\n`, ".unison/more", `path = ${d.slice(h.length + 1)}\n`],
    "git-annex": (d) => [".config/git-annex/autostart", `${d}\n`],
  }, got = {};
  for (const [n, f] of Object.entries(says)) { const h = home(), d = join(h, "work/R & D \u00e9"); put(join(d, "sub/x")); put(join(h, "work/other/x")); put(join(h, "plain/x")); const [p, t, also, ...more] = f(d, h); text(join(h, p), t); if (more.length) for (let l = [also, ...more]; l.length; ) text(join(h, l.shift()), l.shift()); else if (also) put(join(h, also)); got[n] = [d, join(d, "sub"), join(h, "work"), join(h, "work/other"), join(h, "plain")].map((x) => inSynced(x, [h])); }
  is(got, Object.fromEntries(Object.keys(says).map((n) => [n, ["synced", "synced", "synced", false, false]])), "the folder that its settings name, by whatever name; what lies in it, and what it lies in; and no other");
  const h = home(), real = join(h, "disk/data"); put(join(real, "x")); symlinkSync(real, join(h, "linked")); text(join(h, ".dropbox/info.json"), JSON.stringify({ personal: { path: join(h, "linked") } })); is(inSynced(real, [h]), "synced", "…also where they name it by a link");
  const no = ["", "{", "[1]", '{"personal":{}}', '{"personal":{"path":"relative"}}'].map((t) => { const g = home(); put(join(g, "plain/x")); text(join(g, ".dropbox/info.json"), t); return inSynced(join(g, "plain"), [g]); }), cut = home(); put(join(cut, "plain/x")); text(join(cut, ".config/syncthing/config.xml"), '<configuration><folder path="/a">'); no.push(inSynced(join(cut, "plain"), [cut]));
  const dir = home(); mkdirSync(join(dir, ".dropbox/info.json"), { recursive: true }); put(join(dir, "plain/x")); no.push(inSynced(join(dir, "plain"), [dir]));
  const file = (at, t, also) => { const g = home(); put(join(g, "plain/x")); text(join(g, at), t); if (also) put(join(g, also)); return inSynced(join(g, "plain"), [g]); };
  no.push(...["sync_dir = '/a/b'", "sync_dir = /a/b", "sync_dir =", 'sync_dir "/a"'].map((t) => file(".config/onedrive/config", t)), file(".config/two/config", "sync_dir = '/a/b'", ".config/two/items.sqlite3"));
  no.push(...["", "[Accounts]\n0\\Folders\\1\\local", "[Accounts]\n0\\Folders\\1\\targetPath=/\n"].map((t) => file(".config/Nextcloud/nextcloud.cfg", t)), file(".config/syncthing/config.xml", '<configuration><folder id="a"></folder></configuration>'), file(".unison/a.prf", "root = here\n"), file(".unison/a.prf", "include common\n"), file(".unison/a.prf", "root = ssh://box//srv\ninclude common\n"), file(".unison/a.prf", "root = ssh://box//srv\n"), file(".unison/a.prf", "include a\n"), file(".unison/a.prf", "root = /b\ninclude ../c\n"), ...["", "[]", "{", '{"/a":"b"}', '{"a":{"base":"b"}}'].map((t) => file(".sb-cloud/v.json", t)));
  is([file(".config/onedrive/config", 'monitor_interval = "300"\n'), file(".config/Nextcloud/nextcloud.cfg", "[General]\nclientVersion=3.14\n"), file(".config/other/config", "sync_dir = '/a/b'"), file(".unison/default.prf", "# nothing yet\n")], [false, false, false, false], "settings that name no folder, and another program's: a no");
  { const g = home(), x = join(g, "elsewhere"); put(join(g, "a/x")); text(join(x, "c/onedrive/config"), `sync_dir = "~/a"\n`); text(join(x, "s/syncthing/config.xml"), '<configuration><folder id="b" path="~/b"/></configuration>'); is([syncedFolders([g], { XDG_CONFIG_HOME: join(x, "c"), XDG_STATE_HOME: join(x, "s") }), syncedFolders([g], {})], [[join(g, "a"), join(g, "b")], []], "settings that the person keeps in another place"); }
  if (process.getuid?.() !== 0) { const g = home(); put(join(g, "plain/x")); mkdirSync(join(g, ".sb-cloud"), { mode: 0 }); no.push(inSynced(join(g, "plain"), [g])); chmodSync(join(g, ".sb-cloud"), 0o700); } else no.push("unsaid");
  is(no, Array(28).fill("unsaid"), "settings that are damaged, cut off or something else: it can't be told, and that isn't a no");
  const m = home(); put(join(m, "a/.tmp.driveupload/x")); put(join(m, "b/.debris/x")); put(join(m, "c/.tmp.drivedownload/x")); put(join(m, "d/.SynologyWorkingDirectory/x")); put(join(m, "Library/CloudStorage/Box-Box/e/x")); put(join(m, "Library/Mobile Documents/com~apple~Pages/f/x")); is(["a", "b", "c", "d", "Library/CloudStorage/Box-Box/e", "Library/Mobile Documents/com~apple~Pages/f"].map((p) => inSynced(join(m, p), [m])), Array(6).fill("synced"), "what Google Drive, MEGA and Synology Drive leave in a folder; and where a Mac has them all, and iCloud's");
}
{ // ---- by the saving process
  const h = home(); put(join(h, "big/a.bin"), 300_000);
  const c = spawn(process.execPath, [resolve(import.meta.dir, "../../../host/src/drive/saver.ts")], { stdio: ["pipe", "pipe", "inherit"] }); let out = ""; c.stdout.on("data", (d) => { out += d; });
  c.stdin.write(JSON.stringify({ quiet: { home: h, homes: [h], never: [], own: [], before, least: 100_000 } }) + "\n"); await new Promise((r) => c.on("close", r));
  is(JSON.parse(out.trim()).done?.map?.((x) => [x.path, x.bytes]), process.platform === "linux" ? [[join(h, "big"), 300_000]] : [], "the process that saves looks for them too");
}
{ // ---- when, and once
  const h = home(), file = join(h, "room.json"), A = join(h, "a"); mkdirSync(A);
  let now = 1e12, free = 50e9, looks = 0, told = 0, speeds = {}, found = [{ path: A, bytes: 5e9, unchanged_since: 1 }], stopped = false;
  const open = () => new ShortRoom({ file, home: h, changed: () => { told++; }, halted: () => stopped, speeds: () => speeds, times: { start: 1e8, every: 1e8 }, now: () => now, space: async () => ({ free, total: 1e12 }), find: async (b) => { looks++; ok(b === now - 28 * DAY, "(four weeks)"); return found; } });
  let r = open(); await r.look(); ok(r.status() === null && looks === 0 && told === 0, "room enough: nothing said, nothing looked for");
  free = 19e9; stopped = true; await r.look(); ok(r.status() === null && looks === 0, "everything stopped: not looked"); stopped = false;
  await r.look(); is(r.status(), { free: 19e9, total: 1e12, asked: false, folders: found }, "little room: what there is, and the folders"); ok(told === 1, "the page is told");
  now += DAY / 2; await r.look(); ok(looks === 1 && told === 1, "not looked for again the same day, and nothing new isn't told");
  now += DAY; free = 18e9; await r.look(); ok(looks === 2 && r.status().free === 18e9 && told === 2, "a day later, once more");
  ok(!("rate" in r.status()), "no speed measured: none is said"); speeds = { up: { at: now, usual: 1e7 } }; ok(r.status().rate === 5e6, "a save's: half of it, as what's put away is read back too", r.status());
  speeds.put = { at: now, usual: 7e6 }; ok(r.status().rate === 7e6, "one of a folder that was put away: that one", r.status()); delete speeds.put;
  r.asked(); ok(r.status().asked === now && told === 3, "Not now: when"); now += 3 * DAY; await r.look(); ok(looks === 2, "then nothing is looked for");
  r.close(); r = open(); ok(r.status() === null, "started again: not known yet"); await r.look(); ok(r.status().asked === now - 3 * DAY && r.status().folders.length === 1 && r.status().rate === 5e6, "and it still knows that the person was asked");
  free = 25e9; await r.look(); ok(r.status() !== null, "a little more room: still little"); free = 31e9; await r.look(); ok(r.status() === null, "room again: nothing said");
  free = 10e9; await r.look(); ok(r.status().asked === false && looks === 3, "little again after that: asked again");
  rmSync(A, { recursive: true }); await r.look(); is(r.status().folders, [], "one that's gone isn't named any more");
  now += 29 * DAY; ok(!("rate" in r.status()), "a speed of long ago isn't said"); r.close();
  { // (a disk with no room for a new file)
    const f2 = join(h, "room2.json"); let full = false; const start = () => new ShortRoom({ file: f2, home: h, changed: () => {}, times: { start: 1e8, every: 1e8 }, now: () => now, space: async () => ({ free, total: 1e12 }), find: async () => [{ path: h, bytes: 5e9, unchanged_since: 1 }], write: (...a) => { if (full) throw new Error("ENOSPC"); writeState(...a); } });
    let q = start(); await q.look(); full = true; q.asked(); q.close(); q = start(); await q.look(); ok(q.status().asked === now, "Not now, where the disk has no room for the file: it's known after a start all the same", q.status()); q.close();
  }
  writeFileSync(file, "{"); r = open(); await r.look(); ok(r.status() !== null && readFileSync(file, "utf8") === "{", "a file that can't be read: it goes on, and leaves it"); r.close();
}
{ // ---- in the status, also where nothing is saved
  const h = home(), dir = join(h, "own"), seen = join(root, "order.json"), fake = join(root, "fake.mjs"), A = join(h, "a"); mkdirSync(dir); mkdirSync(A);
  writeFileSync(fake, `import { writeFileSync } from "node:fs"; for await (const l of console) { writeFileSync(${JSON.stringify(seen)}, l); console.log(JSON.stringify({ done: [{ path: ${JSON.stringify(A)}, bytes: 5e9, unchanged_since: 1 }] })); process.exit(0); }`);
  let said, tell; const first = new Promise((r) => { tell = r; });
  const d = new Drive({ dir, host: "hostR", home: h, log: () => {}, saver: { command: process.execPath, args: [fake] }, changed: (s) => { if (s.room?.folders.length) { said = s; tell(); } }, room: { times: { start: 10 }, space: async () => ({ free: 1e9, total: 1e12 }) } });
  await first; const o = JSON.parse(readFileSync(seen, "utf8")).quiet;
  ok(said.on === false && said.room.folders[0].path === A && o.home === h && o.own.includes(dir), "told with the status", [said, o]);
  ok(typeof d.roomAsked().room.asked === "number" && d.status().room.asked > 0, "drive.roomAsked: asked"); d.close();
  ok(JSON.parse(readFileSync(join(dir, "drive/room.json"), "utf8")).data.asked > 0, "and it's on the disk, though nothing was ever saved from here");
}
done();
