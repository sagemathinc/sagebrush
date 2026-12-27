// ci: web-hosts.1 order=72 runner=bun chrome
// The chat list while agents work (page/sidebar.ts): only the row of the chat that changed is drawn anew, the others stay the
// very same elements, in the right order. So what the person is at in it stays: a chat's menu, a name being typed, the
// button the keyboard is on, and how far it's scrolled. A row that stayed says and does what its chat is now.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-list-keeps.mjs
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-list-keeps", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify, N = 40, name = (i) => `Agent ${String(i).padStart(2, "0")}`;
  const ids = Array.from({ length: N }, (_, i) => K.chat(H1, name(i))), other = K.chat(H2, "Upgrade");
  let n = 0;
  const works = async (id, H = H1) => { await sleep(5); H.chats.send(id, { id: `w${++n}`, text: "Go on" }); await until(() => H.chats.list().find((x) => x.id === id)?.running !== true); };
  for (const x of [...ids].reverse()) await works(x);
  await works(other, H2);
  await K.pair(H1); await K.pair(H2);
  await K.size(1280, 700);
  await K.press(K.row(other));
  const part = () => P.ev(`(${K.LIST}.find((s) => s[0] === "On lite") ?? []).slice(1).filter((x) => x !== "New chat").join()`), latest = () => H1.chats.list().filter((c) => ids.includes(c.id)).sort((a, b) => b.updated - a.updated).map((c) => c.title).join();
  const settled = async () => { for (let i = 0; i < 40 && (await part()) !== latest(); i++) await sleep(100); await sleep(400); return (await part()) === latest(); };
  await P.ev(`(document.activeElement?.blur(), true)`);
  await K.mouse("mouseMoved", { x: 900, y: 500 }, { buttons: 0, button: "none" });
  ok(await settled(), "LK-first: forty agents, the latest first", [await part(), latest()]);

  /** The rows drawn anew from now on, by their chats. */
  const watch = () => P.ev(`(() => { window.__obs?.disconnect(); window.__anew = []; window.__had = new Set(document.querySelectorAll("#threads .trow")); window.__obs = new MutationObserver((l) => { for (const m of l) for (const e of m.addedNodes) if (e.matches?.(".trow") && !window.__had.has(e)) { window.__had.add(e); window.__anew.push(e.querySelector(".tname").textContent); } }); window.__obs.observe(document.querySelector("#threads"), { childList: true }); return true; })()`);
  const anew = () => P.ev(`[...new Set(window.__anew)].join()`);

  await watch();
  await works(ids[30]);
  ok((await settled()) && (await anew()) === name(30) && (await part()).startsWith(name(30)), "LK-one: an agent far down works: it's at the top, and its row alone is drawn anew", { anew: await anew(), top: (await part()).slice(0, 40) });
  await watch();
  for (const i of [3, 39, 0, 17, 3]) await works(ids[i]);
  ok((await settled()) && (await anew()).split(",").sort().join() === [0, 3, 17, 39].map(name).join(), "LK-more: …four of them: those four, and the order is right", { anew: await anew(), part: await part(), want: latest() });
  // (another chat shown: the two rows it's about)
  await watch();
  await K.press(K.row(ids[17])); await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(ids[17])}`); await sleep(300);
  const two = (await anew()).split(",");
  ok((await P.ev(`document.querySelectorAll("#threads .thread.on").length`)) === 1 && [name(17), "Upgrade"].every((x) => two.includes(x)) && two.every((x) => [name(17), "Upgrade", "New chat"].includes(x)), "LK-shown: another chat shown: its row and that of the one before", await anew());

  // ---- a chat's menu
  const more = (id) => `document.querySelector('${K.row(id)}').parentElement.querySelector(".thread-more")`;
  await P.ev(`(window.__more = ${more(ids[17])}, window.__more.click(), true)`);
  await seen(`!!document.querySelector(".tmenu")`);
  await works(ids[25]); await settled();
  ok(await P.ev(`!!document.querySelector(".tmenu") && document.activeElement.closest(".tmenu") !== null && window.__more.isConnected && window.__more === ${more(ids[17])}`), "LK-menu: a chat's menu is open, another agent works: it stays, with the keyboard in it, and its ⋯ is the one that was pressed");

  // ---- its name being typed
  await K.item("Rename");
  await seen(`!!document.querySelector("input.trename")`);
  await P.send("Input.insertText", { text: "Half a na" });
  await works(ids[26]); await sleep(700);
  await P.send("Input.insertText", { text: "me" });
  ok((await P.ev(`document.activeElement.matches("input.trename") && document.activeElement.value`)) === "Half a name", "LK-rename: a name is being typed, another agent works: it goes on being typed", await P.ev(`document.querySelector("input.trename")?.value ?? null`));
  await P.key("Enter", { windowsVirtualKeyCode: 13 });
  ok((await seen(`document.querySelector('${K.row(ids[17])} .tname')?.textContent === "Half a name"`)) && (await until(() => H1.chats.list().find((c) => c.id === ids[17])?.title === "Half a name")) && (await settled()) && !(await P.ev(`!!document.querySelector("input.trename")`)), "…Enter: the chat has it, and the list has what the other did meanwhile", await part());
  // (Escape puts back what was there: the row is whole again)
  await P.ev(`(${more(ids[17])}.click(), true)`); await K.item("Rename"); await seen(`!!document.querySelector("input.trename")`);
  await P.key("Escape", { windowsVirtualKeyCode: 27 });
  ok(await seen(`document.querySelector('${K.row(ids[17])} .tname')?.textContent === "Half a name" && !document.querySelector("input.trename") && document.querySelectorAll("#threads .trow").length === document.querySelectorAll("#threads .trow > .thread").length`), "…Escape in it: the row as it was, and every row whole");

  // ---- the keyboard, and the scroll
  await P.ev(`(window.__at = ${more(ids[8])}, window.__at.focus(), window.__blurs = 0, window.__at.addEventListener("blur", () => window.__blurs++), true)`);
  await works(ids[31]); await works(ids[2]); await settled();
  ok(await P.ev(`document.activeElement === window.__at && window.__at.isConnected && window.__blurs === 0`), "LK-focus: the keyboard on a row's ⋯, others go to the top: it never leaves it");
  const box = `(() => { let p = document.querySelector("#threads .thread"); while (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement; return p; })()`;
  await P.ev(`(document.activeElement.blur(), ${box}.scrollTop = 300, true)`); await sleep(200);
  const was = await P.ev(`${box}.scrollTop`);
  await works(ids[36]); await works(ids[5]); await settled();
  ok(was > 100 && (await P.ev(`${box}.scrollTop`)) === was, "LK-scroll: scrolled down, others go to the top: the list isn't scrolled", [was, await P.ev(`${box}.scrollTop`)]);

  // (at its very end, the keyboard on the last heading, which is drawn anew: the list is never shorter meanwhile)
  await P.ev(`(document.querySelector('#threads .thost[data-key="browser"] .thost-name').focus(), ${box}.scrollTop = 1e6, true)`); await sleep(200);
  const end = await P.ev(`${box}.scrollTop`), ends = [];
  for (const i of [12, 37, 21]) { await works(ids[i]); await settled(); ends.push(await P.ev(`${box}.scrollTop`)); }
  ok(end > was && ends.every((y) => y === end) && (await P.ev(`document.activeElement.matches('#threads .thost[data-key="browser"] .thost-name')`)), "…at its end, the keyboard on the last heading: nor there, and the keyboard is still on it", [end, ends]);
  // (and the one the keyboard is on moves itself)
  await P.ev(`(${more(ids[14])}.focus({ preventScroll: true }), ${box}.scrollTop = 0, true)`); await sleep(200);
  await works(ids[14]); await settled();
  ok(await P.ev(`document.activeElement === ${more(ids[14])}`), "…the one it's on goes to the top itself: it goes with it");

  // ---- a row that stayed is its chat's as it is now
  await watch();
  H1.chats.set(ids[8], { title: "Called anew" });
  await seen(`document.querySelector('${K.row(ids[8])} .tname')?.textContent === "Called anew"`);
  await P.ev(`(${more(ids[8])}.click(), true)`); await K.item("Rename"); await seen(`!!document.querySelector("input.trename")`);
  ok((await P.ev(`document.querySelector("input.trename").value`)) === "Called anew" && (await anew()) === "Called anew", "LK-now: named elsewhere: its row says it, and its menu's Rename begins with it", [await P.ev(`document.querySelector("input.trename").value`), await anew()]);
  await P.key("Escape", { windowsVirtualKeyCode: 27 });
  await seen(`!document.querySelector("input.trename")`);

  // ---- a row held by the mouse while others work: it's dropped where it was put, and the list is right after
  await P.ev(`(${box}.scrollTop = 0, true)`);
  const g = await K.drag(K.row(ids[5])), kept = await P.ev(`(window.__drag = document.querySelector("#threads .trow.dragging"), window.__order = ${K.LIST}.flat().join(), !!window.__drag)`);
  await works(ids[33]); await sleep(700);
  ok(kept && (await P.ev(`window.__drag.isConnected && window.__drag.matches(".dragging") && ${K.LIST}.flat().join() === window.__order`)), "LK-drag: a chat is being dragged, another works: nothing moves under it");
  await g.cancel();
  await K.mouse("mouseMoved", { x: 900, y: 500 }, { buttons: 0, button: "none" });
  ok((await settled()) && !(await P.ev(`!!document.querySelector("#threads .dragging")`)), "…let go with Escape: the list has what came meanwhile", [await part(), latest()]);
  ok(await P.ev(`(() => { const l = [...document.querySelectorAll("#threads .thread")].map((x) => x.dataset.thread); return new Set(l).size === l.length; })()`), "LK-once: every chat is there once");
});
