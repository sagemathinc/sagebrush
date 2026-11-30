// Questions an agent asks the person (F1, after CoCalc's request_user_input, with what it lacks: an agent can revise a
// question it asked, saying why, or withdraw it, and the person sees exactly what changed). A set of questions is
// asked together and answered together; each revision keeps the earlier ones; a draft survives a revision, and an
// answer given to a question that then changed is marked, never silently applied to words the person didn't see.
// The sets are the fleet's (mock/questions.ts: question.ask / revise / withdraw / answer / decline); the page keeps the
// person's drafts and what they have seen.
import type { QAnswer, QOption, QuestionSet } from "./mock/types";
import { unchangedSince } from "./mock/questions";
export type { QAnswer, QOption, QRevision, Question, QuestionSet } from "./mock/types";

import { makeEditor, type Editor } from "./editor";
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const same = (a: QuestionSet, qid: string, rev: number) => unchangedSince(a, qid, rev);

/** what changed for each question between the revision the person last saw (or answered) and now */
export function changes(set: QuestionSet, since: number) {
  const old = set.history.find((h) => h.revision === since)?.questions ?? [];
  const out = new Map<string, "new" | "changed" | "same">();
  for (const q of set.questions) { const o = old.find((x) => x.id === q.id); out.set(q.id, !o ? "new" : same(set, q.id, since) ? "same" : "changed"); }
  const removed = old.filter((o) => !set.questions.some((q) => q.id === o.id));
  return { per: out, removed, old };
}

export class Questions {
  /** the person's drafts, per set and question, with the revision each was written against */
  drafts = new Map<string, Record<string, QAnswer & { revision: number }>>();
  /** the revision the person last looked at, per set (to mark what changed since) */
  seen = new Map<string, number>();
  constructor(private source: { readonly questions: QuestionSet[] }) {}
  get sets() { return this.source.questions; }
  open(agent?: string) { return this.sets.filter((s) => s.state === "open" && (!agent || s.agent === agent)); }
  /** the drafts of a set; a set a revision opened again offers its earlier answer as drafts (unchanged questions stay
   *  answered, changed ones are marked for the person to check) */
  draftsOf(s: QuestionSet) {
    let d = this.drafts.get(s.id);
    if (!d && s.state === "open" && s.answer) { d = {}; for (const [k, v] of Object.entries(s.answer.values)) d[k] = { ...v, revision: s.answer.revision }; this.drafts.set(s.id, d); }
    return d ?? {};
  }
  draft(id: string, qid: string, v: QAnswer) { const s = this.sets.find((x) => x.id === id); if (!s) return; const d = { ...this.draftsOf(s) }; d[qid] = { ...v, revision: s.revision }; this.drafts.set(id, d); }
  /** the answer to every question of the current revision (a draft written against an older revision of a question
   *  that has since changed doesn't count until the person touches it again) */
  ready(s: QuestionSet) {
    const d = this.draftsOf(s);
    return s.questions.every((q) => { const a = d[q.id]; return !!a && (a.choice.length > 0 || !!a.text.trim()) && (a.revision === s.revision || this.unchangedSince(s, q.id, a.revision)); });
  }
  unchangedSince(s: QuestionSet, qid: string, rev: number) { return unchangedSince(s, qid, rev); }
  /** what question.answer sends: the drafts of the current revision */
  values(s: QuestionSet) { const d = this.draftsOf(s), v: Record<string, QAnswer> = {}; for (const q of s.questions) v[q.id] = { choice: d[q.id]?.choice ?? [], text: d[q.id]?.text ?? "" }; return v; }
}

/** a set as a card: its questions with what changed since the person last saw it, the drafts, and Send / Decline */
export function questionCard(Q: Questions, s: QuestionSet, opts: { compact?: boolean; agentName: string; timeago: (t: number) => string; md: (s: string) => string; onSend: (id: string) => void; onDecline: (id: string) => void; onOpen?: () => void }): HTMLElement {
  const d = Q.draftsOf(s), seen = Q.seen.get(s.id) ?? (s.answer?.revision ?? 1);
  const ch = changes(s, s.state === "open" && s.answer ? s.answer.revision : seen);
  const div = document.createElement("div");
  div.className = `qcard ${s.state}`;
  div.dataset.qset = s.id;
  const reopened = s.state === "open" && s.answer && s.answer.revision < s.revision;
  const banner = s.state === "answered" && s.answer && s.revision > s.answer.revision ? `<div class="qnote w">Revised after you answered, with nothing new to answer: ${esc(opts.agentName)}: “${esc(s.note ?? "")}”</div>`
    : s.state === "withdrawn" ? `<div class="qnote w">Withdrawn by ${esc(opts.agentName)} ${opts.timeago(s.updated)}${s.note ? `: ${esc(s.note)}` : ""}</div>`
    : s.revision > seen || reopened ? `<div class="qnote">${reopened ? "Changed after you answered" : "Changed while you were reading"}: revision ${s.revision}, ${opts.timeago(s.updated)}${s.note ? `. ${esc(opts.agentName)}: “${esc(s.note)}”` : ""}</div>` : "";
  const head = `<div class="qhead"><b>❓ ${esc(s.title)}</b><span class="qmeta">${esc(opts.agentName)} · ${opts.timeago(s.created)}${s.revision > 1 ? ` · revision ${s.revision}` : ""}${s.blocking ? " · its turn waits" : ""}</span></div>`;
  if (opts.compact) {
    div.innerHTML = `${head}${banner}<ol class="qlist">${s.questions.map((q) => `<li>${esc(q.header)}${ch.per.get(q.id) !== "same" && s.revision > 1 ? ` <span class="qtag">${ch.per.get(q.id)}</span>` : ""}</li>`).join("")}</ol><div class="row"><button class="small primary" data-qopen>Answer</button></div>`;
    div.querySelector("[data-qopen]")?.addEventListener("click", () => opts.onOpen?.());
    return div;
  }
  const body = s.questions.map((q, i) => {
    const a = d[q.id], c = ch.per.get(q.id), was = ch.old.find((o) => o.id === q.id);
    const stale = a && a.revision < s.revision && !Q.unchangedSince(s, q.id, a.revision);
    const given = s.answer?.values[q.id];
    const opt = (o: QOption) => `<label class="qopt"><input type="${q.kind === "multi" ? "checkbox" : "radio"}" name="${esc(s.id)}:${esc(q.id)}" value="${esc(o.label)}" ${a?.choice.includes(o.label) ? "checked" : ""} ${s.state !== "open" ? "disabled" : ""}><span><b>${esc(o.label)}</b>${o.recommended ? ` <span class="qtag rec">recommended</span>` : ""}${o.description ? `<span class="qdesc">${esc(o.description)}</span>` : ""}</span></label>`;
    return `<section class="q ${c === "changed" && (s.revision > seen || reopened) ? "chg" : ""}" data-q="${esc(q.id)}"><div class="qh">${i + 1}. ${esc(q.header)}${c !== "same" && s.revision > 1 && (s.revision > seen || reopened) ? ` <span class="qtag">${c}</span>` : ""}</div>
      <div class="qtext">${opts.md(q.text)}</div>
      ${c === "changed" && was && (s.revision > seen || reopened) ? `<details class="qwas"><summary>What it said before</summary><div class="qtext">${opts.md(was.text)}</div>${was.options.length ? `<div class="qdesc">Options were: ${was.options.map((o) => esc(o.label)).join(", ")}</div>` : ""}</details>` : ""}
      ${q.options.map(opt).join("")}
      ${s.state === "open" ? `<div class="qbox" data-qbox="${esc(q.id)}"></div>` : ""}
      ${stale ? `<div class="qwarn">You answered an earlier version of this question; check your answer against the new one.</div>` : ""}
      ${given && s.state === "open" && reopened ? `<div class="qdesc">You answered revision ${s.answer!.revision}: ${esc([...given.choice, given.text].filter(Boolean).join("; "))}</div>` : ""}
      ${given && s.state === "answered" ? `<div class="qgiven">Your answer: ${esc([...given.choice, given.text].filter(Boolean).join("; "))}</div>` : ""}</section>`;
  }).join("");
  const removed = s.state === "open" && (s.revision > seen || reopened) && ch.removed.length ? `<div class="qnote w">Removed in revision ${s.revision}: ${ch.removed.map((q) => esc(q.header)).join(", ")}</div>` : "";
  const ready = Q.ready(s);
  div.innerHTML = `${head}${banner}${removed}${body}${s.state === "open" ? `<div class="row"><button class="small primary" data-qsend ${ready ? "" : "disabled"}>${reopened ? "Send the new answers" : "Send answers"}</button><button class="small" data-qdecline>Decline</button><span class="qmeta">${ready ? "" : "Answer every question to send."}</span></div>`
    : s.state === "answered" ? `<div class="qmeta">Sent ${opts.timeago(s.answer!.at)}, answering revision ${s.answer!.revision}.</div>` : s.state === "declined" ? `<div class="qmeta">Declined.</div>` : ""}`;
  // (G2: every question has its own answer box, Sagebrush's Markdown editor with pictures, whatever its options: an
  //  agent can always make sense of words)
  const boxes = new Map<string, Editor>();
  const read = (fs: HTMLElement): QAnswer => ({ choice: Array.from(fs.querySelectorAll<HTMLInputElement>("input:checked")).map((x) => x.value), text: boxes.get(fs.dataset.q!)?.value ?? "" });
  const update = (fs: HTMLElement) => {
    Q.draft(s.id, fs.dataset.q!, read(fs));
    fs.querySelector(".qwarn")?.remove();
    const b = div.querySelector<HTMLButtonElement>("[data-qsend]"); if (b) { const r = Q.ready(s); b.disabled = !r; const m = b.parentElement!.querySelector(".qmeta"); if (m) m.textContent = r ? "" : "Answer every question to send."; }
  };
  for (const q of s.questions) {
    const slot = div.querySelector<HTMLElement>(`[data-qbox="${CSS.escape(q.id)}"]`); if (!slot) continue;
    const fs = slot.closest<HTMLElement>("section[data-q]")!;
    const ed = makeEditor({ value: d[q.id]?.text ?? "", placeholder: q.options.length ? "Say more, or answer in your own words (optional)" : "Your answer", minRows: q.options.length ? 1 : 3, onChange: () => update(fs), onSend: () => { if (Q.ready(s)) opts.onSend(s.id); } });
    boxes.set(q.id, ed); slot.append(ed.el);
  }
  div.addEventListener("change", (ev) => { const fs = (ev.target as HTMLElement).closest<HTMLElement>("section[data-q]"); if (fs) update(fs); });
  div.querySelector("[data-qsend]")?.addEventListener("click", () => opts.onSend(s.id));
  div.querySelector("[data-qdecline]")?.addEventListener("click", () => opts.onDecline(s.id));
  // (what the person saw: the changes stay marked until they've looked at this revision once and moved on)
  queueMicrotask(() => { if (div.isConnected && s.state === "open") setTimeout(() => { if (div.isConnected) Q.seen.set(s.id, s.revision); }, 4000); });
  return div;
}

export const QUESTION_CSS = `
.qcard { border: 1px solid #f0d48a; background: #fffcf2; border-radius: 10px; padding: 10px 12px; margin: 8px 0; font-size: 13px; }
.qcard.answered, .qcard.declined, .qcard.withdrawn { background: #fbfaf7; border-color: var(--line, #e2dfd6); }
.qhead { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; margin-bottom: 6px; }
.qmeta { color: var(--muted, #6b6458); font-size: 12px; }
.qnote { background: #fff1cc; color: #7a4a00; border-radius: 8px; padding: 5px 8px; margin: 6px 0; }
.qnote.w { background: #f0eee8; color: #4d483f; }
.qcard section.q { border: 1px solid var(--line, #e2dfd6); border-radius: 8px; margin: 8px 0; padding: 8px 12px 10px; background: #fff; }
.qcard section.q.chg { border-color: #e0a92e; box-shadow: 0 0 0 2px #fff1cc; }
.qcard .qh { font-weight: 600; margin-bottom: 4px; }
.qbox { border: 1px solid var(--line, #e2dfd6); border-radius: 8px; padding: 4px 8px; margin-top: 6px; background: #fff; }
.qbox:focus-within { border-color: #b5b0a0; }
.qtext p { margin: 2px 0 6px; }
.qopt { display: flex; gap: 8px; align-items: flex-start; padding: 3px 0; cursor: pointer; }
.qopt input { margin-top: 3px; }
.qdesc { display: block; color: var(--muted, #6b6458); font-size: 12px; }
.qtag { font-size: 11px; border-radius: 8px; padding: 0 6px; background: #fff1cc; color: #9a5b00; font-weight: 500; }
.qtag.rec { background: #e6f4e4; color: #2e7d32; }
.qcard textarea { width: 100%; box-sizing: border-box; margin-top: 4px; font: inherit; }
.qwarn { color: #9a5b00; font-size: 12px; margin-top: 4px; }
.qgiven { color: #2e7d32; font-size: 12px; margin-top: 4px; }
.qwas { font-size: 12px; margin: 2px 0 6px; }
.qwas .qtext { text-decoration: line-through; color: var(--muted, #6b6458); }
.qlist { margin: 4px 0 6px 18px; padding: 0; }
.qcard .row { display: flex; gap: 8px; align-items: center; margin-top: 6px; }
.pc-qbar { display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: #fff1cc; border-bottom: 1px solid #f0d48a; font-size: 13px; color: #7a4a00; }
.pc-qbar button { margin-left: auto; }
.pc-qpanel { max-height: 55%; overflow: auto; padding: 4px 12px; border-bottom: 1px solid var(--line, #e2dfd6); background: #fffdf7; }
.pc-qpanel[hidden], .pc-qbar[hidden] { display: none; }
`;
