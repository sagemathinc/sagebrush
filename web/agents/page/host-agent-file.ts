// An agent of one of the person's hosts as a file (host/src/verbs/agentfile.ts), the page's side: Export… in the ⋯ menu of
// a chat on a host, and Import an agent… in ＋ New chat and on a host's own page. The host makes and reads the file; it
// passes through here in small parts. What's in a file is shown before anything is taken in, and whose it is, is the
// person's to say: someone else's, unless they say it's theirs.
import { AGENT_NAMES, why, type AgentKind } from "../../workspace/hostlink/host-chats";
import { readInParts } from "../../workspace/hostlink/host-download";
import type { Reply } from "../../workspace/hostlink/host-client";
import type { Filer } from "./agent-file-menu";

type Host = ReturnType<Filer["hosts"]>[number];

const MAKE_MS = 1_800_000, PART_MS = 120_000, UNKNOWN_METHOD = -32601, MB = 1e6;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\p{C}+/gu, " ").trim().slice(0, max) : ""), num = (v: unknown) => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : 0);
const size = (n: number) => (n < MB ? `${Math.max(1, Math.round(n / 1000))} kB` : `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB`), many = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { dateStyle: "medium" });
const list = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 50).map((x) => text(x, 300)).filter(Boolean);
const leftOut = (v: unknown) => el("details", {}, el("summary", { textContent: "What's not in it" }), el("ul", {}, ...list(v).map((s) => el("li", { textContent: s }))));
/** A choice, with a line about it. */
const pick = (type: "radio" | "checkbox", label: string, about: string, checked = false) => { const box = el("input", { type, checked, ...(type === "radio" ? { name: "af-pick" } : {}) }); return { box, row: el("label", { className: "clq-tick" }, box, el("span", {}, label, ...(about ? [el("small", { textContent: about })] : []))) }; };

/** A call whose failure is an error in words; `reason` "offline": it didn't get there, or no answer came. */
async function call(h: Host, method: string, params: unknown, ms = PART_MS): Promise<Record<string, any>> {
  const r: Reply = h.link.client ? await h.link.client.call(method, params, ms) : { closed: { code: 1006, reason: h.link.down ?? "not connected" } };
  if (r.result && typeof r.result === "object") return r.result as Record<string, any>;
  throw Object.assign(new Error(r.error?.code === UNKNOWN_METHOD ? `update Sagebrush on ${h.record.name} first` : text(why(r), 300)), r.error ? {} : { reason: "offline" });
}
const said = (e: unknown) => text((e as Error)?.message ?? String(e), 300);

export function exportIt(d: HTMLDialogElement, stop: AbortController, p: Host, chat: string) {
  d.classList.add("af-dlg");
  const me = pick("radio", "For me", "The whole chat, and what the agent knows.", true), other = pick("radio", "For someone else", "Only your messages and the agent's answers, and the files you attached.");
  const knows = pick("checkbox", "Also what the agent knows", "That holds things the chat doesn't show, such as what it read in your files. Notes from your memory and shared pages that Sagebrush sent it are taken out, but ones it read itself or repeated can still be there.");
  knows.row.classList.add("af-sub");
  const note = el("p", { className: "clq-note" }), doing = el("p", { className: "muted af-doing" }), go = el("button", { type: "button", className: "primary", textContent: "Export" }), shut = el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), body = el("div", {}, el("p", { className: "muted" }, `The agent as a file, to go on with it on another computer or give it to someone.`), me.row, other.row, knows.row);
  note.setAttribute("role", "status"); doing.setAttribute("role", "status");
  const ready = () => { knows.box.disabled = !other.box.checked; knows.row.classList.toggle("off", !other.box.checked); };
  me.box.onchange = other.box.onchange = ready; ready();
  d.append(body, doing, note, el("div", { className: "row" }, shut, go));
  let id = "";
  const drop = () => { if (id) void call(p, "agentfile.drop", { id }).catch(() => {}); id = ""; };
  stop.signal.addEventListener("abort", drop, { once: true });
  go.onclick = async () => {
    const theirs = other.box.checked;
    go.disabled = body.inert = true; note.textContent = ""; doing.textContent = "Making the file…";
    try {
      const m = await call(p, "agentfile.export", { conversation: chat, other: theirs, context: theirs && knows.box.checked }, MAKE_MS);
      id = String(m.id);
      if (!d.open || stop.signal.aborted) return drop();
      const parts: Uint8Array[] = []; let got = 0;
      await readInParts((_, q, ms) => { const { offset, length } = q as { offset: number; length: number }; return call(p, "agentfile.read", { id, offset, length }, ms) as Promise<any>; }, "", (b, all) => { parts.push(b); got += b.length; doing.textContent = `Downloading: ${size(got)} of ${size(all)}`; }, { signal: stop.signal });
      if (!d.open || stop.signal.aborted) return drop();
      const a = el("a", { href: URL.createObjectURL(new Blob(parts as BlobPart[], { type: "application/zip" })), download: text(m.name, 80) || "agent.sbagent.zip" });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      drop();
      doing.textContent = "";
      body.inert = false;
      body.replaceChildren(el("p", {}, `Downloaded ${a.download}, ${size(num(m.size))}: ${many(num(m.messages), "message")}${num(m.files) ? `, ${many(num(m.files), "file")}` : ""}.`), el("p", { textContent: theirs ? "Read it through before you give it away: unzipped, it has the chat as transcript.md." : "Whoever has the file can read all of it." }), leftOut(m.left_out));
      go.remove(); shut.textContent = "Close"; shut.className = "primary"; shut.focus();
    } catch (e) { if (stop.signal.aborted) return; doing.textContent = ""; note.textContent = `Not exported: ${said(e)}.`; go.disabled = body.inert = false; drop(); }
  };
  go.focus();
}

export function importInto(d: HTMLDialogElement, stop: AbortController, A: Filer, toast: (text: string, ms: number) => void, at?: string) {
  const all = A.hosts().filter((h) => h.link.client);
  if (!all.length) { d.close(); toast("None of your computers is connected.", 5000); return; }
  d.classList.add("af-dlg");
  const one = at ? all.find((h) => h.record.id === at) : all.length === 1 ? all[0] : undefined;
  if (at && !one) { d.close(); toast("That computer is offline.", 5000); return; }
  const where = el("select", {}, ...all.map((h) => el("option", { value: h.record.id, textContent: h.record.name })));
  const file = el("input", { type: "file", accept: ".sbagent,.zip,application/zip", hidden: true }), choose = el("button", { type: "button", className: "primary", textContent: "Choose a file…", onclick: () => file.click() });
  const body = el("div"), note = el("p", { className: "clq-note" }), doing = el("p", { className: "muted af-doing" }), shut = el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), row = el("div", { className: "row" }, shut, choose);
  note.setAttribute("role", "status"); doing.setAttribute("role", "status");
  body.append(el("p", { className: "muted" }, "An agent that you or someone else exported (.sbagent.zip)", ...(one ? [`, to ${one.record.name}.`] : ["."])), ...(one ? [] : [el("label", { className: "hcs-row" }, el("span", { textContent: "On" }), where)]));
  d.append(body, file, doing, note, row);
  let id = "", h = one ?? all[0], busy = false;
  const drop = () => { if (id && !busy) void call(h, "agentfile.drop", { id }).catch(() => {}); if (!busy) id = ""; };
  stop.signal.addEventListener("abort", drop, { once: true });

  file.onchange = async () => {
    const f = file.files?.[0]; file.value = "";
    if (!f) return;
    h = one ?? all.find((x) => x.record.id === where.value) ?? all[0];
    choose.disabled = where.disabled = true; note.textContent = "";
    try {
      // (in order; larger parts where the line is quick, so that the host's other answers never wait long behind one)
      for (let at = 0, part = 128 << 10; at < f.size || !at;) {
        // (closed while a part was on its way: what came of it goes)
        if (!d.open || stop.signal.aborted) return drop();
        doing.textContent = `Sending it to ${h.record.name}: ${size(at)} of ${size(f.size)}`;
        const b = new Uint8Array(await f.slice(at, at + part).arrayBuffer()), t = performance.now();
        if (!d.open || stop.signal.aborted) return drop();
        if (!b.length) throw new Error("the file is empty");
        const r = await call(h, "agentfile.put", { ...(id ? { id } : {}), offset: at, data: b64(b) });
        id = String(r.id); at += b.length;
        if (performance.now() - t < 400) part = Math.min(part * 2, 2 << 20);
      }
      if (!d.open || stop.signal.aborted) return drop();
      doing.textContent = "Reading it…";
      const l = await call(h, "agentfile.look", { id }, MAKE_MS);
      if (stop.signal.aborted) return;
      doing.textContent = "";
      confirm(l);
    } catch (e) { if (!d.open || stop.signal.aborted) return drop(); doing.textContent = ""; note.textContent = `Not imported: ${said(e)}.`; choose.disabled = where.disabled = false; drop(); }
  };

  /** What's in it, then whose it is. */
  function confirm(l: Record<string, any>) {
    const a = l.agent ?? {}, from = l.from ?? {}, kind = (Object.hasOwn(AGENT_NAMES, String(a.program)) ? a.program : "claude") as AgentKind, runs = A.runs(h.record.id, kind, text(a.model, 64) || undefined, text(a.effort, 64) || undefined);
    const place = `${from.kind === "cocalc" ? "CoCalc" : from.kind === "sagebrush" ? "Sagebrush" : "elsewhere"}${text(from.name, 80) ? `, ${text(from.name, 80)}` : ""}`, here = (Array.isArray(l.here) ? l.here : []).at(-1);
    const facts: [string, string][] = [
      ["Agent", [text(a.name, 40) && `@${text(a.name, 40)}`, AGENT_NAMES[kind], text(a.model, 64) && (runs.model || text(a.model, 64))].filter(Boolean).join(" · ")],
      ["From", `${place}${num(l.made) ? `, ${day(num(l.made))}` : ""}`],
      ["Chat", `${many(num(l.messages), "message")}${num(l.files) ? `, ${many(num(l.files), "file")}` : ""}`], ["First", text(l.first, 160)], ["Last", text(l.last, 160)],
      ["With it", l.context ? "what the agent knew" : "nothing of what the agent knew but the chat"],
    ];
    const theirs = pick("radio", "Someone else made it", "It starts with the end of the chat, and asks before it changes anything.", true), asMine = pick("checkbox", "Go on as if it were mine", "Only if you trust them: whatever they told it then counts as said by you.");
    const mine = pick("radio", "I made it", "It may do here what your other agents may."), moved = pick("checkbox", "The old agent is stopped", "This one goes on in its place, under its name.");
    asMine.row.classList.add("af-sub"); moved.row.classList.add("af-sub");
    const ready = () => { for (const [x, on] of [[asMine, theirs.box.checked], [moved, mine.box.checked]] as const) { x.box.disabled = !on; x.row.classList.toggle("off", !on); if (!on) x.box.checked = false; } };
    theirs.box.onchange = mine.box.onchange = ready; ready();
    body.replaceChildren(el("p", { className: "af-title", textContent: text(a.title, 200) || "An agent" }), el("dl", { className: "af-facts" }, ...facts.filter(([, v]) => v).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })])), ...(list(l.left_out).length ? [leftOut(l.left_out)] : []),
      ...(here ? [el("p", { className: "af-here", textContent: `It's here already: ${text(here.handle, 40) ? `@${text(here.handle, 40)}` : `"${text(here.title, 80)}"`}, since ${day(num(here.at))}. This makes one more.` })] : []),
      theirs.row, ...(l.context ? [asMine.row] : []), mine.row, moved.row);
    const go = el("button", { type: "button", className: "primary", textContent: "Import" });
    choose.replaceWith(go); go.focus();
    go.onclick = async () => {
      go.disabled = body.inert = true; note.textContent = ""; doing.textContent = `Importing… ${h.record.name} goes on with it if you close this.`; busy = true; shut.textContent = "Close";
      const show = A.making(h.record.id);
      try {
        const r = await call(h, "agentfile.import", { id, mine: mine.box.checked, moved: moved.box.checked, asMine: asMine.box.checked, again: !!here }, MAKE_MS);
        id = ""; busy = false;
        toast(`Imported${text(r.handle, 40) ? `: @${text(r.handle, 40)}` : ""}. It does nothing until you write to it.${text(r.unnamed, 200) ? ` It has no name yet: ${text(r.unnamed, 200)}.` : ""}`, 6000);
        // (closed meanwhile: the person is at something else, and finds it in the list)
        if (d.open && d.isConnected) { d.close(); show(String(r.conversation)); }
      } catch (e) { busy = false; shut.textContent = "Cancel"; if (!d.open || !d.isConnected) { toast(`Not imported: ${said(e)}.`, 8000); return drop(); } doing.textContent = ""; note.textContent = `Not imported: ${said(e)}${(e as { reason?: string }).reason ? ", so it may be there: look at its chats" : ""}.`; go.disabled = body.inert = false; }
    };
  }
  choose.focus();
}
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
