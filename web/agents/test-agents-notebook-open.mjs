// ci: web-artifacts.2 order=12 runner=bun chrome
// A workspace notebook in the classic pane, opened on its own page in another tab.
//   CHROME=google-chrome bun web/agents/test-agents-notebook-open.mjs
import { call, cellJs, converse, docFor, ev, lockWorkspace, ok, openNotebook, pair, refOf, send, sleep, suite, until } from "./test-artifacts-kit.mjs";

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
  const cells = [{ code: "print('here')" }, { code: "# to be edited" }];
  await call("workspace.create", { path, content: docFor(path, cells), mode: "python" });
  await openNotebook(path);
  const ref = await refOf(path);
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
