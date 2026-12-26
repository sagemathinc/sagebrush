// ci: web-artifacts.2 order=99 runner=bun chrome
// Bookmarks of files, whiteboards and notebooks' cells (page/bookmark-files.ts; design/bookmarks.md), in real Chrome with
// two hosts: the icon in a file's head; its name, first lines and folder in the list; a press opens it beside the chat;
// renamed in Files, its bookmark goes along; deleted, it says so; this browser's own file is said to be another browser's
// where it is.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-bookmarks-files.mjs   (SHOTS=<folder>: pictures)
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-bookmarks-files", async (K) => {
  const { ok, P, H1, seen } = K, js = JSON.stringify, home = dirname(process.env.STUB_LOG), ROW = "#side-marks", B = "#mark-file";
  mkdirSync(join(home, "teaching"));
  writeFileSync(join(home, "teaching", "backups.md"), "# Backups\n\nNightly to the second disk, weekly off site.\n");
  copyFileSync(new URL("../../examples/board/calculus/gallery-calculus.board.json", import.meta.url).pathname, join(home, "relay.board.json"));
  const sums = K.chat(H1, "Partial sums");
  H1.chats.send(sums, { id: "u1", text: "hello" });
  await K.pair(H1); await K.pair(K.H2); await K.open(); await K.press(K.row(sums)); await P.until(`!!document.querySelector("#log .turn")`, 20_000);
  const marks = () => [...H1.global.all()].filter((r) => r.rec.kind === "mark" && !r.rec.data.gone).map((r) => r.rec.data), PLACE = `machine:${K.idOf(H1)}`;
  const LIST = `[...document.querySelectorAll("#marks-page .k-e")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`, list = () => P.ev(LIST);
  const row = (path) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === ${js(PLACE)} && r.dataset.path === ${js(path)} && !r.classList.contains("ft-place"))`;
  const open = async (path) => { await P.until(`!!${row(path)}`, 15_000); await P.ev(`(${row(path)}.scrollIntoView({ block: "center" }), ${row(path)}.click(), true)`); };
  const tab = (name) => seen(`document.querySelector("#artifacts .tab.on")?.innerText.includes(${js(name)}) && !!document.querySelector(${js(B)}) && !document.body.classList.contains("marks-on")`, 15_000);
  const on = (is) => seen(`document.querySelector(${js(B)})?.getAttribute("aria-pressed") === ${js(String(is))}`);

  // ---- a file
  await open("/teaching"); await open("/teaching/backups.md");
  ok(await tab("backups.md") && await seen(`/Nightly/.test(document.querySelector("#artifacts .pane-body").innerText)`) && await on(false), "a file's head has the icon", await P.ev(`document.querySelector("#artifacts")?.innerText.slice(0, 300)`));
  await K.press(B); await on(true);
  ok(await until(() => marks().length === 1, 15_000) && /^lite:\/teaching\/backups\.md$/.test(marks()[0].to), "bookmarked by its address", marks());
  await K.shot("file");
  await open("/relay.board.json"); await tab("relay"); await sleep(1500); await on(false); await K.press(B);
  ok(await until(() => marks().some((m) => m.kind === "board"), 15_000) && marks().find((m) => m.kind === "board").lines?.length > 20, "a whiteboard too, with what it says", marks());
  await K.press(ROW);
  ok(await seen(`${LIST}.length === 2 && /^relay\\.board\\.json .* lite:\\/ · /.test(${LIST}[0]) && /^backups\\.md # Backups Nightly.* lite:\\/teaching · /.test(${LIST}[1])`), "in the list: its name, its first lines, its folder", await list());
  await K.shot("files-list");
  await K.press("#marks-page .k-e:nth-child(2) .k-go");
  ok(await tab("backups.md") && await on(true), "a press opens it beside the chat");
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  await K.press(ROW); await seen(`${LIST}.length === 2`); await K.press("#marks-page .k-e:nth-child(2) .k-go");
  ok(await tab("backups.md"), "…also once its tab is closed");

  // ---- renamed here, and deleted
  await P.ev(`(${row("/teaching/backups.md")}.focus(), ${row("/teaching/backups.md")}.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true })), true)`);
  await P.until(`!!document.querySelector("#side-files-body input.ft-input")`); await sleep(50);
  await P.ev(`(document.querySelector("#side-files-body input.ft-input").focus(), true)`); await P.send("Input.insertText", { text: "copies" });
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  ok(await until(() => marks().some((m) => m.to === "lite:/teaching/copies.md" && m.title === "copies.md") && marks().length === 2, 15_000) && await on(true), "renamed in Files, its bookmark goes along", marks().map((m) => m.to));
  rmSync(join(home, "teaching", "copies.md"));
  await K.press(ROW);
  ok(await seen(`${LIST}.some((x) => /^copies\\.md .*it isn't there any more/.test(x))`, 15_000), "deleted, it says so, and its lines are there", await list());
  await K.press("#marks-page .k-e:nth-child(2) .k-go");
  ok(await seen(`/isn't there any more/.test(document.querySelector("#toast").innerText) && document.body.classList.contains("marks-on")`, 3000), "…and why, as it's pressed");
});
