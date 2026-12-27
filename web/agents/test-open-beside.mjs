// ci: web-runner order=385 runner=bun
// What's open beside a chat on a host, as its agent is told it with the person's message (page/open-beside.ts): the file
// shown first, this host's other open ones, none of another place but the one shown; and never anything the host would
// refuse the message for (host/src/xchat/context-note.ts), whatever a file is called.
//   bun web/agents/test-open-beside.mjs
import { openBeside, OPEN_MAX } from "./page/open-beside.ts";
import { contextNote, validateContext } from "../../host/src/xchat/context-note.ts";
import { contextNote as noteHere } from "./om/context-note.ts";

let failures = 0, passes = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "\n  " + JSON.stringify(detail).slice(0, 900))); if (!c) failures++; else passes++; };
const here = (address, shown) => ({ address, here: true, ...(shown ? { shown } : {}) }), away = (address, shown) => ({ ...here(address, shown), here: false });
const note = (files) => { const v = validateContext(openBeside(files)); return v.ok ? contextNote(v.value) : v.why; };

ok(openBeside([]) === undefined, "nothing open: nothing said");
ok(note([here("/home/x/a.py"), here("/home/x/calc.ipynb", true)]) === `\n\n[Sagebrush: shown beside this chat: "/home/x/calc.ipynb" (notebook); also open: "/home/x/a.py".]`, "the one shown first, and what it is; then the others", note([here("/home/x/a.py"), here("/home/x/calc.ipynb", true)]));
ok(note([here("/a.tex"), here("/a.tex", true), here("/a.tex")]).split("a.tex").length === 2, "the same file in two tabs: once, as shown");
ok(openBeside([away("browser:/diary.md"), away("other:~/b.txt")]) === undefined, "files of other places that aren't shown: not said");
ok(note([here("/a.tex"), away("browser:/paper.tex", true)]) === `\n\n[Sagebrush: shown beside this chat: "browser:/paper.tex" (LaTeX document); also open: "/a.tex".]`, "…the one shown is, with its place");
const many = openBeside([...Array.from({ length: 60 }, (_, i) => here(`/f${i}.txt`)), here("/last.txt", true)]);
ok(many.open.length === OPEN_MAX && many.open[0].address === "/last.txt" && validateContext(many).ok, "many open: as many as a host takes, the one shown among them", many.open.length);

// (one character at a time, all there are: said and taken, or left out)
const refused = [], hidden = [];
let said = 0;
for (let c = 1; c <= 0x10ffff; c++) {
  if (c >= 0xd800 && c <= 0xdfff) continue;
  const o = openBeside([here(`/a${String.fromCodePoint(c)}b.txt`, true)]), taken = validateContext({ open: [{ address: `/a${String.fromCodePoint(c)}b.txt` }] }).ok;
  if (o && !validateContext(o).ok) refused.push(c.toString(16));
  if (!o && taken) hidden.push(c.toString(16));
  if (o) said++;
}
ok(!refused.length, "no file's name makes the host refuse the message", refused.slice(0, 20));
ok(!hidden.length && said > 1e6, "…and none it takes is left out", [hidden.slice(0, 20), said]);
ok(openBeside([here(`/${"x".repeat(600)}`)]) === undefined && openBeside([here("/a[1].txt", true), here("/b.txt")]).open.map((f) => f.address).join() === "/b.txt", "a name too long, or with brackets: left out, the others said");
ok(["x.R", "x.board.json", "x.sage", "x", "x.c++", "é.日本"].every((n) => validateContext(openBeside([here(`/${n}`)])).ok), "every kind of file is one the host takes");

// (the same for an agent in this browser)
{
  const off = { address: null, shown: true, why: "its place is off for this chat" }, two = noteHere([{ address: "browser:/a.md" }, off]);
  ok(/^- shown: a file you aren't given \(its place is off for this chat\)/m.test(two) && two.indexOf("aren't given") < two.indexOf("browser:/a.md") && /none of the others/.test(two), "in this browser: a file shown that the chat isn't given: said, so that \"this file\" isn't taken for another", two);
  ok(/aren't given/.test(noteHere([off])) && noteHere([{ address: "browser:/a.md", shown: true }]).includes("- shown (you're looking at this): browser:/a.md (Markdown)") && /no file open/.test(noteHere([])), "…alone, or none", noteHere([off]));
}

console.log(`${passes}/${passes + failures} passed${failures ? "" : ", all passed"}`);
process.exit(failures ? 1 : 0);
