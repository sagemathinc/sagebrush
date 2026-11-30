// The conversation pane alone, on the stub backend: for working on chat/ without the shell (bun chat/test-chat.mjs
// drives it in Chromium; `bun chat/test-chat.mjs --serve` serves it to look at).
import { Mock } from "../stub";
import { mountChat } from "./index";
import { initTimeago } from "../timeago";

const B = new Mock();
initTimeago(() => B.now);
const pick = document.getElementById("agent") as HTMLSelectElement;
const box = document.getElementById("pane")!;
let pane: { dispose(): void } | null = null;
const mount = () => { pane?.dispose(); pane = mountChat(box, pick.value, B, { mode: "log" }); };
pick.innerHTML = B.agents.map((a) => `<option value="${a.id}">${a.name}</option>`).join("");
pick.onchange = mount;
(document.getElementById("speed") as HTMLSelectElement).onchange = (e) => { B.speed = Number((e.target as HTMLSelectElement).value); };
mount();
(window as unknown as { pilot: Mock; remount: () => void }).pilot = B;
(window as unknown as { remount: () => void }).remount = mount;
