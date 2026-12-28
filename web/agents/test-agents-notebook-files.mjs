// ci: web-artifacts.2 order=12 runner=bun chrome
// A workspace notebook in the classic pane. Run here, then open it on its own page in another tab.
//   CHROME=google-chrome bun web/agents/test-agents-notebook-files.mjs
import { call, cellJs, converse, docFor, ev, lockWorkspace, ok, openNotebook, pair, PANE, refOf, send, sleep, suite, until } from "./test-artifacts-kit.mjs";

const notice = "Runs here when you click Run. Python here can't see your workspace's files yet. Files it writes are gone when it stops or the page is loaded again. For a notebook that reads or writes files, use Open ↗.";
const written = "out.csv is only in Python's memory: it's gone when Python stops or the page is loaded again. To keep files, open this notebook with Open ↗.";

// The tab Open ↗ actually creates, including when it first opens blank while the save completes.
const pages = async () => (await send("Target.getTargets")).targetInfos.filter(t => t.type === "page").map(t => t.targetId);
async function waitFor(read, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const value = await read();
    if (value) return value;
  }
  throw new Error("Timed out waiting for the notebook tab");
}

await suite(async () => {
  await pair();
  await converse();
  const path = "/notes/sub/book.ipynb";
  await call("workspace.mkdir", { path: "/notes" });
  await call("workspace.mkdir", { path: "/notes/sub" });
  await call("workspace.create", { path: "/notes/sub/helper.py", content: { text: "VALUE = 37\n" } });
  await call("workspace.create", { path: "/notes/sub/data.csv", content: { text: "3,4\n" } });
  const cells = [{ code: "import os\nwith open('temp.csv', 'w') as f:\n    f.write('hello')\nos.rename('temp.csv', 'out.csv')\nprint('written')" }, { code: "# to be edited" }];
  await call("workspace.create", { path, content: docFor(path, cells), mode: "python" });
  await openNotebook(path);
  const ref = await refOf(path);
  const line = await ev(`document.querySelector('${PANE} .nb-notice')?.innerText`);
  ok(line === notice, "before Run the pane explains which files Python can see and keep", line);

  const run = async text => {
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`!${cellJs(0)}.matches('.running, .queued') && ${cellJs(0)}.querySelector('.out').innerText.includes(${JSON.stringify(text)})`, 90000);
  };
  const messages = () => ev(`[...${cellJs(0)}.querySelectorAll('.nb-written')].filter(e => e.getClientRects().length).map(e => e.innerText)`);
  await run("written");
  const first = await messages();
  ok(first.length === 1 && first[0] === written && !await ev(`!!${cellJs(1)}.querySelector('.nb-written')`), "only the cell that wrote out.csv warns that the file is temporary", first);
  await ev(`(() => { const t = ${cellJs(0)}.querySelector('textarea'); t.value = "print('again')"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await run("again");
  ok(first.length === 1 && !(await messages()).length, "the warning disappears when that cell runs without writing a file");

  await ev(`(() => { const t = ${cellJs(0)}.querySelector('textarea'); t.value = "for i in range(1200):\\n    open(f'p{i:04}.txt', 'w').close()\\nprint('many')"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await run("many");
  const many = await messages();
  ok(many.length === 1 && many[0].startsWith("p0000.txt, p0001.txt, p0002.txt and 1,197 more are only in Python's memory: they're gone"), "a cell that writes many files names the first three and counts the rest", many.map(t => t.slice(0, 200)));

  const interactive = `from ipywidgets import interact
@interact(n=(1, 5))
def change(n=1):
    if n in (1, 2):
        with open("one.csv" if n == 1 else "two.csv", "w") as f:
            f.write("ok")
    print("slider", n)`;
  await ev(`(() => { const t = ${cellJs(0)}.querySelector('textarea'); t.value = ${JSON.stringify(interactive)}; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await run("slider 1");
  const slide = async n => {
    await ev(`(() => { const w = ${cellJs(0)}.querySelector('.interact input[type=range]'); w.value = ${n}; w.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await until(`${cellJs(0)}.querySelector(".out").innerText.includes("slider ${n}") && !${cellJs(0)}.matches(".queued,.running")`);
    return messages();
  };
  const changed = await slide(2), empty = await slide(3);
  ok(changed.length === 1 && changed[0] === written.replace("out.csv", "two.csv"), "a slider run names the file it just wrote", changed);
  ok(!empty.length, "a slider run without a write clears the earlier name", empty);

  const before = await pages();
  await until(`!!document.querySelector('#open-main:not([hidden])')`);
  await lockWorkspace();
  const code = "import helper, os\nprint('HERE', os.getcwd(), helper.VALUE, open('data.csv').read().strip())";
  // Type before the click in the same task, so the save timer cannot have fired, even on a slow machine.
  const point = await ev(`(() => {
    const a = document.querySelector('#open-main'), r = a.getBoundingClientRect();
    a.addEventListener("click", () => {
      const t = ${cellJs(1)}.querySelector('textarea');
      t.value = ${JSON.stringify(code)};
      t.dispatchEvent(new Event("input", { bubbles: true }));
    }, { capture: true, once: true });
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
  const targetId = await waitFor(async () => (await pages()).find(id => !before.includes(id)));
  try {
    // A tab may open at once for pop-up blockers, but it must not read the previous version.
    await sleep(400);
    const url = (await send("Target.getTargetInfo", { targetId })).targetInfo.url;
    ok(url === "about:blank", "Open ↗ waits for a blocked save before navigating", url);
    await ev("window.__release()");
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const there = async expression => (await send("Runtime.evaluate", { expression, returnByValue: true }, sessionId)).result?.value;
    const shown = await waitFor(() => there(`window.sagebrush?.imagesTest.ref() && document.querySelectorAll("#cells .cell textarea").length === 2 &&
      { ref: sagebrush.imagesTest.ref(), code: document.querySelectorAll("#cells .cell textarea")[1].value }`));
    ok(shown.ref === ref && shown.code === code, "Open ↗ opens the same notebook with the last edit already present", shown);
    if (shown.ref !== ref || shown.code !== code) return;
    await there(`document.querySelectorAll("#cells .cell .runb")[1].click()`);
    const output = await waitFor(async () => {
      const text = await there(`document.querySelectorAll("#cells .cell .out")[1]?.innerText.trim()`);
      return /HERE|Error/.test(text) && text;
    }, 90000);
    ok(output.includes("HERE /notes/sub 37 3,4"), "the other tab runs that edit with the notebook's own helper.py and data.csv", output);
  } finally {
    await send("Target.closeTarget", { targetId });
  }
});
