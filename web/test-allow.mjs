// ci: none (imported by other suites, not one itself: web/test-catalog.mjs, web/test-chunk-stall.mjs, web/test-pandas-on-demand.mjs, web/test-pkgset-page.mjs, web/test-png.mjs, web/test-pwa-first-visit.mjs, web/test-pwa.mjs, web/test-reactive.mjs, web/test-reactive-property.mjs, web/test-replay.mjs, web/test-runner-broker.mjs, web/test-runner.mjs, web/share/test-share-broker.mjs, web/share/test-share-dialog.mjs, web/share/test-share-ui.mjs, web/workspace/test-workspace-pages.mjs)
// The person allowing the open notebook's file changes, as a person does: File > Permissions…, its switch, then
// Escape, each a trusted input through the DevTools protocol (a synthetic click changes nothing). Every notebook starts
// with file changes off (confinement phase 1b: William's O1 and O6), so a suite whose notebook writes files calls this
// once the notebook is open and before the cells that write. `send` is the suite's DevTools sender, `ev` its evaluate
// (an expression's value, promises awaited).
export async function allowFiles(send, ev) {
  if (await ev("window.sagebrush?.permissions?.()?.files === true")) return;
  // (each is clicked once it's there, in its place, with nothing over it, and takes a click: what the click before it opened)
  const click = async (sel) => {
    let r = null, was = "";
    for (const end = Date.now() + 5000; ; ) {
      r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, at = document.elementFromPoint(x, y); return b.width && !e.disabled && at && (e.contains(at) || !!e.labels && [...e.labels].some((l) => l.contains(at))) ? { x, y } : null; })()`);
      const now = JSON.stringify(r);
      if (r && now === was) break;
      if (Date.now() > end) throw new Error("allowFiles: no " + sel);
      was = now;
      await new Promise((ok) => setTimeout(ok, 15));
    }
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
  };
  // (a write the notebook already tried, refused, has its prompt open: a modal over the page, File behind it. The person
  // closes it first (Escape), unanswered, then goes to File > Permissions…)
  const esc = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await new Promise((ok) => setTimeout(ok, 200)); };
  if (await ev("!!document.querySelector('#filesbar')?.open")) await esc();
  await click("#filebtn");
  await click("#permsmenu");
  await click("#filesperm");
  for (const end = Date.now() + 2000; Date.now() < end && !(await ev("window.sagebrush?.permissions?.()?.files === true")); ) await new Promise((ok) => setTimeout(ok, 15));
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  if (!(await ev("window.sagebrush?.permissions?.()?.files === true"))) throw new Error("allowFiles: the notebook's file changes are still off");
}
