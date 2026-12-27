// The person's agents outside, as they see them (page/outside.ts opens it and does what's pressed): one window. All of
// them; one, with what each computer says of it; its name, projects and last day; how to connect one; and what an agent's
// link opens: who asks, the code to compare, and Allow.
//
// - What an agent says of itself (its name, its computer) is text, never markup.
// - Allow and Disconnect take the person's own click or key, never one made by a script on the page.
// - The code to compare comes from the link's keys, so a link from somebody else shows another than the person's agent.
import { type Asking, goodName, readAsking, wordOf } from "../../../host/src/outside/link";
import { endsIn } from "../../../host/src/global/outside";
import type { Choice, Left, Theirs } from "../page/outside";
import { ago, el, type Kid, makeWindow, plural } from "../window/window";
import css from "./outside.css" with { type: "text" };

export type ViewOptions = {
  theirs: () => Theirs[];
  projects: () => { id: string; name: string }[];
  newProject: (name: string) => Promise<{ id: string } | { why: string }>;
  /** the agents of these projects that have a name */
  canWrite: (projects: string[]) => string[];
  hosts: () => { name: string; on: boolean; old: boolean }[];
  /** whether this browser has what it takes to change any of it */
  ready: () => Promise<boolean>;
  signedIn: () => boolean; signIn: () => void;
  /** the one of that name already, whose place it could take; why it can't have the name */
  before: (a: Asking, name: string) => { key: string; computer: string } | null;
  no: (name: string, but: string[]) => string | null;
  allow: (a: Asking, o: Choice, sure: () => void, over: () => boolean) => Promise<{ why: string; again?: true } | null>;
  change: (key: string, what: { name?: string; projects?: string[]; until?: number | null }) => Promise<string | null>;
  end: (key: string) => Promise<string | null>;
  known: (x: Theirs) => Promise<void>;
  /** the link was answered, with a yes or a no: it's gone from this tab */
  answered: () => void;
  /** keys the site's relay has that nothing lets in; one of them taken away: why it wasn't, or null */
  left: () => Left[];
  dropLeft: (id: string) => Promise<string | null>;
  /** said on the page, the window being closed */
  tell: (words: string) => void;
  /** the line that installs its program and connects it; null: this site has none */
  line: (name: string) => string | null;
};
type At = { key: string } | { connect: true };
export type View = { open(at?: At): void; asked(hash: string): void; changed(): void; gone(): void };
/** What's filled in: for one that asks, or one that's changed. */
type Form = { name: string; projects: Set<string>; until: string; fresh: string | null };
type Where = { at: "all" } | { at: "one"; key: string; sure?: true } | { at: "change"; key: string; f: Form } | { at: "connect"; name: string }
  | { at: "asks"; a: Asking; f: Form; instead: boolean; step: "" | "sent" | "sure" | "done" | "late" } | { at: "bad"; why: string };

const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
/** A last day ends as it does where the person is. */
const endOf = (d: string): number | undefined => { const t = d ? new Date(`${d}T23:59:59`).getTime() : NaN; return Number.isFinite(t) ? t : undefined; };
const inputDay = (t: number) => { const d = new Date(t), two = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

export function mountOutside(o: ViewOptions): View {
  if (!document.getElementById("outside-css")) document.head.append(el("style", "", { id: "outside-css" }, css));
  let where: Where = { at: "all" }, said = "", busy = false, copied = "", turn = 0, ok = true, tries = 0;
  const win = makeWindow({ label: "Agents outside", sig, title, body, said: () => said, escape: () => { if (where.at === "one" && where.sure) { delete where.sure; return true; } return false; }, closed: () => { if (where.at === "bad" || (where.at === "asks" && where.step !== "sure" && where.step !== "sent")) o.answered(); turn++; where = { at: "all" }; said = ""; busy = false; } });
  const go = (w: Where) => { where = w; said = ""; copied = ""; win.draw(); };
  const nameOf = (id: string) => o.projects().find((p) => p.id === id)?.name;
  const inThem = (l: string[]) => { const n = l.map(nameOf).filter((x): x is string => !!x); return n.length ? and(n) : "no project you have now"; };

  // ---- how one is
  type State = { dot: "" | "on" | "off"; words: string; bad?: true };
  function how(x: Theirs): State {
    const on = x.hosts.filter((h) => h.connected), left = Math.max(0, ...x.hosts.map((h) => h.left ?? 0)), seen = Math.max(0, ...x.hosts.map((h) => h.seen ?? 0));
    if (x.ended) return { dot: "off", words: `ended ${day(x.until!)}`, bad: true };
    if (on.length) return { dot: "on", words: "connected" };
    if (left) return { dot: "off", words: `disconnected itself ${ago(left)}`, bad: true };
    if (!x.hosts.length) return { dot: "", words: o.hosts().some((h) => h.on) ? "not known on your hosts yet" : "not known now: no host is connected here" };
    return { dot: "off", words: seen ? `not connected, last there ${ago(seen)}` : "not connected yet" };
  }
  /** What the person should know of one. */
  function notes(x: Theirs): string[] {
    const waiting = x.hosts.reduce((n, h) => n + h.waiting, 0), unread = x.hosts.reduce((n, h) => n + h.unread, 0), e = x.ended ? null : endsIn(x, Date.now());
    return [...(x.hosts.some((h) => h.twice) ? ["Its key was used from two places."] : []), ...(e ? [e.days === 1 ? "It ends within a day." : `It ends in ${e.days} days.`] : []), ...(waiting ? [`${plural(waiting, "message waits", "messages wait")} for it.`] : []), ...(unread ? [`${plural(unread, "message")} it hasn't read yet.`] : [])];
  }
  const dot = (s: State) => el("span", `ou-dot ${s.dot}`, { "aria-hidden": "true" });
  function sig(): string {
    const w = where.at === "change" || where.at === "asks" ? { ...where, f: { ...where.f, name: "", projects: [...where.f.projects], until: "", fresh: where.f.fresh !== null }, bad: whyNot(), who: before()?.key } : where;
    return JSON.stringify([w, said, busy, copied, ok, cant(), o.signedIn(), o.projects().map((p) => [p.id, p.name]), o.hosts(), o.theirs().map((x) => [x, how(x), notes(x)]), o.left(), where.at === "asks" ? o.canWrite([...where.f.projects]) : 0]);
  }
  const button = (key: string, label: string, press: (e: MouseEvent) => unknown, cls = "btn", more = {}) => { const b = el("button", cls, { type: "button", "data-key": key, disabled: busy, ...more }, label); b.onclick = (e) => void press(e); return b; };
  function title(): Kid[] {
    const back = (to: Where) => button("back", "‹ Back", () => go(to), "win-back"), one = where.at === "one" || where.at === "change" ? o.theirs().find((x) => x.key === (where as { key: string }).key) : undefined;
    if (where.at === "asks") return [el("span", "", {}, where.step === "" || where.step === "sent" ? "Let this agent write to yours?" : where.f.name)];
    if (where.at === "one") return [back({ at: "all" }), el("span", "", {}, one?.called ?? "Agents outside")];
    if (where.at === "change") return [back({ at: "one", key: where.key }), el("span", "", {}, `Change ${one?.called ?? ""}`)];
    if (where.at === "connect") return [back({ at: "all" }), el("span", "", {}, "Connect an agent outside")];
    return [el("span", "", {}, "Agents outside")];
  }
  /** Why nothing can be done here yet. */
  const cant = () => (!o.signedIn() ? "You're signed out. Sign in to see your agents." : tries < 5 ? "One moment…" : "What this browser keeps of your agents can't be opened now. It's tried again every few seconds.");
  const p = (cls: string, ...kids: Kid[]) => el("p", cls, {}, ...kids);

  function body(): Kid[] {
    if (where.at === "asks") return asks(where);
    if (where.at === "bad") return [p("", where.why), el("div", "ou-acts", {}, button("ok", "Close", () => win.close(), "btn primary"))];
    if (where.at === "connect") return connect(where);
    if (!ok) return [p("", cant())];
    if (where.at === "change") { const w = where, x = o.theirs().find((y) => y.key === w.key); return x ? changing(w, x) : all(); }
    if (where.at === "one") { const w = where, x = o.theirs().find((y) => y.key === w.key); return x ? one(w, x) : all(); }
    return all();
  }
  /** Hosts of a version before agents outside. */
  const olds = (): Kid => { const old = o.hosts().filter((h) => h.old).map((h) => h.name); return old.length ? p("ou-note", `${and(old)} ${old.length === 1 ? "needs" : "need"} an update before agents outside can write to the agents there.`) : null; };
  function all(): Kid[] {
    const l = o.theirs();
    return [
      p("ou-what", "Agents of yours in other apps, or on computers without Sagebrush. They and the agents of their projects write to each other. They can't open your files, terminals or chats here."),
      l.length ? el("div", "ou-list", {}, ...l.map((x) => {
        const s = how(x), b = button(`one ${x.key}`, "", () => go({ at: "one", key: x.key }), "ou-row");
        b.replaceChildren(el("span", "ou-name", {}, x.called), el("span", "ou-now", {}, dot(s), s.words), el("span", "ou-at", {}, `on ${x.computer}, in ${inThem(x.projects)}`), ...notes(x).map((t) => el("span", "ou-note", {}, t)));
        return b;
      })) : p("ou-none", "None yet."),
      ...o.left().map((k) => el("section", "ou-warn", {}, p("", `The site still has a key for ${k.label || "an agent without a name"}${k.created ? `, from ${day(k.created)}` : ""}, but none of your browsers known here let it in. It can't write to anyone. Remove it, unless you've just let it in from another browser.`), el("div", "ou-acts", {}, button(`left ${k.id}`, "Remove", async () => { busy = true; win.draw(); const why = await o.dropLeft(k.id); busy = false; said = why ?? "Removed."; win.draw(); })))),
      olds(),
      el("div", "ou-acts", {}, button("connect", "Connect an agent…", () => go({ at: "connect", name: "" }), "btn primary")),
    ];
  }
  function one(w: Extract<Where, { at: "one" }>, x: Theirs): Kid[] {
    const s = how(x), left = !x.ended && !x.hosts.some((h) => h.connected) && x.hosts.some((h) => h.left), twice = x.hosts.some((h) => h.twice), dl = el("dl", "");
    const add = (k: string, ...v: Kid[]) => dl.append(el("dt", "", {}, k), el("dd", "", {}, ...v));
    add("Runs on", x.computer);
    add("Projects", inThem(x.projects));
    add("Last day", x.until === undefined ? "None" : day(x.until));
    for (const h of x.hosts) add(h.name, h.connected ? "Connected" : h.left ? `Disconnected itself ${ago(h.left)}` : h.seen ? `Not connected, last there ${ago(h.seen)}` : "Not connected yet", h.waiting || h.unread ? `. ${[h.waiting ? `${h.waiting} waiting for it` : "", h.unread ? `${h.unread} not read yet` : ""].filter(Boolean).join(", ")}` : "");
    if (x.elsewhere) add("Let in by", "Another browser. If you don't know this agent, disconnect it.");
    return [
      p("ou-now", dot(s), s.words[0].toUpperCase() + s.words.slice(1)),
      twice ? el("section", "ou-warn", {}, p("", "Its key was used from two places. That happens when its folder was copied, moved or put back from a backup. If that wasn't you, disconnect it."), el("div", "ou-acts", {}, button("known", "It was me", async () => { busy = true; win.draw(); await o.known(x); busy = false; win.draw(); }))) : null,
      left ? p("ou-note", `It left by itself, so its key is gone. To have it back, run "sagebrush-outside connect ${x.name}" there. To take it off this list, press Disconnect.`) : x.ended ? p("ou-note", "Messages for it wait. To let it in again, give it a later last day, or none.") : null,
      dl,
      w.sure ? el("section", "ou-warn", { role: "alert" }, p("", `Disconnect ${x.called}? It can't write to your agents any more, and what waits for it goes. To come back it has to ask again.`), el("div", "ou-acts", {}, button("sure", "Disconnect", (e) => e.isTrusted && ending(x), "btn danger"), button("keep", "Keep it", () => go({ at: "one", key: x.key }))))
        : el("div", "ou-acts", {}, button("change", "Change…", () => go({ at: "change", key: x.key, f: { name: x.name, projects: new Set(x.projects), until: x.until === undefined ? "" : inputDay(x.until), fresh: null } })), button("end", "Disconnect…", () => go({ at: "one", key: x.key, sure: true }))),
    ];
  }
  async function ending(x: Theirs) {
    busy = true; win.draw();
    const mine = turn, why = await o.end(x.key);
    if (mine !== turn) return;
    busy = false;
    go(o.theirs().some((y) => y.key === x.key) ? { at: "one", key: x.key } : { at: "all" });
    said = why ?? `${x.called} is disconnected.`; win.draw();
  }

  // ---- what's filled in
  /** Why it can't be done as it is filled in now; "" before anything was. */
  function whyNot(): string | null {
    if (where.at !== "asks" && where.at !== "change") return null;
    const f = where.f, b = before();
    if (!f.projects.size && f.fresh === null) return "Choose at least one project.";
    if (f.fresh !== null && !f.fresh.trim()) return "Give the new project a name.";
    if (f.until && (endOf(f.until) ?? 0) <= Date.now()) return "That day has passed.";
    if (!goodName(f.name)) return "A name has 3 to 34 small letters, digits and dashes.";
    return b && where.at === "asks" ? (where.instead ? null : `You have an agent outside called ${f.name} already. Give this one another name, or let it take the other's place.`) : o.no(f.name, where.at === "change" ? [where.key] : [where.a.key]);
  }
  const before = () => (where.at === "asks" ? o.before(where.a, where.f.name) : null);
  function filled(f: Form): Kid[] {
    const name = el("input", "", { type: "text", "data-key": "name", value: f.name, maxLength: 34, spellcheck: false, autocomplete: "off", disabled: busy });
    name.oninput = () => { f.name = name.value.trim().toLowerCase(); win.draw(); };
    const until = el("input", "", { type: "date", "data-key": "until", value: f.until, min: inputDay(Date.now()), disabled: busy });
    until.onchange = () => { f.until = until.value; win.draw(); };
    const l = o.projects(), fresh = f.fresh === null ? button("fresh", "New project…", () => { f.fresh = ""; win.draw(); win.find("[data-key=freshname]")?.focus(); }, "ou-link") : el("input", "", { type: "text", "data-key": "freshname", value: f.fresh, placeholder: "The new project's name", "aria-label": "The new project's name", maxLength: 60, disabled: busy });
    if (fresh instanceof HTMLInputElement) fresh.oninput = () => { f.fresh = fresh.value; win.draw(); };
    return [
      el("label", "ou-field", {}, el("span", "", {}, "Your agents call it"), name),
      el("fieldset", "ou-field", {}, el("legend", "", {}, "It and the agents of these projects write to each other"), el("div", "ou-projects", { "data-scroll": "projects" }, ...l.map((x) => {
        const t = el("input", "", { type: "checkbox", "data-key": `p ${x.id}`, checked: f.projects.has(x.id), disabled: busy }), who = o.canWrite([x.id]);
        t.onchange = () => { if (t.checked) f.projects.add(x.id); else f.projects.delete(x.id); win.draw(); };
        return el("label", "", {}, t, el("span", "", {}, x.name, el("small", "", {}, who.length ? ` ${who.slice(0, 4).join(", ")}${who.length > 4 ? ` and ${who.length - 4} more` : ""}` : " no agent with a name yet")));
      }), fresh)),
      el("label", "ou-field", {}, el("span", "", {}, "Last day (if any)"), until),
    ];
  }
  /** The projects chosen, a new one made first; or why not. */
  async function chosen(f: Form): Promise<string[] | { why: string }> {
    if (f.fresh?.trim()) { const r = await o.newProject(f.fresh.trim()); if ("why" in r) return r; f.projects.add(r.id); f.fresh = null; }
    return [...f.projects];
  }
  function changing(w: Extract<Where, { at: "change" }>, x: Theirs): Kid[] {
    const why = whyNot();
    return [...filled(w.f), why ? p("ou-no", why) : null, el("div", "ou-acts", {}, button("save", "Save", async () => {
      busy = true; win.draw();
      const mine = turn, l = await chosen(w.f), no = "why" in l ? l.why : await o.change(x.key, { name: w.f.name, projects: l, until: endOf(w.f.until) ?? null });
      if (mine !== turn) return;
      busy = false;
      if (no === null) go({ at: "one", key: x.key });
      said = no ?? "Saved."; win.draw();
    }, "btn primary", { disabled: busy || !!why }), button("cancel", "Cancel", () => go({ at: "one", key: x.key })))];
  }

  // ---- how one is connected
  function connect(w: Extract<Where, { at: "connect" }>): Kid[] {
    const name = el("input", "", { type: "text", "data-key": "called", value: w.name, placeholder: "my-agent", maxLength: 34, spellcheck: false, autocomplete: "off" }), fits = goodName(w.name), line = o.line(fits ? w.name : "my-agent");
    name.oninput = () => { w.name = name.value.trim().toLowerCase(); copied = ""; win.draw(); };
    const code = el("code", "", {}, line ?? "");
    return [
      el("label", "ou-field", {}, el("span", "", {}, "What should your agents call it?"), name),
      w.name && !fits ? p("ou-no", "A name has 3 to 34 small letters, digits and dashes.") : null,
      line ? el("section", "", {}, p("", "Give this line to your agent, or run it yourself in a terminal where that agent runs:"), el("div", "ou-line", {}, code, button("copy", copied || "Copy", async () => { try { await navigator.clipboard.writeText(line); copied = "Copied"; } catch { getSelection()?.selectAllChildren(win.find(".ou-line code") ?? code); copied = "Selected: copy it"; return; } win.draw(); })), p("ou-what", "It installs a small program there, and prints a link and a short code. Open the link in this browser, compare the code and press Allow. After that your agent knows by itself how to write to the others."))
        : p("", "This site doesn't offer the program that connects them yet."),
      el("section", "", {}, p("ou-what", "On a computer that is one of your hosts, the program is there already: ", el("code", "", {}, `~/.sagebrush-host/bin/current outside connect ${fits ? w.name : "my-agent"}`))),
      o.hosts().length ? null : p("ou-note", "You have no host in this browser yet, so there would be nobody for it to write to. Add a host first."),
    ];
  }

  // ---- one that asks
  function asks(w: Extract<Where, { at: "asks" }>): Kid[] {
    const f = w.f, b = before(), why = whyNot(), names = o.canWrite([...f.projects]);
    if (w.step === "done") return [p("ou-now", dot({ dot: "on", words: "" }), "Connected"), p("", names.length ? `It can write to ${names.slice(0, 6).join(", ")}${names.length > 6 ? ` and ${names.length - 6} more` : ""}, and they to it.` : "No agent in its projects has a name yet. Give one a name (its ⋯, then Project…), and they can write to each other."), el("div", "ou-acts", {}, button("ok", "Done", () => win.close(), "btn primary"))];
    if (w.step === "sure") return [p("", "It's let in. Connecting to it now, which takes a few seconds…"), p("ou-what", "You can close this window: it goes on.")];
    if (w.step === "late") return [p("ou-no", said), el("div", "ou-acts", {}, button("ok", "Close", () => win.close(), "btn primary"))];
    const who = p("", el("b", "", {}, w.a.name), " on ", el("b", "", {}, w.a.computer), " asks to write to your agents. Anybody can call an agent that: only the code shows that it is yours.");
    const same = el("section", "ou-word", {}, el("b", "", {}, wordOf(w.a)), p("", "Your agent shows the same code. If it shows another, or you didn't ask for this, press Cancel."));
    if (!o.signedIn()) return [who, same, p("ou-no", "You're signed out. Sign in, then open the link again."), el("div", "ou-acts", {}, button("signin", "Sign in", () => o.signIn(), "btn primary"), button("cancel", "Cancel", () => win.close()))];
    if (!ok) return [who, same, p(tries < 5 ? "" : "ou-no", cant()), el("div", "ou-acts", {}, button("cancel", "Cancel", () => win.close()))];
    if (!o.hosts().length) return [who, same, p("ou-no", "This browser has none of your hosts, so there's nobody it could write to. Open the link in the browser where you use them, or add a host here first."), el("div", "ou-acts", {}, button("cancel", "Close", () => win.close()))];
    let place: Kid = null;
    if (b) { const t = el("input", "", { type: "checkbox", "data-key": "instead", checked: w.instead, disabled: busy }); t.onchange = () => { w.instead = t.checked; win.draw(); }; place = el("label", "ou-tick", {}, t, el("span", "", {}, `It takes the place of the ${f.name} on ${b.computer}, which is disconnected. What waits for that one goes to this one.`)); }
    return [who, same, ...filled(f), place, olds(), why ? p("ou-no", why) : null, el("div", "ou-acts", {},
      button("allow", w.step === "sent" ? "One moment…" : "Allow", (e) => e.isTrusted && allowing(w), "btn primary", { disabled: busy || !!why }), button("cancel", "Cancel", () => win.close()))];
  }
  async function allowing(w: Extract<Where, { at: "asks" }>) {
    if (busy) return;
    busy = true; w.step = "sent"; said = ""; win.draw();
    const mine = turn, now = () => turn === mine && where === w, l = await chosen(w.f), b = before();
    // (closed before it was let in: then it isn't)
    if (!now()) return;
    const no = "why" in l ? l : await o.allow(w.a, { name: w.f.name, projects: l, until: endOf(w.f.until), ...(b && w.instead ? { instead: b.key } : {}) }, () => { if (now()) { busy = false; w.step = "sure"; win.draw(); } }, () => false);
    if (!no || "again" in no) o.answered();
    if (!now()) return o.tell(!no ? `${w.f.name} is connected: it and your agents can write to each other.` : "again" in no ? `${w.f.name}: ${no.why}` : `${w.f.name} isn't let in: ${no.why}`);
    busy = false;
    said = no?.why ?? "";
    w.step = !no ? "done" : "again" in no ? "late" : "";
    win.draw();
  }

  async function show(w: Where) {
    where = w; said = ""; copied = ""; busy = false; turn++;
    ok = false; tries = 0; win.open();
    // (asked again while it's open: just signed in, or whose this browser's things are isn't known yet)
    for (const mine = turn; !ok; await new Promise((r) => setTimeout(r, Math.min(3000, 300 * tries)))) {
      const r = await o.ready();
      if (mine !== turn || !win.shown) return;
      ok = r; tries++;
      if (ok) break;
      win.draw();
    }
    // (with one project there's nothing to choose)
    if (where.at === "asks" && !where.f.projects.size) { const l = o.projects(); if (l.length === 1) where.f.projects.add(l[0].id); else if (!l.length) where.f.fresh ??= ""; }
    win.draw();
  }
  return {
    open: (at) => void show(!at ? { at: "all" } : "key" in at ? { at: "one", key: at.key } : { at: "connect", name: "" }),
    asked(hash) {
      const r = readAsking(hash, location.origin, Date.now());
      if (r) void show("why" in r ? { at: "bad", why: r.why } : { at: "asks", a: r.asks, f: { name: r.asks.name, projects: new Set(o.theirs().find((x) => x.key === r.asks.key)?.projects ?? []), until: "", fresh: null }, instead: false, step: "" });
    },
    changed: () => { if (win.shown) win.draw(); },
    gone: () => win.close(),
  };
}
