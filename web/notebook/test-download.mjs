// ci: checks.3 order=159 runner=bun
// What the page says of a download its interpreter waits for (web/notebook/download.js, issue #28140), with a clock set
// by hand: nothing for a second; the bytes of the files' own sizes; a time left only once the speed is steady, and then
// the right one; never past the end; a stop said, and over when it goes on; a file read ahead told only once it is
// waited for; the end's moment, not the pause after it.
//   bun web/notebook/test-download.mjs
import { Downloads, downloadLine, fileName, leftText, secondsLeft } from "./download.js";

let n = 0, bad = 0;
const ok = (c, what, got) => { n++; if (!c) { bad++; console.log("FAIL " + what, got === undefined ? "" : JSON.stringify(got)); } else console.log("ok   " + what); };

let now = 0, timers = [];
globalThis.setInterval = (f, ms) => { const t = { f, ms, at: now + ms, every: true }; timers.push(t); return t; };
globalThis.setTimeout = (f, ms) => { const t = { f, ms, at: now + ms }; timers.push(t); return t; };
globalThis.clearInterval = globalThis.clearTimeout = (t) => { timers = timers.filter((x) => x !== t); };
const pass = (ms, each) => {
  for (const end = now + ms; now < end;) {
    now += 50;
    each?.();
    for (const t of timers.filter((x) => x.at <= now)) if (timers.includes(t)) { if (t.every) t.at += t.ms; else timers = timers.filter((x) => x !== t); t.f(); }
  }
};
const make = () => { now = 0; timers = []; const said = []; const d = new Downloads((s, ended) => said.push(s ? { at: now, ...s } : { at: now, over: true, ended }), () => now); return { d, said }; };
const MB = 1e6;

{ // a second or less: nothing at all
  const { d, said } = make(), there = d.ask("a"), it = d.begin("a", { size: 20 * MB, name: "Sage" });
  let got = 0;
  pass(900, () => it.got((got += MB)));
  it.end(); there();
  pass(3000);
  ok(said.length === 0, "a start of 0.9 s says nothing", said);
}
{ // most of it there after a second: over before it could be read
  const { d, said } = make(), there = d.ask("a"), it = d.begin("a", { size: 20 * MB, name: "Sage" });
  let got = 0;
  pass(1400, () => it.got((got += 0.7 * MB)));
  it.end(); there();
  pass(1000);
  ok(said.length === 0, "1.4 s, more than half there after one: nothing", said);
}
{ // two files at 1 MB/s together: the figures, the time left, the end
  const { d, said } = make(), there = d.ask("a"), a = d.begin("a", { size: 12 * MB, name: "Sage" }), b = d.begin("b", { size: 5 * MB, name: "the math engine" });
  let t = 0;
  pass(17000, () => { t += 50; a.got(Math.min(12, (t / 1000) * (12 / 17)) * MB); b.got(Math.min(5, (t / 1000) * (5 / 17)) * MB); });
  const s = said.filter((x) => !x.over);
  ok(s[0].at >= 1000 && s[0].at <= 1300, "said after one second", s[0]);
  ok(s.every((x) => x.total === 17 * MB && x.got <= x.total) && s.every((x, i) => !i || x.got >= s[i - 1].got), "always of 17 MB, only upwards, never past the end");
  ok(s.filter((x) => x.at < 3500).every((x) => x.left === null), "no time left in the first seconds");
  const l = s.filter((x) => x.left !== null);
  ok(l.length > 30 && l.every((x) => Math.abs(x.left - (17 - x.at / 1000)) < 0.5), "then the right one, to half a second", l.slice(0, 3));
  const nine = s.find((x) => x.got >= 9 * MB);
  ok(/^Downloading Sage \(first time only\): 9\.\d of 17 MB, about 10 s left$/.test(nine.line) && nine.step === "Downloading Sage…", "its words", nine);
  a.end(); b.end(); there();
  const at = now;
  pass(1000);
  ok(said.at(-1).over && said.at(-1).at === at + 300, "over once nothing more is asked for 0.3 s", said.at(-1));
  ok(d.waitedMs(0) === at && d.waitedMs(at) === 0, "…but waited for only until the last file came", d.waitedMs(0));
}
{ // a speed that jumps: no time left rather than a wrong one
  const { d, said } = make(); d.ask("a"); const it = d.begin("a", { size: 100 * MB, name: "Sage" });
  let got = 0, t = 0;
  pass(20000, () => { t += 50; it.got((got += (Math.floor(t / 2000) % 2 ? 0.2 : 0.02) * MB)); });
  ok(said.length > 50 && said.filter((x) => x.left !== null).length < said.length / 4, "an unsteady speed: hardly ever a time", said.filter((x) => x.left !== null).length);
}
{ // it stops, and goes on
  const { d, said } = make(); d.ask("a"); let anew = 0; const it = d.begin("a", { size: 20 * MB, name: "Sage", again: () => anew++ });
  let got = 0;
  pass(3000, () => it.got((got += 0.1 * MB)));
  pass(5000);
  ok(!said.at(-1).stalled, "5 s without a byte: not yet said to have stopped");
  pass(1500);
  ok(said.at(-1).stalled && said.at(-1).left === null && /^The download of Sage has stopped at 6\.0 of 20 MB/.test(said.at(-1).line), "after 6 s it is", said.at(-1));
  d.again();
  ok(anew === 1, "Try again begins the file anew");
  pass(500, () => it.got((got += 0.1 * MB)));
  ok(!said.at(-1).stalled, "and once bytes come it no longer says so");
  // (begun anew from nothing: no speed from the bytes that were there)
  const it2 = d.begin("a", { size: 20 * MB, name: "Sage" });
  got = 0;
  pass(1000, () => it2.got((got += 0.1 * MB)));
  ok(said.at(-1).left === null && said.at(-1).got <= 2.1 * MB, "begun anew: its bytes from nothing, no time yet", said.at(-1));
  it.end();
  ok(d.items.get("a").over === false, "the fetch given up ends nothing of the new one");
}
{ // read ahead: nothing said until it is waited for; then with what is there already
  const { d, said } = make(), it = d.begin("a", { size: 20 * MB, name: "Magma" });
  let got = 0;
  pass(5000, () => it.got((got += 0.05 * MB)));
  ok(said.length === 0, "a file nobody waits for: nothing said");
  d.ask("a");
  pass(1500, () => it.got((got += 0.05 * MB)));
  ok(said.at(-1)?.got > 5 * MB && said.at(-1).total === 20 * MB, "waited for: said, with the bytes already here", said.at(-1));
}
{ // the library waited for, the engine still on its way as the run begins, which soon asks for it: one download, to its end
  const { d, said } = make(), there = d.ask("lib"), lib = d.begin("lib", { size: 10 * MB, name: "Sage" }), eng = d.begin("eng", { size: 5 * MB, name: "the math engine" });
  let t = 0;
  pass(5000, () => { t += 50; lib.got(t * 2000); eng.got(t * 800); });
  lib.end(); there();
  pass(600, () => { t += 50; eng.got(t * 800); });
  ok(said.at(-1).over, "(nothing is waited for while the run begins)");
  const from = said.length, more = d.ask("eng");
  pass(500, () => { t += 50; eng.got(t * 800); });
  const s = said.slice(from);
  ok(s.length >= 1 && s.every((x) => x.total === 15 * MB && x.got > 14 * MB && x.line.startsWith("Downloading Sage ")), "asked for then: said at once, of the same total, further on", s);
  eng.end(); more();
  pass(1000);
  d.ask("other"); d.begin("other", { size: 9 * MB, name: "Magma" });
  pass(1500);
  ok(said.at(-1).total === 9 * MB, "a later file is a download of its own", said.at(-1));
}
{ // a language chosen soon after another download was said: its own, though its files are listed before they are waited for
  const { d, said } = make(), there = d.ask("s"), it = d.begin("s", { size: 3 * MB, name: "Sagebrush" });
  let got = 0;
  pass(2000, () => it.got((got += 0.05 * MB)));
  it.end(); there();
  pass(1000);
  const from = said.length, a = d.begin("a", { size: 20 * MB, name: "Sage" });
  d.ask("a"); got = 0;
  pass(900, () => a.got((got += 0.1 * MB)));
  ok(from > 1 && said.length === from, "another download: nothing said of it for a second");
  pass(500, () => a.got((got += 0.1 * MB)));
  ok(said.at(-1).name === "Sage" && said.at(-1).total === 20 * MB, "…then its own name and total", said.at(-1));
}
{ // the code's own time: what it computes between two files of what is told as one download is its own
  for (const pause of [200, 250, 350]) {
    const { d, said } = make(), a = d.ask("a"), it = d.begin("a", { size: 9 * MB, name: "Sage" });
    let got = 0;
    pass(2500, () => it.got((got += 0.1 * MB)));
    it.end(); a();
    const code = now; // (the first file's end is where the code begins)
    pass(pause);
    const b = d.ask("b"), two = d.ask("c"); d.begin("b", { size: MB, name: "Sage" }).end(); b();
    pass(50);
    two();
    pass(50);
    ok(said.length > 0 && d.waitedMs(code) === 50 && d.waitedMs(0) === 2550, `${pause} ms of computing between two files, then 50 ms waited: 50 ms aren't the code's`, [d.waitedMs(code), d.waitedMs(0)]);
    d.ask("d");
    pass(100);
    d.close();
    pass(1000);
    ok(d.waitedMs(code) === 150, "closed while waiting: the wait ends there", d.waitedMs(code));
  }
}
{ // sizes that aren't known, or wrong
  const { d, said } = make(); d.ask("a"); const it = d.begin("a", { name: "packages" });
  let got = 0;
  pass(3000, () => it.got((got += 0.05 * MB)));
  ok(said.at(-1).total === null && said.at(-1).left === null && /: 3\.0 MB so far$/.test(said.at(-1).line), "no size: how much so far, no bar, no time", said.at(-1));
  const e = make(); e.d.ask("a"); const x = e.d.begin("a", { size: 2 * MB, name: "Sage" });
  got = 0;
  pass(9000, () => x.got((got += 0.03 * MB)));
  ok(e.said.every((s) => s.got <= s.total), "more bytes than it should have: never past the end");
  const w = make(); w.d.ask("a"); w.d.begin("a", { size: 2 * MB, name: "packages", whole: true });
  pass(15000);
  ok(w.said.length > 0 && w.said.every((s) => !s.stalled && s.total === null && s.line === "Downloading packages (first time only)…"), "one that comes whole at its end: never said to have stopped", w.said.at(-1));
}
{ // one file after another, asked for in turn: one download
  const { d, said } = make();
  for (let i = 0; i < 4; i++) { const there = d.ask("f" + i), it = d.begin("f" + i, { size: MB, name: "Sage" }); pass(1000, () => it.got(MB / 2)); it.end(); there(); pass(100); }
  pass(1000);
  ok(said.filter((s) => s.over).length === 1 && said.at(-1).over, "files 0.1 s apart are one download, over once");
  d.close();
  ok(timers.length === 0, "closed: no timer left");
}
ok(secondsLeft([[0, 0], [1000, 1]], 5) === null, "two samples: no time");
ok(leftText(null) === "" && leftText(3) === "a few seconds left" && leftText(17) === "about 20 s left" && leftText(70) === "about a minute left" && leftText(200) === "about 3 min left", "the time left in words");
const S = "https://x.example/", H = "0123456789abcdef";
ok([[`lib/sage.pre.${H}.json`, "Sage"], [`lib/rill-more.src.${H}.json`, "R"], [`lib/pkg-pypi-networkx.src.${H}.json`, "networkx"], [`sagebrush-engine.wasm?h=${H}`, "the math engine"], [`pkg/${H.repeat(4)}.json`, "packages"], ["lib/algos/index-0.json", "part of the library"]].every(([f, w]) => fileName(S + f) === w), "the files' names");
ok(downloadLine({ name: "Sage", first: false, got: 0, total: 5 * MB, left: null, stalled: false }) === "Downloading Sage: 0.0 of 5.0 MB", "a line without a time");
console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} checks passed`);
process.exit(bad ? 1 : 0);
