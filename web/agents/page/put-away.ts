// A folder of a computer put away (host/docs/drive.md, "Put away"), by the person's own press: the dialog that shows what the computer
// found in it, asks, and says how far it is; and the one that brings a folder back. The words are in put-away-says.ts. A yes names
// exactly what was shown (`id`): where the folder changed since, the computer refuses, and it's looked at again.
import { linkOf } from "./host-live";
import type { HostRecord } from "../../workspace/hostlink/hosts";
import { copyHidden } from "../../workspace/hostlink/sign-out";
import { sizeText } from "../../workspace/files-tree";
import { mayRead, needSays, readAsk, tryAgain } from "./away-browser";
import { signedInAgain, signInAgainUrl } from "../../workspace/sign-in-again";
import { beforeSaving } from "./first-save";
import { button, call, el, keysWay, onlyOwner } from "./host-drive";
import { AGAIN, askSays, at, type AwayFolder, count, fits, keptSays, LEFT, type Look, type Measured, type Named, outSays, over, pace, READ, readSays, roomSays, type Run, runSays, type Still, SAME, SAME_ENDS, SAME_NO, SAME_YES, SEEING, sizeSays, stopSays, tookSays, waitSays, WHAT } from "./put-away-says";

/** Whether this computer can do it: an older one has none of the verbs, or refuses each. */
export const canPutAway = (record: HostRecord): Promise<boolean> => call(linkOf(record), "away.folders").then(() => true, () => false);

/** The runs begun here, so that a dialog opened again shows its own: by computer and folder. */
const RUNS = "sagebrush-put-away-runs";
const runs = (): Record<string, string> => { try { const v = JSON.parse(localStorage.getItem(RUNS) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const keep = (key: string, run: string | null) => { const all = runs(); if (run) all[key] = run; else delete all[key]; try { localStorage.setItem(RUNS, JSON.stringify(all)); } catch {} };
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((r) => { const t = setTimeout(r, ms); signal.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); });

const p = (textContent: string, className = "") => el("p", { textContent, className });
/** Names out of a folder, as text alone, and how many more there are. */
const namesNode = (paths: string[], n: number): HTMLElement => el("ul", { className: "sb-away-names" }, ...paths.slice(0, 5).map((t) => el("li", { textContent: t })), ...(n > Math.min(5, paths.length) && paths.length ? [el("li", { className: "muted", textContent: `and ${(n - Math.min(5, paths.length)).toLocaleString("en")} more` })] : []));

/** What was found, for the dialog and for an agent's request. `chosen` says what is left out and agreed to; null while a yes is missing, or can't be given. */
export function factsNode(look: Look, changed: () => void): { node: HTMLElement; chosen: () => { leave: string[]; agreed: string[] } | null } {
  const node = el("div", { className: "sb-away-facts" }, p(sizeSays(look)));
  if (look.stops.length) {
    node.append(p("It can't be closed:"), ...look.stops.flatMap((w: Named) => [p(stopSays(w)), namesNode(w.paths, w.n)]));
    return { node, chosen: () => null };
  }
  const leave = new Map<string, HTMLInputElement>(), agreed = new Map<string, HTMLInputElement>();
  const tick = (into: Map<string, HTMLInputElement>, key: string, text: string) => { const box = el("input", { type: "checkbox", onchange: changed }); into.set(key, box); return el("label", { className: "sb-away-tick" }, box, el("span", { textContent: text })); };
  if (look.again.length) node.append(p(AGAIN), ...look.again.map((a) => tick(leave, a.path, `Leave out ${a.path}: ${count(a.files, "file")}, ${sizeText(a.bytes)}`)), ...(look.againMore ? [p(`${look.againMore.toLocaleString("en")} more like these are saved.`, "muted")] : []), p(LEFT, "muted small"));
  let unknown = false;
  for (const w of look.asks) { const says = askSays(w); if (says === null) { unknown = true; node.append(p("Something in it needs a yes that this page can't ask for yet. Reload the page."), namesNode(w.paths, w.n)); } else node.append(tick(agreed, w.why, says), namesNode(w.paths, w.n)); }
  if (look.out.n) node.append(p(outSays(look.out.n)), namesNode(look.out.paths, look.out.n));
  const said = Math.random().toString(36), ends = p(SAME_ENDS), pick = (text: string) => { const b = el("input", { type: "radio", name: said, onchange: () => { ends.hidden = !yes.checked; changed(); } }); return b; };
  const no = pick(SAME_NO), yes = pick(SAME_YES);
  ends.hidden = true;
  node.append(el("fieldset", { className: "sb-away-same" }, el("legend", { textContent: SAME }), el("label", { className: "sb-away-tick" }, no, el("span", { textContent: SAME_NO })), el("label", { className: "sb-away-tick" }, yes, el("span", { textContent: SAME_YES })), ends));
  const room = roomSays(look);
  if (room) node.append(p(room));
  const on = (m: Map<string, HTMLInputElement>) => [...m].filter(([, b]) => b.checked).map(([k]) => k);
  return { node, chosen: () => (unknown || !no.checked || on(agreed).length < agreed.size ? null : { leave: on(leave), agreed: on(agreed) }) };
}

/** The frame both dialogs have: a title, what's shown, a line for what went wrong, and buttons. */
function frame(record: HostRecord, title: string) {
  const end = new AbortController(), d = el("dialog", { className: "arts-dlg sb-drive-dlg sb-away-dlg" }), body = el("div"), msg = el("p", { className: "sb-hosts-msg", role: "status" }), row = el("div", { className: "row" });
  d.append(el("h3", { textContent: title }), body, msg, row);
  document.body.append(d);
  d.addEventListener("close", () => { end.abort(); d.remove(); });
  d.showModal();
  const say = (t: string) => { msg.textContent = t; };
  const fail = (e: unknown) => say(String((e as Error)?.message ?? e).slice(0, 300));
  const doing = (run: () => Promise<unknown>) => async (b: HTMLButtonElement) => { b.disabled = true; say(""); try { onlyOwner(); await run(); } catch (e) { if (!end.signal.aborted) fail(e); } finally { b.disabled = false; } };
  const L = linkOf(record), close = (label = "Done") => button(label, () => d.close());
  /** A run, followed until this dialog closes: after its end more slowly, since a folder that changes ends what was said of it. */
  async function follow(run: string, key: string, again: { label: string; run: () => void } | null) {
    const lines = el("div", { role: "status" }), speed = el("p", { className: "muted sb-away-pace" }), more = el("div"), fast = pace();
    body.replaceChildren(lines, speed, more); say("");
    let was = "", lost = 0, kept = "";
    while (!end.signal.aborted) {
      let r: Run | null | undefined;
      try { r = (await call<{ run?: Run }>(L, "away.run", { run })).run; lost = 0; say(""); }
      catch (e) { if (end.signal.aborted) return; if ((e as { code?: number }).code !== undefined) { r = null; } else { if (++lost > 1) { lines.replaceChildren(p(`${record.name} doesn't answer. It isn't known how far it is.`)); speed.textContent = ""; more.replaceChildren(); was = ""; } row.replaceChildren(close()); await wait(3000, end.signal); continue; } }
      if (end.signal.aborted) return;
      if (!r) { keep(key, null); lines.replaceChildren(p(`${record.name} knows nothing of it any more. Look at the folder there.`)); speed.textContent = ""; more.replaceChildren(); row.replaceChildren(close(), ...(again ? [" ", button(again.label, again.run)] : [])); return; }
      // (asked each time it's shown: a folder may be changed, or the site not sure, a moment later)
      const still: Still = r.state === "saved" ? await call<{ still?: Still }>(L, "away.still", { run }).then((x) => x.still ?? "unsure", () => "unsure" as const) : "unsure";
      if (end.signal.aborted) return;
      speed.textContent = fast(r, Date.now());
      const need = r.state === "waits" && r.waits === "browser" ? needSays(record.id, run) : null, now = JSON.stringify([r, still, need, kept]);
      if (now !== was) {
        was = now;
        const keys = r.state === "waits" && (need?.press === "keys" || waitSays(r.waits).keys), says = need ? [need.text] : runSays(r, still);
        if (lines.innerText !== says.join("\n\n")) lines.replaceChildren(...says.map((t) => p(t)));
        more.replaceChildren(...(kept && r.state === "saved" ? [p(kept)] : []), ...(r.words ? [el("blockquote", { className: "sb-away-said", textContent: r.words })] : []), ...(r.who?.length ? [p("Working in it:"), namesNode(r.who, r.who.length)] : []), ...(r.names?.length ? [namesNode(r.names, r.namesTotal ?? r.names.length)] : []), ...(r.where ? [p(`It's in ${r.where}`)] : []));
        row.replaceChildren(close(over(r) ? "Done" : "Hide"), ...(keys ? [" ", button("Browsers and recovery…", () => { const go = keysWay.open(); if (go) go(); else say("Open My files on this page first: that's where you get your recovery code."); })] : []),
          ...(need?.press === "sign_in" ? [" ", button("Sign in again", doing(async () => { window.open(signInAgainUrl(), "_blank"); say("Sign in in the new tab. It goes on here by itself."); await signedInAgain(end.signal); say(""); tryAgain(record.id); }))] : []),
          ...(need?.press === "read" ? [" ", button("Which folder?", doing(async () => {
            const a = await readAsk(record.id, run);
            if (!a) throw new Error("This browser can't open that copy. Open this page in one of your account's browsers.");
            row.replaceChildren(close("Hide"), " ", button("Let it read this folder", () => a.yes(), true)); more.replaceChildren(p(`It's the copy of ${a.name}. ${record.name}, and every agent that may read the folder it's brought to, can read it then.`));
          }))] : []),
          ...(r.state === "saved" && r.show && still !== "gone" ? [" ", button("Show it in its files", doing(() => call(L, "away.show", { run })))] : []),
          ...(r.state === "saved" && r.keeps && still !== "gone" ? [" ", button("It's still here, keep saving it", doing(async () => { kept = keptSays(await call<{ saved?: boolean }>(L, "away.keep", { run }), r!.compared); }))] : []),
          ...(!over(r) && r.gently !== undefined ? [" ", button(r.gently ? "Go at full speed" : "Go gently", doing(() => call(L, "away.set", { run, gently: !r!.gently })))] : []),
          ...(over(r) ? (again && ["stays", "stopped"].includes(r.state) ? [" ", button(again.label, () => { keep(key, null); again.run(); })] : []) : [" ", button("Stop", doing(() => call(L, "away.stop", { run })))]));
      }
      await wait(over(r) ? 5000 : 1000, end.signal);
    }
  }
  return { d, body, row, say, fail, doing, L, close, follow, signal: end.signal };
}

/** Put the folder `path` of this computer away. */
export function openPutAway(record: HostRecord, path: string): void {
  if (copyHidden()) return;
  const f = frame(record, "Close a folder"), key = `${record.id}\n${path}`;
  let looking: string | null = null;
  const unlook = () => { if (looking) { const id = looking; looking = null; void call(f.L, "away.unlook", { look: id }).catch(() => {}); } };
  f.signal.addEventListener("abort", unlook);
  const look = async (first = "") => {
    unlook();
    const seen = el("p", { role: "status", textContent: "Looking at what's in it…" });
    f.body.replaceChildren(p(path), seen); f.row.replaceChildren(button("Cancel", () => f.d.close())); f.say(first);
    try {
      onlyOwner();
      const { look: id } = await call<{ look: string }>(f.L, "away.look", { path });
      if (f.signal.aborted) { looking = id; return unlook(); }
      looking = id;
      let found: Look | null = null;
      while (!found) {
        const r = await call<{ folder?: Look; failed?: string; seen?: { files: number; bytes: number } }>(f.L, "away.looked", { look: id });
        if (f.signal.aborted || looking !== id) return;
        if (r.failed !== undefined) throw new Error(r.failed);
        if (r.folder) found = r.folder;
        else { if (r.seen) seen.textContent = `Looking at what's in it… ${sizeSays({ ...r.seen } as Look)}`; await wait(700, f.signal); if (f.signal.aborted) return; }
      }
      looking = null;
      show(found);
    } catch (e) { if (f.signal.aborted) return; seen.textContent = ""; f.fail(e); f.row.replaceChildren(f.close(), " ", button("Look again", () => void look())); }
  };
  const show = (l: Look) => {
    const back = el("input", { type: "checkbox" });
    const facts = factsNode(l, () => draw());
    const put = button("Close the folder", f.doing(async () => {
      const c = facts.chosen();
      if (!c) return;
      let run: string;
      // (nothing is sent twice: without an answer it may have begun)
      try { ({ run } = await call<{ run: string }>(f.L, "away.put", { path, id: l.id, ...c, ...(back.checked ? { read: true } : {}) })); }
      catch (e) { if ((e as { unsure?: boolean }).unsure) { f.row.replaceChildren(f.close()); throw new Error(`${record.name} didn't answer. It may have begun: look at the folder there before you try again.`); } return void look(String((e as Error).message ?? e).slice(0, 300)); }
      keep(key, run);
      if (!f.signal.aborted) void f.follow(run, key, { label: "Look again", run: () => void look() });
    }), true);
    const draw = () => { put.disabled = !facts.chosen() || !fits(l); };
    f.body.replaceChildren(p(l.folder), facts.node, ...(l.stops.length ? [] : [p(tookSays("put", l.measured?.put, record.name, l.bytes)), p(tookSays("back", l.measured?.back, record.name, l.bytes)), p(WHAT), el("label", { className: "sb-away-tick" }, back, el("span", {}, READ, el("br"), el("small", { className: "muted", textContent: readSays(l.measured?.read, record.name, l.bytes) }))), p(beforeSaving(false, record.name), "muted")]));
    f.row.replaceChildren(button("Cancel", () => f.d.close()), " ", ...(l.stops.length ? [button("Look again", () => void look())] : [put]));
    draw();
  };
  const had = runs()[key];
  if (had) void f.follow(had, key, { label: "Look again", run: () => void look() }); else void look();
}

/** One that is under way already, such as one that an agent asked for: how far it is, and what may be done with it. */
export function openRun(record: HostRecord, run: string, kind: Run["kind"] = "away"): void {
  if (copyHidden()) return;
  const f = frame(record, kind === "back" ? "Open a closed folder" : "Close a folder");
  f.body.replaceChildren(p("Looking…")); f.row.replaceChildren(f.close());
  void f.follow(run, run, null);
}

/** The folders that are away, of all the person's computers, and bringing one back to this one. */
export function openBringBack(record: HostRecord): void {
  if (copyHidden()) return;
  const f = frame(record, "Closed folders");
  let measured: Measured | undefined;
  const list = async () => {
    f.body.replaceChildren(p("Looking…")); f.row.replaceChildren(f.close()); f.say("");
    let all: AwayFolder[];
    measured = undefined;
    try { onlyOwner(); const r = await call<{ folders: AwayFolder[]; measured?: Measured }>(f.L, "away.folders"); all = r.folders; measured = r.measured; }
    catch (e) { if (f.signal.aborted) return; f.body.replaceChildren(); f.fail(e); f.row.replaceChildren(f.close(), " ", button("Try again", () => void list())); return; }
    if (f.signal.aborted) return;
    f.body.replaceChildren(...(all.length ? all.map((a) => {
      const run = runs()[`${record.id}\nback ${a.folder}`];
      return el("div", { className: "sb-away-folder" }, el("b", { textContent: a.name }), el("div", { className: "muted small", textContent: `From ${a.computer}, ${at(a.at)}. ${count(a.files, "file")}, ${sizeText(a.bytes)}.` }),
        a.state === "final" ? button(run ? SEEING : "Open it…", () => (run ? go(run, a) : where(a))) : p("It isn't closed yet: that wasn't finished.", "small"));
    }) : [p("No folder is closed.")]));
  };
  const go = (run: string, a: AwayFolder) => { void f.follow(run, `${record.id}\nback ${a.folder}`, { label: "Try again", run: () => where(a) }); };
  const where = (a: AwayFolder) => {
    f.say("");
    const to = el("input", { type: "text", ariaLabel: "Folder", spellcheck: false, value: `~/${a.name.split("/").filter(Boolean).at(-1) ?? "restored"}` });
    f.body.replaceChildren(p(`${a.name}, from ${a.computer}: ${count(a.files, "file")}, ${sizeText(a.bytes)}.`), el("p", {}, el("label", {}, `To this folder on ${record.name} `, to)), p("Choose a new or an empty folder. The copy in Cloud stays.", "muted"), p(tookSays("back", measured?.back, record.name, a.bytes)));
    f.row.replaceChildren(button("Back", () => void list()), " ", button("Open it", f.doing(async () => {
      const typed = to.value.trim();
      if (!/^(~\/|\/)./.test(typed)) throw new Error("Type a folder, such as ~/restored.");
      const home = typed.startsWith("~/") ? (await call<{ home: string }>(f.L, "fs.home")).home : "", full = typed.startsWith("~/") ? (home === "/" ? "" : home) + typed.slice(1) : typed;
      let run: string;
      try { ({ run } = await call<{ run: string }>(f.L, "away.back", { folder: a.folder, to: full, version: a.version })); }
      catch (e) { if ((e as { unsure?: boolean }).unsure) throw new Error(`${record.name} didn't answer. It may have begun: look at that folder there before you try again.`); throw e; }
      keep(`${record.id}\nback ${a.folder}`, run); mayRead(record.id, run, a.folder, a.name);
      if (!f.signal.aborted) go(run, a);
    }), true));
  };
  void list();
}
