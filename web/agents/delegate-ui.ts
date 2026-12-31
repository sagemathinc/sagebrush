// The Agents page's Delegate controls (Pair and Delegate plan, UI r3.2 §2; UI-3), drawn from delegate.ts's model:
//   - the switch in the header ("Delegate: on/off"): on after the person confirms what it allows; off with a
//     confirmation that may also close the running tasks for good (unticked), sent first; the page's task actions
//     disabled from the moment it starts turning off;
//   - Task… beside Send (William, Dec 10 2026: the person types the task in the message box, as always, then chooses
//     Task… instead of Send): off while the box is empty; a dialog with no editor says what will happen, with the
//     documents (the file open in the pane, editable) and, folded under Options, where it runs (this computer) and
//     May run code (only if the grant may, frozen at Start; said outside Options while ticked); the title is the task's first line;
//   - the Tasks list under the chats, each with its chip, under a heading that folds it; the merged and closed ones
//     behind a line of their own;
//   - a task's view in place of the chat: its status, its thread (what the person asked, and the agent's turns), and its proposal's card, which
//     opens the proposal view (the review chunk's) in a dialog, with its actions: Merge (delegate-merge.ts: each
//     conflict picked first; an incomplete one said on the task's chip, and a kept one finished after a reload),
//     Close, and Ask for changes (S3 P2: a note, with the person's current versions of the task's own files, back to
//     the same task; its next round replaces the one shown, in place).
// Shown only for an agent on this computer whose hello offers delegate.1: nothing changes for any other.
import type { Thread, Turn } from "../workspace/agent-chat/events";
import { AgentError, type AgentPairing } from "../workspace/agent-pair";
import { chipOf, currentOf, DELEGATE_LIMITS, DELEGATE_MISSING_TEXT, DELEGATE_TEXT, type DelegateDoc, type DelegateMissing, type DelegateTasks } from "./delegate";
import { MergeError, clearPicks, closeRest, isDone, loadPicks, mergedParams, newRecord, prepare, recordOf, revise, run, savePicks, unpicked, unresolved, type FileMerge, type MergeIO, type MergeRecord, type Picks, type Pinned } from "./delegate-merge";

export const DELEGATE_UI_TEXT = {
  switchOn: "Tasks: on",
  switchOff: "Tasks: off",
  switchTurning: "Tasks: turning off…",
  onTitle: "Allow tasks on this computer?",
  onBody: (agent: string) => `${agent} works on its own copy of the documents you choose, on this computer, and proposes the changes back to you. Turning this on lets this page start tasks, and read every existing task of this agent installation. You can turn it off at any time.`,
  offTitle: "Turn off tasks?",
  offBody: "This page will no longer start or read tasks. Running turns stop; your tasks stay available.",
  alsoClose: (n: number) => `Also close ${n === 1 ? "my running task" : `my ${n} running tasks`} for good`,
  closeFailed: (n: number) => `Tasks are off. ${n === 1 ? "One task" : `${n} tasks`} couldn't be closed.`,
  button: "Task…",
  buttonTitle: "Run what you typed as a task: the agent works on it in the background, on its own copy, and comes back with changes for you to review",
  buttonEmpty: "Type the task in the message box first",
  sheetTitle: "Run this as a task?",
  sheetBody: (agent: string) => `${agent} works on it in the background, on its own copy of the documents below. When it's done, you get a proposal: review the changes, then merge them, ask for changes, or close it. Your files don't change until you merge.`,
  sheetTask: "Task",
  sheetDocs: "Documents",
  addDoc: "Add a document",
  options: "Options",
  runBg: "Run in background",
  where: "This computer",
  whereNote: "The task's copy and its runs stay on this computer.",
  run: "May run code",
  runNote: "Fixed for this task once it starts.",
  runsHere: "It may run code on this computer.",
  runNotGranted: "Your grant to this agent doesn't allow running code.",
  /** …and where its command is */
  runsOldHow: ["Stop yours where it runs, then start it again with ", "the newest command", "."] as const,
  runsUnavailable: "Running code in a delegated task isn't available yet.",
  noDocs: "No documents: add one under Documents, or open a file in the pane first.",
  noTask: "Type the task in the message box first.",
  missingDoc: (path: string) => `${path} isn't in this workspace yet: create it first (Files…), or choose a file that's there.`,
  starting: "Starting…",
  startUnsure: "The agent didn't answer, so the task may have started all the same. Look for it under the chats before you run it again.",
  cancelling: (title: string) => `Cancelling “${title}”…`,
  cancelled: (title: string) => `Cancelled. “${title}” had already reached the agent: it's stopped there.`,
  cancelFailed: (title: string, m: string) => `“${title}” had already reached the agent, and couldn't be stopped: ${m}. Turning Tasks off stops it.`,
  cancelUnsure: (title: string) => `The agent didn't answer, so “${title}” may have started before you cancelled. If it's listed under the chats, turning Tasks off stops it.`,
  tasks: "Tasks",
  done: (n: number) => `${n} finished`,
  steer: "Stop and tell Claude…",
  steerSend: "Stop and send",
  steerNote: "What should Claude know? When you choose Stop and send, the task stops, then resumes with this note.",
  resume: "Resume",
  resumeNote: "Resume with a note…",
  resumeNoteHint: "What should Claude know when it carries on?",
  stopping: "Stopping…",
  resuming: "Resuming…",
  cancel: "Cancel",
  away: "Agent not connected: these are the tasks it had when the page last heard from it.",
  skipped: (n: number) => (n === 1 ? "One event of this task couldn't be shown here." : `${n} events of this task couldn't be shown here.`),
  proposal: (n: number, base: string, commit: string) => `Proposal: ${n === 1 ? "1 file" : `${n} files`} changed · base ${base.slice(0, 7)} · proposal ${commit.slice(0, 7)}`,
  review: "Review and merge…",
  cardMerged: "Merged into your files",
  cardClosed: "Closed: not used",
  merge: "Merge",
  merging: "Merging…",
  mergeFailed: "Couldn't merge.",
  pickAll: (n: number) => `Pick a side for ${n === 1 ? "the conflict" : `each of the ${n} conflicts`}, then Merge.`,
  picksDropped: (paths: string[]) => `Your picks for ${paths.join(", ")} were made against another version: pick again.`,
  yours: "Yours",
  keepMine: "Keep mine",
  take: (agent: string) => `Take ${agent}'s`,
  incomplete: "Merge incomplete",
  incompleteBody: (paths: string[]) => `${paths.length === 1 ? "This file" : "These files"} couldn't be merged: ${paths.join(", ")}. Each changed, or couldn't be read or written, while the merge was written. Merge again to merge ${paths.length === 1 ? "it" : "them"} as ${paths.length === 1 ? "it is" : "they are"} now, or close what's left. The files already written stay as they are.`,
  closeRest: "Close what's left",
  merged: "Merged: your files have the changes.",
  mergedPart: (written: string[], left: string[]) => `Recorded. ${written.length ? `Merged: ${written.join(", ")}.` : "Nothing was merged."} Left as they were: ${left.join(", ")}.`,
  notRecorded: (m: string) => `The agent didn't record this decision: ${m}. Files already written keep their changes.`,
  notRecordedYet: "The agent hasn't recorded this decision yet. Files already written keep their changes. Merge again to try again.",
  ask: "Ask for changes",
  closeTask: "Close",
  closeTitle: "Close this proposal?",
  closeBody: "The task ends here and its proposal isn't used. Your files don't change.",
  closeOk: "Close the task",
  closed: "Task closed",
  closeTaskFailed: "Couldn't close the task.",
  stale: "The task moved on since you opened this: here it is as it is now.",
  newRound: (n: number) => `A new proposal (round ${n}) replaces the one you were reading.`,
  askLabel: "What should change?",
  askPlaceholder: "For example: call the section Findings, and keep the plot's colors.",
  askFiles: (paths: string[]) => (paths.length ? `When available, your current versions of these files go with your note: ${paths.join(", ")}. A file that can't be read here is left out, and the task uses its own copy of it.` : "No current versions go with your note: the task works from its own copy."),
  askSend: "Send to the task",
  askSending: "Sending…",
  askLoading: "The proposal is still being read: try again in a moment.",
  askStale: "The task moved on since you opened this: it's read again, and your note is kept to send again.",
  askSent: (round: number) => `Asked. The task is working on round ${round + 1}; it appears here when it's ready.`,
  unreadable: "Couldn't read this task from the agent.",
  back: "← Back to chats",
} as const;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

// (a document named for a task that isn't in the workspace: said as it is, not as the agent's refusal)
class MissingDoc extends Error {}

/** The Allow dialog's Tasks box (agent-ui.ts grantExtra), on the Agents page only: for an agent on this computer
 * that offers delegate.1. It always starts unticked: the agent's name is its own claim, and nothing shows that a new
 * pairing is an agent the person chose before. The header's switch turns it on or off at any time. Null: nothing to
 * ask. */
export function grantField(p: AgentPairing): { nodes: Node[]; grant(): { delegate?: true } } | null {
  const hello = p.hello;
  if (!hello?.features?.includes("delegate.1")) return null;
  const box = el("input", { type: "checkbox" });
  const label = el("label", {}, box, "Tasks");
  const note = el("div", { className: "note", textContent: `${hello.agent.name.trim().slice(0, 40) || "The agent"} may work in the background on its own copy of the documents you choose, and propose the changes back to you. This page may then read every task of this agent installation.` });
  return { nodes: [label, note], grant: () => (box.checked ? { delegate: true } : {}) };
}

/** The task's title is its first line. Count code points as tasks.list does,
 * and back up to a grapheme boundary before adding the ellipsis. */
export function titleOf(task: string): string {
  const line = task.trim().split(/[\r\n]/, 1)[0].trim().replace(/[\u0000\ud800-\udfff]/gu, "\ufffd");
  const points = [...line];
  if (points.length <= 80) return line;
  const prefix = points.slice(0, 79).join("");
  if (!Intl.Segmenter) return prefix + "…";
  const last = new Intl.Segmenter().segment(line).containing(prefix.length);
  return line.slice(0, last.index) + "…";
}

// (Task…'s line icon, two sheets for the copy it works on, in place of the word where the composer's row is short of room)
function taskIcon(): Element {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 16 16", width: "16", height: "16", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  path.setAttribute("d", "M4 2h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM5.5 14H12a2 2 0 0 0 2-2V5.5");
  svg.append(path);
  return svg;
}

export type DelegateHost = {
  tasks: DelegateTasks;
  agent: () => string;
  mayRun: () => boolean;
  openPath: () => string | null;
  draft: () => string;
  clearDraft: () => void;
  readDoc: (path: string) => Promise<DelegateDoc>;
  /** calls back whenever the message box's text changes: Task… is off while it is empty */
  onDraft?: (changed: () => void) => void;
  turnNode: (thread: Thread, turn: Turn) => HTMLElement;
  /** the task view shown (true) or gone (false): the page hides or shows its chat */
  shown: (on: boolean, stays?: boolean) => void;
  site: URL;
  /** the LaTeX page module, where this page has the LaTeX editor: a proposal's .tex shown rendered (none: its diff only) */
  latex?: (() => Promise<any>) | null;
  /** the page's Markdown renderer (the chat's: safe HTML, remote pictures click-to-load): a proposal's .md shown
   *  rendered (none: its diff only) */
  markdown?: ((src: string) => string) | null;
  toast: (text: string, ms?: number) => void;
  /** Merge's workspace and agent (delegate-merge.ts workspaceIO); without it, Merge stays off */
  merge?: MergeIO;
  /** where conflict picks are kept for the session (sessionStorage) */
  session?: Storage;
};

export function mountDelegate(h: DelegateHost) {
  const T = DELEGATE_UI_TEXT, D = h.tasks;
  let open: string | null = null, readErr = false;

  // ---- Merge's decisions kept on this device (delegate-merge.ts): one at a time per task; a kept one finished when its
  //      task is listed (after a crash or a reload), and what is left of an incomplete one said on its chip
  const busyMerge = new Map<string, Promise<unknown>>();
  const one = <R>(task: string, f: () => Promise<R>): Promise<R> => {
    const run = (busyMerge.get(task) ?? Promise.resolve()).catch(() => {}).then(f);
    busyMerge.set(task, run);
    return run.finally(() => { if (busyMerge.get(task) === run) busyMerge.delete(task); });
  };
  const incomplete = new Set<string>(), looked = new Set<string>();
  // (what is under way on each task, whoever started it: a Merge (or its recovery, or Close what's left), an Ask for
  //  changes or a Close, one at a time. Kept here, not in a dialog, so a dialog closed and opened again while one runs
  //  still waits for it; each action takes it when it starts and gives it back when it ends, and every dialog's
  //  actions are drawn from it)
  const underway = new Map<string, "merge" | "ask" | "close">();
  const begin = (task: string, op: "merge" | "ask" | "close") => { if (underway.has(task)) return false; underway.set(task, op); render(); return true; };
  const end = (task: string, op: "merge" | "ask" | "close") => { if (underway.get(task) !== op) return; underway.delete(task); render(); };
  /** tasks.merged from the record, then the record forgotten: true, or what to say. A refusal that won't change on a
   * retry (stale, final, conflict) forgets it too; any other failure keeps it, to try again. */
  async function recordMerge(task: string, rec: MergeRecord): Promise<true | string> {
    try {
      await D.merged(task, await mergedParams(rec));
    } catch (err) {
      const code = (err as AgentError)?.code;
      if (code !== "stale" && code !== "final" && code !== "conflict") return T.notRecordedYet;
      await h.merge!.save(task, null);
      incomplete.delete(task);
      return T.notRecorded((err as Error).message);
    }
    await h.merge!.save(task, null);
    if (h.session) clearPicks(h.session, task);
    incomplete.delete(task);
    render();
    return true;
  }
  function recover(task: string) {
    const io = h.merge;
    if (!io || looked.has(task)) return;
    looked.add(task);
    void one(task, async () => {
      // (another action under way on this task: looked at again on a later listing)
      if (!begin(task, "merge")) { looked.delete(task); return; }
      try {
        const rec = recordOf(await io.load(task), task);
        if (!rec) return;
        const after = await run(io, rec);
        if (isDone(after)) { if ((await recordMerge(task, after)) !== true) incomplete.add(task); }
        else incomplete.add(task);
        render();
      } finally {
        end(task, "merge");
      }
    }).catch(() => { looked.delete(task); });
  }

  // (the switch, in the header; Delegate…, beside Send; the Tasks list, under the chats; the task's view, in place of
  //  the chat)
  const sw = el("button", { id: "delegate-switch", className: "link", hidden: true, type: "button" });
  document.querySelector("#connect")?.before(sw);
  const btn = el("button", { id: "delegate", hidden: true, type: "button", title: DELEGATE_UI_TEXT.buttonTitle, ariaLabel: DELEGATE_UI_TEXT.button }, el("span", { textContent: DELEGATE_UI_TEXT.button }));
  btn.append(taskIcon());
  // Updating the draft must leave the task list in place, even during blur from a click on a task.
  function updateButton() {
    const empty = !h.draft().trim();
    D.state() === "turning-off" || empty ? btn.setAttribute("aria-disabled", "true") : btn.removeAttribute("aria-disabled");
    btn.title = empty ? T.buttonEmpty : T.buttonTitle;
  }
  h.onDraft?.(updateButton);
  document.querySelector("#send")?.before(btn);
  const list = el("div", { className: "list" });
  // (its heading folds it, kept in this browser as the sidebar's sections are; the finished tasks, merged or closed, are
  //  behind a line of their own, shut until it's pressed, so that old ones don't take the chats' room)
  const heading = el("button", { type: "button", className: "tasks-h" });
  const doneLine = el("summary"), doneList = el("div", { className: "list" }), done = el("details", { hidden: true }, doneLine, doneList);
  const side = el("div", { id: "tasks", hidden: true }, heading, list, done);
  const FOLD = "sb-side-tasks";
  try { side.classList.toggle("folded", localStorage.getItem(FOLD) === "0"); } catch { /* (no storage) */ }
  heading.onclick = () => { const shut = side.classList.toggle("folded"); try { localStorage.setItem(FOLD, shut ? "0" : "1"); } catch { /* (no storage) */ } render(); };
  const fill = (rows: { row: HTMLElement; over: boolean }[], note: Node[] = []) => {
    const over = rows.filter((r) => r.over), shut = side.classList.contains("folded");
    heading.textContent = shut ? `${T.tasks} (${rows.length})` : T.tasks;
    heading.setAttribute("aria-expanded", String(!shut));
    list.replaceChildren(...note, ...rows.filter((r) => !r.over).map((r) => r.row));
    doneList.replaceChildren(...over.map((r) => r.row));
    doneLine.textContent = T.done(over.length);
    done.hidden = !over.length;
  };
  const isOver = (status: string) => status === "merged" || status === "closed";
  document.querySelector("#threads")?.after(side);
  const view = el("section", { id: "task-view", hidden: true, ariaLabel: "Task" });
  document.querySelector("main .composer-wrap")?.before(view);

  // (Ask for changes' unsent note, kept per task in this browser)
  const noteKey = (task: string) => `sb-delegate-ask-v1:${task}`;

  // (what the person asked of each task: the request, then each later note, `at` the task's seq then, which places it
  //  among the turns whether or not they had been read yet. The agent
  //  doesn't give them back, so they're kept here for this tab's session, as the conflict picks are)
  type Asked = { text: string; at: number }[];
  const askedKey = (task: string) => `sb-delegate-asked-v1:${task}`, asks = new Map<string, Asked>();
  function askedOf(task: string): Asked {
    let a = asks.get(task);
    if (!a) {
      let v: unknown = null;
      try { v = JSON.parse(h.session?.getItem(askedKey(task)) ?? "null"); } catch { /* (no storage, or not ours) */ }
      a = Array.isArray(v) ? v.filter((x) => typeof x?.text === "string" && typeof x.at === "number") : [];
      asks.set(task, a);
    }
    return a;
  }
  function noteAsked(task: string, text: string, at: number) {
    askedOf(task).push({ text, at });
    try { h.session?.setItem(askedKey(task), JSON.stringify(askedOf(task))); } catch { /* (no room: until the page is left) */ }
    render();
  }

  function confirmDialog(title: string, body: string, ok: string, extra?: HTMLElement): Promise<boolean> {
    const dlg = el("dialog", { className: "delegate-dlg" });
    const form = el("form", { method: "dialog" },
      el("h3", { textContent: title }), el("p", { textContent: body }), ...(extra ? [extra] : []),
      el("menu", {}, el("button", { value: "cancel", textContent: "Cancel" }), " ", el("button", { value: "ok", className: "primary", textContent: ok })));
    dlg.append(form);
    document.body.append(dlg);
    dlg.showModal();
    return new Promise((resolve) => dlg.addEventListener("close", () => { resolve(dlg.returnValue === "ok"); dlg.remove(); }, { once: true }));
  }

  async function switchOn(): Promise<boolean> {
    if (D.state() !== "off") return D.state() === "on";
    if (!(await confirmDialog(T.onTitle, T.onBody(h.agent()), "Turn on"))) return false;
    return D.turnOn();
  }
  async function switchOff() {
    if (D.state() !== "on") return;
    const running = D.tasks.filter((t) => t.entry.status === "working");
    const box = el("input", { type: "checkbox", id: "delegate-also-close" });
    const extra = running.length
      ? el("div", { className: "also" }, el("label", {}, box, " ", T.alsoClose(running.length)), el("ul", {}, ...running.map((t) => el("li", { textContent: t.entry.title }))))
      : undefined;
    if (!(await confirmDialog(T.offTitle, T.offBody, "Turn off", extra))) return;
    // (from here the page's task actions are off: Delegate…, Start; the chosen tasks are closed first, then the switch)
    const failed = await D.turnOff(box.checked ? running.map((t) => t.entry.task) : []);
    if (failed.length) h.toast(T.closeFailed(failed.length), 6000);
    close();
  }
  // (not offered to the agent connected: the switch says so, and why when pressed)
  const explain = (why: NonNullable<DelegateMissing>) => {
    const dlg = el("dialog", { className: "delegate-dlg" });
    dlg.append(el("form", { method: "dialog" }, el("h3", { textContent: DELEGATE_MISSING_TEXT.title }),
      el("p", { textContent: why === "agent" ? DELEGATE_MISSING_TEXT.agent(h.agent()) : DELEGATE_MISSING_TEXT[why] }),
      el("menu", {}, el("button", { value: "ok", className: "primary", textContent: "OK" }))));
    document.body.append(dlg);
    dlg.addEventListener("close", () => dlg.remove(), { once: true });
    dlg.showModal();
  };
  sw.onclick = () => {
    const why = D.missing();
    if (why) return explain(why);
    void (D.state() === "on" ? switchOff() : D.state() === "off" ? switchOn().then(() => render()) : undefined);
  };

  // ---- the sheet
  btn.onclick = async () => {
    if (D.state() === "turning-off") return;
    if (!h.draft().trim()) { h.toast(T.buttonEmpty); return; }
    if (!(await switchOn())) return;
    sheet();
  };
  function sheet() {
    // (the task is the message box's text, as typed: no second editor; its title its first line)
    const task = h.draft();
    const docs = el("ul", { className: "docs" });
    const addDoc = (p: string) => {
      p = p.trim().replace(/^\/+/, "");
      if (!p || [...docs.querySelectorAll("li")].some((li) => li.dataset.path === p)) return;
      const x = el("button", { type: "button", className: "icon", title: "Remove", textContent: "×" });
      const li = el("li", {}, el("code", { textContent: p }), " ", x);
      li.dataset.path = p;
      x.onclick = () => li.remove();
      docs.append(li);
    };
    const here = h.openPath();
    if (here) addDoc(here);
    const more = el("input", { id: "delegate-add", placeholder: "e.g. work/notes.ipynb", ariaLabel: T.addDoc });
    more.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); addDoc(more.value); more.value = ""; } };
    // (#1612, ruled Nov 22 2026: off, and said, unless the agent runs a task's code (its delegate.run); there it starts as
    //  the thread's own May run code, the grant's)
    const runs = D.runsOffered(), mayRun = runs && h.mayRun();
    const run = el("input", { type: "checkbox", id: "delegate-run", disabled: !mayRun, checked: mayRun });
    const [stop, newest, dot] = T.runsOldHow;
    const runNote = D.runsOld() ? el("small", {}, `${DELEGATE_TEXT.runsOld} ${stop}`, el("a", { href: "/agents/connect/#chat", target: "_blank", rel: "noopener", textContent: newest }), dot)
      : el("small", { textContent: !runs ? T.runsUnavailable : h.mayRun() ? T.runNote : T.runNotGranted });
    const msg = el("p", { className: "msg", role: "alert" });
    const start = el("button", { type: "submit", className: "primary", textContent: T.runBg });
    // (May run code is folded under Options and can start ticked: said outside them too while it is, just above the
    //  button. A status, so a change is announced, and the button's description, as the dialog opens on it)
    const runsHere = mayRun ? el("p", { className: "runs-here", id: "delegate-runs-here", role: "status" }) : null;
    if (runsHere) {
      const say = () => { runsHere.textContent = run.checked ? T.runsHere : ""; };
      run.onchange = say;
      say();
      start.setAttribute("aria-describedby", runsHere.id);
    }
    const dlg = el("dialog", { className: "delegate-dlg sheet", ariaLabel: T.sheetTitle });
    const first = titleOf(task);
    const form = el("form", {},
      el("h3", { textContent: T.sheetTitle }),
      el("p", { className: "about", textContent: T.sheetBody(h.agent()) }),
      el("div", { className: "field task-line" }, el("span", {}, T.sheetTask), el("q", { id: "delegate-task", textContent: task })),
      el("div", { className: "field" }, el("span", {}, T.sheetDocs), docs, el("label", { className: "add" }, T.addDoc, " ", more)),
      el("details", { className: "options" }, el("summary", { textContent: T.options }),
        el("div", { className: "field" }, el("label", {}, el("input", { type: "radio", checked: true, name: "where" }), " ", T.where), el("small", { textContent: T.whereNote })),
        el("div", { className: "field" }, el("label", {}, run, " ", T.run), runNote)),
      ...(runsHere ? [runsHere] : []),
      msg,
      el("menu", {}, el("button", { type: "button", value: "cancel", textContent: "Cancel", onclick: () => dlg.close() }), " ", start));
    dlg.append(form);
    document.body.append(dlg);
    // (Cancel, or Escape: nothing is sent any more; what the agent has already is closed once its answer says which
    //  task it is. `sent`: asked of the agent, and not answered yet)
    const cancel = new AbortController();
    let sent = false;
    dlg.addEventListener("close", () => { cancel.abort(); dlg.remove(); if (sent) h.toast(T.cancelling(first), 4000); }, { once: true });
    dlg.showModal();
    start.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (start.getAttribute("aria-disabled") === "true") return;
      if (more.value.trim()) { addDoc(more.value); more.value = ""; }
      const paths = [...docs.querySelectorAll("li")].map((li) => li.dataset.path!);
      if (D.state() !== "on") { msg.textContent = D.state() === "turning-off" ? "Tasks are turning off." : "Tasks are off."; return; }
      if (!task.trim()) { msg.textContent = T.noTask; return; }
      if (!paths.length) { msg.textContent = T.noDocs; return; }
      start.textContent = T.starting;
      start.setAttribute("aria-disabled", "true");
      try {
        const read = await Promise.all(paths.map((p) => h.readDoc(p).catch((err) => { throw (err as { code?: string })?.code === "missing" ? new MissingDoc(T.missingDoc(p)) : err; })));
        if (!dlg.open) return;
        sent = true;
        const id = await D.start({ title: first, prompt: task, docs: read, run: run.checked, cancel: cancel.signal });
        noteAsked(id, task, 0);
        // (cancelled meanwhile: the person may be anywhere by now, so the place shown and the draft stay as they are)
        if (!dlg.open) {
          await D.cancel(id).then(() => h.toast(T.cancelled(first), 6000), (err) => h.toast(T.cancelFailed(first, (err as Error)?.message ?? String(err)), 8000));
          return;
        }
        if (h.draft() === task) h.clearDraft();
        dlg.close();
        show(id);
      } catch (err) {
        // (no answer, in time or before the connection ended: whether it started isn't known, so neither is said)
        const unsure = sent && err instanceof AgentError && (err.code === "timeout" || err.code === "closed");
        if (!dlg.open) { if (unsure) h.toast(T.cancelUnsure(first), 8000); return; }
        msg.textContent = unsure ? T.startUnsure : err instanceof MissingDoc ? err.message : err instanceof AgentError || err instanceof Error ? `Couldn't start the task: ${err.message}` : "Couldn't start the task.";
      } finally {
        sent = false;
        start.textContent = T.runBg;
        start.removeAttribute("aria-disabled");
      }
    };
  }

  // ---- a task's view
  function show(id: string) {
    open = id;
    readErr = false;
    h.shown(true);
    render();
    void D.open(id).then(() => render(), () => { readErr = true; render(); });
  }
  /** `stays`: the person goes back to the chat, and stays there. */
  function close(stays = false) {
    if (open === null) return;
    open = null;
    view.hidden = true;
    h.shown(false, stays);
    render();
  }
  // (the proposal open in its dialog, one at a time: its task, the commit shown, and how a newer round replaces it)
  let shown: { id: string; commit: string; sync(): void } | null = null;
  async function openProposal(id: string, commit: string) {
    const dlg = el("dialog", { className: "delegate-dlg proposal" });
    const panel = el("div");
    dlg.append(el("button", { type: "button", className: "x", ariaLabel: "Close", textContent: "×", onclick: () => dlg.close() }), panel);
    document.body.append(dlg);
    dlg.showModal();
    let pv: { close(): void; refresh(): void } | null = null, src: ReturnType<typeof D.source> | null = null;
    // (its actions, at the proposal's foot: Merge, Ask for changes and Close)
    const act = (key: string, label: string) => { const b = el("button", { type: "button", textContent: label }); b.dataset.act = key; return b; };
    const merge = act("merge", T.merge), ask = act("ask", T.ask), closeBtn = act("close", T.closeTask);
    const status = el("p", { className: "st", role: "status" });
    // (Ask for changes' own block goes in askSlot, under the actions, for the commit shown (me.commit) and its files
    //  (src.seen().files))
    const askSlot = el("div", { className: "ask-slot" });
    // (Merge's conflicts, to pick, and what is left of an incomplete merge)
    const mergeSlot = el("div", { className: "merge-slot" });
    const bar = el("div", { className: "proposal-actions" }, el("div", { className: "row" }, merge, ask, closeBtn), status, mergeSlot, askSlot);
    // (the files as last merged for picking, and the picks)
    let plans: FileMerge[] | null = null, picks: Record<string, Picks> = {};
    const me = { id, commit, sync: () => {} };
    shown = me;
    dlg.addEventListener("close", () => { pv?.close(); dlg.remove(); if (shown === me) shown = null; }, { once: true });
    const mod = (await import(new URL("sagebrush-review.js", h.site).href)) as typeof import("../workspace/review/review-page");
    if (!dlg.isConnected) return;
    const mount = (c: string) => {
      pv?.close();
      plans = null;
      picks = {};
      mergeSlot.replaceChildren();
      me.commit = c;
      // (a new round: any Ask for changes block was the old round's)
      askSlot.replaceChildren();
      src = D.source(id, c);
      pv = mod.openProposal(src, panel, { notebook: () => import(new URL("sagebrush-notebook.js", h.site).href), latex: h.latex ?? null, markdown: h.markdown ?? null, actions: bar });
    };
    // (the task as it is now: a newer round replaces the one shown, in place; Close only while it is a proposal)
    me.sync = () => {
      const t = D.task(id);
      const next = t?.proposal?.commit;
      if (next && next !== me.commit && t?.entry.status === "proposal") { mount(next); status.textContent = T.newRound(t.entry.round); }
      // (anything under way on this task, started from this dialog or another, keeps every action off)
      const can = !underway.has(id) && D.state() === "on" && t?.entry.status === "proposal" && t.proposal?.commit === me.commit;
      for (const b of [closeBtn, ask]) can ? b.removeAttribute("aria-disabled") : b.setAttribute("aria-disabled", "true");
      // (Merge: as Close, and only once every conflict shown is picked)
      const canMerge = can && !!h.merge && !(plans && unpicked(plans, picks).length);
      canMerge ? merge.removeAttribute("aria-disabled") : merge.setAttribute("aria-disabled", "true");
    };
    // (the conflicts of the files as merged, each with its two sides and a pick; the picks kept for the session)
    const drawConflicts = (pin: Pinned) => {
      const agent = h.agent();
      mergeSlot.replaceChildren(...(plans ?? []).filter((f) => f.conflicts.length).map((f) => el("div", { className: "conflicts" },
        el("h4", {}, el("code", { textContent: f.path })),
        ...f.conflicts.map((c) => {
          const side = (p: "mine" | "theirs", label: string, text: string) => {
            const b = el("button", { type: "button", textContent: label });
            b.dataset.pick = p;
            b.setAttribute("aria-pressed", String(picks[f.path]?.[c.id] === p));
            b.onclick = () => {
              (picks[f.path] ??= {})[c.id] = p;
              if (h.session) savePicks(h.session, pin, plans ?? [], picks);
              drawConflicts(pin);
              const left = plans ? unpicked(plans, picks).length : 0;
              status.textContent = left ? T.pickAll(left) : "";
              me.sync();
            };
            return el("div", { className: "side" }, el("pre", { textContent: text }), b);
          };
          const row = el("div", { className: "conflict" }, el("p", { textContent: c.label }),
            el("div", { className: "sides" }, side("mine", c.mineLabel ?? T.keepMine, `${T.yours}:\n${c.mine}`), side("theirs", c.theirsLabel ?? T.take(agent), `${agent}:\n${c.theirs}`)));
          row.dataset.conflict = c.id;
          return row;
        }))));
    };
    const fail = (err: unknown) => {
      // (the proposal changed while it was read: read again, nothing written)
      if ((err as AgentError)?.code === "stale") { status.textContent = T.stale; pv?.refresh(); }
      else status.textContent = `${T.mergeFailed} ${(err as Error)?.message ?? ""}`.trim();
    };
    // (the decision written: recorded by the agent, then forgotten here; or what is left of it shown)
    const finish = async (rec: MergeRecord) => {
      if (!isDone(rec)) {
        const left = unresolved(rec).map((f) => f.path);
        status.textContent = T.incomplete;
        const rest = el("button", { type: "button", textContent: T.closeRest });
        rest.dataset.act = "close-rest";
        rest.onclick = async () => {
          if (!begin(id, "merge")) return;
          try { const r = closeRest(rec); await h.merge!.save(id, r); await finish(r); } finally { end(id, "merge"); }
        };
        mergeSlot.replaceChildren(el("p", { className: "incomplete", textContent: T.incompleteBody(left) }), rest);
        incomplete.add(id);
        render();
        return;
      }
      const ok = await recordMerge(id, rec);
      // (what was written said as it is: all of it, or the files merged and those closed unchanged)
      const left = rec.files.filter((f) => f.closed).map((f) => f.path);
      if (ok === true) { dlg.close(); h.toast(left.length ? T.mergedPart(rec.files.filter((f) => f.state === "written").map((f) => f.path), left) : T.merged, left.length ? 6000 : undefined); }
      else status.textContent = ok;
    };
    merge.onclick = async () => {
      if (merge.getAttribute("aria-disabled") === "true" || !h.merge || !src) return;
      const seen = src.seen();
      if (!seen) return;
      const io = h.merge, pin: Pinned = { task: id, base: seen.base, proposal: seen.commit, seq: seen.seq, files: seen.files };
      // (taken for the task, checked here when used: another action under way, from any dialog, and nothing starts)
      if (!begin(id, "merge")) return;
      status.textContent = T.merging;
      try {
        await one(id, async () => {
          let rec = recordOf(await io.load(id), id);
          // (a record of another proposal: the task moved on, and the agent won't record it)
          if (rec && rec.proposal !== pin.proposal) { await io.save(id, null); rec = null; }
          if (rec && isDone(rec)) return finish(rec);
          // (the person's files read now; then the files of an incomplete merge merged again, or all)
          const fresh = await prepare(io, src!, pin, rec ? unresolved(rec).map((f) => f.path) : undefined);
          const kept = h.session ? loadPicks(h.session, pin, fresh) : { picks, dropped: [] };
          plans = fresh;
          picks = kept.picks;
          const left = unpicked(fresh, picks).length;
          if (left) {
            drawConflicts(pin);
            status.textContent = (kept.dropped.length ? T.picksDropped(kept.dropped) + " " : "") + T.pickAll(left);
            return;
          }
          mergeSlot.replaceChildren();
          rec = rec ? revise(rec, fresh, picks) : newRecord(pin, fresh, picks);
          // (the decision kept before anything is written)
          await io.save(id, rec);
          rec = await run(io, rec);
          plans = null;
          await finish(rec);
        });
      } catch (err) {
        fail(err);
      } finally {
        end(id, "merge");
      }
    };
    // (Ask for changes: its block opens under the actions, for the commit shown; pressed again, it closes, the note kept)
    ask.onclick = () => {
      if (ask.getAttribute("aria-disabled") === "true") return;
      // (only once the proposal has been read: its files say what goes with the note)
      if (!src?.seen()) { status.textContent = T.askLoading; return; }
      const b = askSlot.querySelector<HTMLElement>(".ask-block");
      if (b) { b.hidden = !b.hidden; if (!b.hidden) b.querySelector("textarea")?.focus(); return; }
      const block = askBlock(id, me.commit, () => src?.seen() ?? null, {
        // (Send takes the task's action, right after may() asked, in the same step: nothing else starts meanwhile)
        busy: (on) => { if (on) begin(id, "ask"); else end(id, "ask"); },
        // (Send only while Ask for changes is: nothing else under way on the task, from any dialog, nor the task moved on)
        may: () => !underway.has(id) && ask.getAttribute("aria-disabled") !== "true",
        // (the task moved on since the proposal was read: read again (a new seq), the note kept, to send again)
        stale: () => { status.textContent = T.askStale; pv?.refresh(); },
      });
      askSlot.replaceChildren(block);
      block.hidden = false;
      block.querySelector("textarea")?.focus();
    };
    closeBtn.onclick = async () => {
      if (closeBtn.getAttribute("aria-disabled") === "true") return;
      const seen = src?.seen();
      if (!seen) return;
      if (!(await confirmDialog(T.closeTitle, T.closeBody, T.closeOk))) return;
      // (checked again once confirmed: something may have started while the question was open)
      if (!begin(id, "close")) return;
      try {
        await D.close(id, me.commit, seen.seq);
        dlg.close();
        h.toast(T.closed);
      } catch (err) {
        // (the task moved on since this was read: read again, nothing closed)
        if ((err as AgentError)?.code === "stale") { status.textContent = T.stale; pv?.refresh(); }
        else status.textContent = `${T.closeTaskFailed} ${(err as Error)?.message ?? ""}`.trim();
      } finally {
        end(id, "close");
      }
    };
    mount(commit);
    me.sync();
  }

  // (Ask for changes, S3 P2: under the proposal's actions, the note and what goes with it; the unsent note kept per task
  //  in this browser (UI r3.2 §2), cleared once sent. `files` is the proposal's diff, read by the view)
  function askBlock(task: string, commit: string, seen: () => { seq: number; files: readonly { path: string; change: string }[] } | null, on: { busy(b: boolean): void; may(): boolean; stale(): void }): HTMLElement {
    const files = () => seen()?.files ?? [];
    const box = el("textarea", { id: "delegate-note", rows: 4, placeholder: T.askPlaceholder, ariaLabel: T.askLabel });
    try { box.value = localStorage.getItem(noteKey(task)) ?? ""; } catch { /* (no storage: nothing kept) */ }
    box.oninput = () => { try { box.value.trim() ? localStorage.setItem(noteKey(task), box.value) : localStorage.removeItem(noteKey(task)); } catch { /* (no storage) */ } };
    const own = () => files().filter((f) => f.change !== "added").map((f) => f.path);
    const which = el("p", { className: "st ask-files", textContent: T.askFiles(own()) });
    const msg = el("p", { className: "msg", role: "alert" });
    const send = el("button", { type: "button", className: "primary", textContent: T.askSend });
    const block = el("div", { className: "ask-block", hidden: true }, el("label", { htmlFor: "delegate-note", textContent: T.askLabel }), box, which, msg, send);
    send.onclick = async () => {
      if (send.getAttribute("aria-disabled") === "true") return;
      msg.textContent = "";
      if (new TextEncoder().encode(box.value.trim()).length > DELEGATE_LIMITS.noteBytes || !box.value.trim()) {
        msg.textContent = box.value.trim() ? DELEGATE_TEXT.noteLong : DELEGATE_TEXT.noteEmpty;
        return;
      }
      if (!on.may()) { msg.textContent = DELEGATE_TEXT.askMoved; return; }
      send.setAttribute("aria-disabled", "true");
      send.textContent = T.askSending;
      // (the note can't change while it is being sent: what was sent is what was there)
      box.readOnly = true;
      // (what is sent: the kept note goes after it only if it is still this, never a newer draft written meanwhile, in a
      //  dialog opened again)
      const sent = box.value;
      on.busy(true);
      try {
        const at = seen();
        if (!at) throw new AgentError("stale", DELEGATE_TEXT.askMoved);
        const current: DelegateDoc[] = await currentOf(at.files, h.readDoc);
        const asOf = D.seqOf(task);
        const r = await D.ask(task, { proposal: commit, seq: at.seq, note: box.value, current });
        noteAsked(task, sent.trim(), asOf);
        try { if (localStorage.getItem(noteKey(task)) === sent) localStorage.removeItem(noteKey(task)); } catch { /* (no storage) */ }
        block.replaceChildren(el("p", { className: "st asked", textContent: T.askSent(r.round) }));
      } catch (e) {
        if (e instanceof AgentError && e.code === "stale") on.stale();
        msg.textContent = e instanceof AgentError || e instanceof Error ? e.message : String(e);
        send.removeAttribute("aria-disabled");
        send.textContent = T.askSend;
        box.readOnly = false;
      } finally {
        on.busy(false);
      }
    };
    return block;
  }

  // ---- Stop and tell Claude… (a working task) and Resume (an interrupted one), with a note for its next turn
  //      (tasks.stop, then tasks.resume {task, note}): one box for the task shown, kept while it is, so what is typed
  //      survives the view being drawn again; one action at a time
  let steer: { task: string; box: HTMLElement; note: HTMLTextAreaElement; form: HTMLElement; send: HTMLButtonElement; msg: HTMLElement; stopB: HTMLButtonElement; resumeB: HTMLButtonElement; noteB: HTMLButtonElement; mode: "stop" | "resume"; busy: boolean } | null = null;
  function steerBox(id: string) {
    if (steer?.task === id) return steer;
    const note = el("textarea", { id: "delegate-steer-note", rows: 3 }) as HTMLTextAreaElement;
    const send = el("button", { type: "button", className: "primary" }) as HTMLButtonElement;
    const cancel = el("button", { type: "button", textContent: T.cancel }) as HTMLButtonElement;
    const msg = el("p", { className: "msg", role: "alert" });
    const form = el("div", { className: "steer-form", hidden: true }, note, el("div", { className: "row" }, cancel, " ", send));
    const stopB = el("button", { type: "button", id: "delegate-steer", textContent: T.steer }) as HTMLButtonElement;
    const resumeB = el("button", { type: "button", id: "delegate-resume", textContent: T.resume }) as HTMLButtonElement;
    const noteB = el("button", { type: "button", id: "delegate-resume-note", textContent: T.resumeNote }) as HTMLButtonElement;
    const s = { task: id, box: el("div", { className: "steer" }, el("div", { className: "row" }, stopB, " ", resumeB, " ", noteB), form, msg), note, form, send, msg, stopB, resumeB, noteB, mode: "stop" as "stop" | "resume", busy: false };
    const openForm = (mode: "stop" | "resume") => { s.mode = mode; s.msg.textContent = ""; form.hidden = false; render(); note.focus(); };
    stopB.onclick = () => openForm("stop");
    noteB.onclick = () => openForm("resume");
    cancel.onclick = () => { form.hidden = true; s.msg.textContent = ""; render(); };
    const act = async (f: () => Promise<unknown>) => {
      if (s.busy) return;
      s.busy = true;
      s.msg.textContent = "";
      render();
      try { await f(); } catch (err) { s.msg.textContent = (err as Error)?.message ?? String(err); } finally { s.busy = false; render(); }
    };
    resumeB.onclick = () => void act(() => D.resume(id));
    send.onclick = () => void act(async () => {
      const text = note.value;
      if (!text.trim()) throw new Error(DELEGATE_TEXT.noteEmpty);
      // (before it's stopped: it couldn't go on after)
      if (D.heldBack(id)) throw new Error(DELEGATE_TEXT.runsOld);
      if (s.mode === "stop" && D.task(id)?.entry.status === "working") await D.stop(id);
      const asOf = D.seqOf(id);
      await D.resume(id, text);
      noteAsked(id, text.trim(), asOf);
      note.value = "";
      form.hidden = true;
    });
    steer = s;
    return s;
  }
  function steerFor(id: string, status: string): HTMLElement | null {
    if (D.state() !== "on" || (status !== "working" && status !== "interrupted" && !(steer?.task === id && steer.busy))) return null;
    const s = steerBox(id), working = status === "working";
    // (a working task: Stop and tell Claude…; an interrupted one: Resume, and Resume with a note… where the agent takes
    //  notes; the box's send says what it will do; everything waits while one action runs)
    s.stopB.hidden = !working || !D.notesOffered() || !s.form.hidden;
    s.resumeB.hidden = working || !s.form.hidden;
    s.noteB.hidden = working || !D.notesOffered() || !s.form.hidden;
    s.send.textContent = s.busy ? (s.mode === "stop" && working ? T.stopping : T.resuming) : s.mode === "stop" && working ? T.steerSend : T.resume;
    s.note.placeholder = s.mode === "stop" ? T.steerNote : T.resumeNoteHint;
    for (const b of [s.stopB, s.resumeB, s.noteB, s.send]) s.busy ? b.setAttribute("aria-disabled", "true") : b.removeAttribute("aria-disabled");
    s.note.readOnly = s.busy;
    return s.box;
  }

  function render() {
    shown?.sync();
    const s = D.state(), offered = s !== "unoffered", missing = D.missing();
    sw.hidden = !offered && !missing;
    sw.textContent = missing ? DELEGATE_MISSING_TEXT.label : s === "on" ? T.switchOn : s === "turning-off" ? T.switchTurning : T.switchOff;
    missing ? sw.removeAttribute("aria-pressed") : sw.setAttribute("aria-pressed", String(s === "on"));
    sw.classList.toggle("unavailable", !!missing);
    btn.hidden = !offered;
    updateButton();
    // (the agent not connected: its last list, marked, with nothing to open until it is back: #1622)
    const last = s === "unoffered" ? D.lastKnown() : [];
    side.hidden = (!(s === "on" || s === "turning-off") || !D.tasks.length) && !last.length;
    side.classList.toggle("away", !!last.length);
    if (last.length) {
      fill(last.map((e) => ({ over: isOver(e.status), row: el("div", { className: "thread task away" }, el("span", { className: "t", textContent: e.title }), el("span", { className: `chip ${e.status}${e.question ? " question" : ""}`, textContent: chipOf(e) })) })), [el("p", { className: "away-note", textContent: T.away })]);
      if (open !== null) close();
      view.hidden = true;
      return;
    }
    if (s === "on") for (const t of D.tasks) if (t.entry.status === "proposal") recover(t.entry.task);
    const chipText = (t: (typeof D.tasks)[number]) => (t.entry.status === "proposal" && incomplete.has(t.entry.task) ? T.incomplete : chipOf(t.entry, t.code));
    // (a task that's done can't be asked again: its kept note goes)
    for (const t of D.tasks) if (isOver(t.entry.status)) { try { if (localStorage.getItem(noteKey(t.entry.task)) !== null) localStorage.removeItem(noteKey(t.entry.task)); } catch { /* (no storage) */ } }
    // (the one shown stays in sight, finished or not)
    fill(D.tasks.map((t) => {
      const b = el("button", { type: "button", className: "thread task" + (t.entry.task === open ? " on" : "") }, el("span", { className: "t", textContent: t.entry.title }), el("span", { className: `chip ${t.entry.status}${t.entry.question ? " question" : ""}`, textContent: chipText(t) }));
      b.dataset.task = t.entry.task;
      b.onclick = () => show(t.entry.task);
      return { row: b, over: isOver(t.entry.status) && t.entry.task !== open };
    }));
    const t = open ? D.task(open) : undefined;
    if (!t) {
      if (open !== null && s !== "on" && s !== "turning-off") close();
      view.hidden = true;
      return;
    }
    view.hidden = false;
    const back = el("button", { type: "button", className: "link", textContent: T.back, onclick: () => close(true) });
    const head = el("div", { className: "task-head" }, back, el("h2", { textContent: t.entry.title }), el("span", { className: `chip ${t.entry.status}`, textContent: chipText(t) }));
    const parts: Node[] = [head];
    if (t.reason) parts.push(el("p", { className: "reason", textContent: t.reason }));
    const sb = steerFor(t.entry.task, t.entry.status);
    if (sb) parts.push(sb);
    if (readErr) parts.push(el("p", { className: "msg", role: "alert", textContent: T.unreadable }));
    // (what the person asked, as typed, each before the turn that answers it)
    const said = [...askedOf(t.entry.task)];
    const say = (began: number) => { while (said.length && said[0].at < began) parts.push(el("div", { className: "user asked" }, el("div", { className: "bubble", textContent: said.shift()!.text }))); };
    for (const e of t.thread.entries) if (e.kind === "turn") { say(t.starts.get(e.turn_id) ?? 0); parts.push(h.turnNode(t.thread, e)); }
    say(Infinity);
    if (t.skipped) parts.push(el("p", { className: "skipped", textContent: T.skipped(t.skipped) }));
    const p = t.proposal;
    if (p) {
      // (the card opens the proposal, where Merge is: said on it, while it can still be merged)
      const card = el("button", { type: "button", className: "proposal-card" }, el("span", { textContent: T.proposal(p.files.length, p.base, p.commit) }), ...(t.entry.status === "proposal" ? [el("span", { className: "cta", textContent: T.review })] : t.entry.status === "merged" || t.entry.status === "closed" ? [el("span", { className: `done ${t.entry.status}`, textContent: t.entry.status === "merged" ? T.cardMerged : T.cardClosed })] : []));
      card.onclick = () => void openProposal(t.entry.task, p.commit);
      parts.push(card);
    }
    view.replaceChildren(...parts);
  }

  return { render, show, close, showing: () => open };
}
