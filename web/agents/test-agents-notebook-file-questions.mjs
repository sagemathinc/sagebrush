// ci: web-artifacts-files.1 order=29 runner=bun chrome
// A notebook on the Agents page, its cells with saved output, Run all pressed, and a cell that would make a file: the
// question it waits on answered by Don't allow, by Escape, or ended by Stop, the error caught or not, the next cell blank
// or not, reactive and not. Nothing after the cell that asked is run, and what comes after it keeps its output, on the
// page, in the file and when that is opened again; it is said beside the cells. An error of the code's own ends nothing.
//   CHROME=google-chrome bun web/agents/test-agents-notebook-file-questions.mjs
import { PANE, cellJs, ev, key, loads, ok, send, site, sleep, suite, until, want } from "./test-artifacts-kit.mjs";

const J = JSON.stringify, FILES = 'globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")', DLG = `document.querySelector("dialog[open]")`;
const OLD = ["old one", "old two", "old three", "old four"], WRITE = "open('out.csv', 'w').close()";
const LINE = "Not allowed: out.csv stays as it is, and nothing after this cell is run";
const shown = () => ev(`[...document.querySelectorAll('${PANE} .nb-root .cell .out')].map((o) => o.textContent.trim())`);
const file = async (path) => (await ev(`${FILES}.read(${J(path)}).then((x) => JSON.parse(new TextDecoder().decode(x.bytes)).cells.map((c) => c.outputs))`)).map((c) => c.map((o) => [o.text ?? o.ename ?? ""].flat().join("")).join("").trim());
const put = (path, text, who = "createByPerson") => ev(`${FILES}.${who}(${J(path)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
const book = (tag, src) => J({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } },
  cells: src.map((s, i) => ({ cell_type: "code", id: tag.toLowerCase() + i, source: [s], metadata: {}, execution_count: i + 1, outputs: [{ output_type: "stream", name: "stdout", text: OLD[i] }] })) });
const visit = async () => {
  const before = loads;
  await send("Page.navigate", { url: site + "/agents/?ui=next&chat&speed=20&setup=0" });
  for (const end = Date.now() + 20000; loads === before && Date.now() < end; ) await sleep(50);
  await until(`!!${FILES}`);
};
const open = async (name) => {
  const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === ${J(name)})`;
  await until(`!!${row}`);
  await ev(`(${row}.click(), true)`);
  await until(`${cellJs(3)}?.querySelector("textarea")?.value === ${J("print('four')  # " + name)}`, 30000);
  await sleep(300);
};
const press = async (label) => {
  await sleep(650); // (a press counts once the question has been there for a moment)
  const r = await ev(`(() => { const r = [...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(label)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 });
};

async function check(tag, { reactive, how, caught = false, third = "" }) {
  await ev(`(localStorage.setItem("sagebrush-reactive", ${J(reactive ? "1" : "0")}), true)`);
  await visit();
  const name = tag.toLowerCase() + ".ipynb", path = "/" + name, code = how ? WRITE : "open('absent.csv')";
  const src = ["print('one')", `print('began')\n${caught ? `try: ${code}\nexcept PermissionError: print('caught')` : code}`, third, "print('four')  # " + name];
  await put(path, book(tag, src));
  await open(name);
  ok(J(await shown()) === J(OLD), `${tag}: opened, its four outputs shown`, await shown());
  await ev(`(window.__over = false, void window.__sbTestPaneRunAll().then(() => { window.__over = true; }), true)`);
  if (how) {
    await until(`${DLG}?.textContent.includes("out.csv")`, 30000);
    const mid = [(await shown()).slice(2), (await file(path)).slice(2)];
    ok(mid.every((x) => J(x) === J(OLD.slice(2))), `${tag}: while it asks, the later cells are as they were`, mid);
    if (how === "Escape") await key("Escape"); else if (how === "Stop") await ev(`(document.querySelector('${PANE} [data-nb=stop]').click(), true)`); else await press(how);
    await until(`!${DLG}`);
  }
  await until("window.__over", 30000);
  // (saved: the file says what the page does of the cell that ran)
  let now, kept;
  for (const end = Date.now() + 15000; Date.now() < end; await sleep(200)) { now = await shown(); kept = await file(path); if (kept[0] === "one" && kept[1].startsWith("began")) break; }
  await sleep(800);
  now = await shown(); kept = await file(path);
  const says = !how ? "FileNotFoundError" : caught ? "caught" : "PermissionError", rest = how ? OLD.slice(2) : [third ? "three" : "", "four"];
  ok(now[0] === "one" && now[1].startsWith("began") && now[1].includes(says) && kept[1].includes(says), `${tag}: the cell that asked ran, and says ${says}`, [now, kept]);
  ok(J(now.slice(2)) === J(rest) && J(kept.slice(2)) === J(rest), how ? `${tag}: ${how}: nothing after it is run, and each keeps its output, in the file too` : `${tag}: an error of its own ends nothing: the later cells ran`, [now, kept]);
  if (how && how !== "Stop") {
    const at = await ev(`(() => { const t = ${cellJs(3)}.querySelector(".time"); return [t.textContent, t.title]; })()`), said = await ev(`document.body.innerText.split(${J(LINE)}).length - 1`);
    ok(at[0] === "not run" && at[1] === "not run: the change to out.csv wasn't allowed" && said === 1, `${tag}: one line says so, and the last cell why it is "not run"`, [at, said]);
  }
  ok(await ev(`${FILES}.read("/out.csv").then(() => false, () => true)`), `${tag}: no file was made`);
  await visit();
  await open(name);
  ok(J((await shown()).slice(2)) === J(rest) && J(await file(path)) === J(kept), `${tag}: opened again, the same`, await shown());
  if (!how || how === "Stop") return;
  await ev(`(window.__over = false, void window.__sbTestPaneRunAll().then(() => { window.__over = true; }), true)`);
  await until(`${DLG}?.textContent.includes("out.csv")`, 30000);
  await press("Don't allow");
  await until("window.__over", 30000);
  await ev(`(${cellJs(3)}.querySelector(".runb").click(), true)`);
  await until(`${cellJs(3)}.querySelector(".out").textContent.trim() === "four"`, 20000).catch(() => {});
  ok((await shown())[3] === "four", `${tag}: the last cell run by itself then runs`, await shown());
}
// (a no is kept for its folder till the page is closed: not asked again, as any other error, and said each time)
async function keeps(tag, { reactive }) {
  await ev(`(localStorage.setItem("sagebrush-reactive", ${J(reactive ? "1" : "0")}), true)`);
  await visit();
  const name = tag.toLowerCase() + ".ipynb", LINE2 = "The change to out.csv wasn't made: you didn't allow this notebook to change files in /box. File > Permissions… changes that.";
  await put("/box/there.txt", "there").catch(() => {});
  await put("/" + name, book(tag, ["print('one')", "print('began')\nopen('/box/out.csv', 'w').close()", "print('three')", "print('four')  # " + name]));
  await open(name);
  const all = async (no) => {
    await ev(`(window.__over = false, void window.__sbTestPaneRunAll().then(() => { window.__over = true; }), true)`);
    if (no) { await until(`${DLG}?.textContent.includes("out.csv")`, 30000); await press("Don't allow"); }
    await until("window.__over", 30000);
    await sleep(500);
    return [(await shown()).slice(2), await ev(`${cellJs(1)}.querySelector(":scope > .nb-written")?.innerText.trim() ?? ""`), await ev(`!!${DLG}`)];
  };
  const runs = [await all(true), await all(false), await all(false)], then = [["three", "four"], LINE2, false];
  ok(J(runs) === J([[OLD.slice(2), "", false], then, then]), `${tag}: Don't allow, then run again twice: not asked, the later cells run, and under the cell it says why the file isn't there`, runs);
}
// (one from elsewhere that looks for a file here: asked about once that cell is over, while the ones after it go on)
async function reads(tag, { reactive, how }) {
  await ev(`(localStorage.setItem("sagebrush-reactive", ${J(reactive ? "1" : "0")}), true)`);
  await visit();
  const name = tag.toLowerCase() + ".ipynb", path = "/" + name;
  await put("/seen.csv", "seen").catch(() => {});
  await put(path, book(tag, ["print('one')", "import os\nprint(os.path.exists('seen.csv'))", "import time\nfor _ in range(40): time.sleep(0.1)\nprint('three')", "print('four')  # " + name]), "create");
  await open(name);
  await ev(`(window.__over = false, void window.__sbTestPaneRunAll().then(() => { window.__over = true; }), true)`);
  await until(`${DLG}?.textContent.includes("seen.csv")`, 30000);
  if (how === "Escape") { await sleep(300); await key("Escape"); } else await press(how);
  await until("window.__over", 30000);
  await sleep(1500);
  const now = await shown(), kept = await file(path), why = await ev(`${cellJs(3)}.querySelector(".time").title`), said = await ev(`document.body.innerText.split("Not allowed: no more cells are run").length - 1`);
  ok([now, kept].every((x) => J(x) === J(["one", "False", "three", "old four"])) && why === "not run: this notebook wasn't allowed to read seen.csv in this browser's files" && said === 1, `${tag}: a file it may not read, ${how}: the cell under way ends, the one after it isn't run and keeps its output`, [now, kept, why, said]);
}
// (another notebook opened while the cell before the change still runs: nobody can be asked, or only once back)
async function leaves(tag, { reactive, back }) {
  await ev(`(localStorage.setItem("sagebrush-reactive", ${J(reactive ? "1" : "0")}), true)`);
  await visit();
  const name = tag.toLowerCase() + ".ipynb", path = "/" + name, beta = tag.toLowerCase() + "-beta.ipynb";
  await put(path, book(tag, ["print('one')", "import time\nprint('WAIT')\nfor _ in range(50): time.sleep(0.1)\nopen('late.csv', 'w').close()", back ? "" : "print('three')", "print('four')  # " + name]));
  await put("/" + beta, book(tag + "b", ["1", "2", "3", "print('four')  # " + beta]));
  await open(beta);
  await open(name);
  await ev(`(void window.__sbTestPaneRunAll(), true)`);
  await until(`${cellJs(1)}.classList.contains("running")`, 30000);
  await open(beta);
  if (back) {
    await open(name);
    await until(`${DLG}?.textContent.includes("late.csv")`, 30000);
    await sleep(300);
    await key("Escape");
  } else {
    await sleep(7000);
    ok(J(await shown()) === J(OLD) && !(await ev(`!!${DLG}`)), `${tag}: in the other notebook, nothing is asked, and it is as it was`, await shown());
    await open(name);
  }
  await until(`!document.querySelector('${PANE} .nb-root :is(.running, .queued)')`, 20000);
  await sleep(1500);
  const now = await shown(), kept = await file(path), at = await ev(`[${cellJs(3)}.querySelector(".time").title, ${cellJs(1)}.querySelector(":scope > .nb-written")?.innerText.trim() ?? ""]`);
  ok([now, kept].every((x) => x[0] === "one" && x[1].startsWith("WAIT") && x[1].includes("PermissionError") && J(x.slice(2)) === J(OLD.slice(2))), `${tag}: ${back ? "back before it asks, closed unanswered" : "left while it runs"}: the later cells aren't run and keep their output, in the file too`, [now, kept]);
  ok(J(at) === J(back ? ["not run: the change to late.csv wasn't allowed", ""] : ["not run: the change to late.csv wasn't made, as you couldn't be asked", "The change to late.csv wasn't made: this notebook wasn't shown, so you couldn't be asked"]), `${tag}: and why is there when the person is back`, at);
}
await suite(async () => {
  await visit();
  for (const reactive of [true, false]) {
    const m = reactive ? "R" : "C";
    for (const [tag, o] of [
      ["OWN", {}],
      ["NO", { how: "Don't allow" }],
      ["NO3", { how: "Don't allow", third: "print('three')" }],
      ["ESC", { how: "Escape" }],
      ["ESC3", { how: "Escape", third: "print('three')" }],
      ["CAUGHT", { how: "Don't allow", caught: true }],
      ["CAUGHT3", { how: "Escape", caught: true, third: "print('three')" }],
      ["STOP", { how: "Stop" }],
    ]) if (want(m + "-" + tag)) await check(m + "-" + tag, { reactive, ...o });
    for (const [tag, how] of [["READ", "Don't allow"], ["READESC", "Escape"]]) if (want(m + "-" + tag)) await reads(m + "-" + tag, { reactive, how });
    if (want(m + "-KEPT")) await keeps(m + "-KEPT", { reactive });
    for (const [tag, back] of [["LEFT", false], ["BACK", true]]) if (want(m + "-" + tag)) await leaves(m + "-" + tag, { reactive, back });
  }
});
