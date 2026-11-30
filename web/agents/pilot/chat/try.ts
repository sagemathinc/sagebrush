// The conversation pane alone, on the stub backend: for working on chat/ without the shell (bun chat/test-chat.mjs
// drives it in Chromium; `bun chat/test-chat.mjs --serve` serves it to look at).
import { Mock } from "../stub";
import { mountChat } from "./index";
import { initTimeago } from "../timeago";

import { Questions } from "../questions";
const B = new Mock();
// (questions on the stub, as the shell's adapter has them, so test-chat can drive the pane's question cards)
const Bq = B as unknown as { questions: Questions; answerQuestions(id: string): boolean | string; declineQuestions(id: string): void; emit(): void };
Bq.questions = new Questions(() => B.now, () => Bq.emit());
// (answers the agent can't take now (stopped, paused, working) aren't sent: the set stays open, its drafts kept, and the
//  pane says why)
Bq.answerQuestions = (id) => {
  const s = Bq.questions.sets.find((x) => x.id === id), t = Bq.questions.answer(id);
  if (!s || !t) return false;
  const refused = B.send(s.agent, t);
  if (typeof refused === "string") { s.state = "open"; s.answer = undefined; Bq.emit(); return refused; }
  return true;
};
Bq.declineQuestions = (id) => { const s = Bq.questions.sets.find((x) => x.id === id), t = Bq.questions.decline(id); if (s && t) B.send(s.agent, t); };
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
