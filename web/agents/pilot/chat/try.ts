// The conversation pane alone, on the stub backend: for working on chat/ without the shell (bun chat/test-chat.mjs
// drives it in Chromium; `bun chat/test-chat.mjs --serve` serves it to look at).
import { Mock } from "../stub";
import { mountChat } from "./index";
import { initTimeago } from "../timeago";

import { Questions } from "../questions";
import { QuestionStore, answerText, declineText } from "../mock/questions";
const B = new Mock();
// (questions on the stub, kept by the fleet's own store, so test-chat can drive the pane's question cards)
const Bq = B as unknown as { qstore: QuestionStore; questions: Questions; answerQuestions(id: string): Promise<boolean | string>; declineQuestions(id: string): void; emit(): void };
const store = Bq.qstore = new QuestionStore(() => B.now, () => Bq.emit());
Bq.questions = new Questions({ get questions() { return store.sets; } });
// (answers the agent can't take now (stopped, paused, working) aren't sent: the set stays open, its drafts kept, and the
//  pane says why)
Bq.answerQuestions = async (id) => {
  const s = store.sets.find((x) => x.id === id);
  if (!s || !Bq.questions.ready(s)) return false;
  try { store.answer(id, s.revision, Bq.questions.values(s)); } catch (e) { return (e as Error).message; }
  const refused = B.send(s.agent, answerText(s));
  if (typeof refused === "string") { store.unanswer(s.id); return refused; }
  Bq.questions.drafts.delete(id);
  return true;
};
Bq.declineQuestions = (id) => { const s = store.decline(id); B.send(s.agent, declineText(s)); };
initTimeago(() => B.now);
const pick = document.getElementById("agent") as HTMLSelectElement;
const box = document.getElementById("pane")!;
let pane: { dispose(): void } | null = null;
const mount = () => { pane?.dispose(); pane = mountChat(box, pick.value, B, { mode: "log" }); };
pick.replaceChildren(...B.agents.map((a) => new Option(a.name, a.id)));
pick.onchange = mount;
(document.getElementById("speed") as HTMLSelectElement).onchange = (e) => { B.speed = Number((e.target as HTMLSelectElement).value); };
mount();
(window as unknown as { pilot: Mock; remount: () => void }).pilot = B;
(window as unknown as { remount: () => void }).remount = mount;
