// "Was this you?": a browser that came in at one of the person's hosts sees nothing there until they say that it's theirs.
// - On their other browsers: a bar over the page, until it's answered: who asks, where and since when, and two buttons. No
//   ends it at each host with one press, and says what came of it at each; it's kept in this browser until every host has
//   confirmed it. Yes takes the whole code that the new browser shows on its own screen, typed here. The page compares it with the key that the host named, and the host compares again and counts: after five wrong
//   ones, or ten minutes, the request is over. What is let in is that whole key, never "the one with this code".
// - On the new one: what to do, with that code. It asks nothing of the host meanwhile (host-live.ts holds the connection).
// - A question goes away as it's answered anywhere: each host tells all of them.
// What is asked, and the words: ../../workspace/hostlink/new-browser.ts. What the hosts do: host/docs/protocol.md.
import { asksOf, awayWords, forCommand, keeps, lockedOut, mayAskAgain, outWords, overHere, overWords, question, readAway, readCame, readDue, readOver, readSaid, ROWS, withDue, withoutDue, type Ask, type Came, type Due, type Out } from "../../workspace/hostlink/new-browser";
import { NEW_BROWSER_DUE } from "../../workspace/hostlink/sign-out";
import { browserCode, CODE_LENGTH, typedCode } from "../../workspace/hostlink/device-code";
import { metAs } from "../../workspace/hostlink/hosts";
import { allLinks, drops, onTried, openings, type HostLink } from "./host-live";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const when = (t: number) => { const d = new Date(t), clock = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); return d.toDateString() === new Date().toDateString() ? `at ${clock}` : `on ${d.toLocaleDateString([], { month: "short", day: "numeric" })} at ${clock}`; };
/** so long a button that has just come into sight does nothing: a press meant for what was there */
const ARMED_MS = 1000;
/** The code that a browser with this key shows for this host; "": that's no key. */
const codeOf = (host: string, key: string) => { try { return browserCode(host, Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return ""; } };

/** What each host said last of its devices; and what came of a No, until it's put away. */
const lists = new Map<string, Came[]>(), away = new Map<string, number>(), outs = new Map<string, { name: string; at: Out[] }>(), since = new Map<string, number>();
let typing: { id: string; bad: string } | null = null, busy = "";
const due = (): Due[] => { try { return readDue(localStorage.getItem(NEW_BROWSER_DUE)); } catch { return []; } };
const keep = (l: Due[]) => { try { if (l.length) localStorage.setItem(NEW_BROWSER_DUE, JSON.stringify(l)); else localStorage.removeItem(NEW_BROWSER_DUE); } catch {} };
const linkAt = (id: string) => allLinks().find((L) => L.record.id === id && !L.dropped);
const commandFor = (what: "yes" | "remove", code: string) => `~/.sagebrush-host/bin/current browsers ${what} ${forCommand(code)}`.trim();

async function look(L: HostLink) {
  const c = L.client;
  if (!c) return;
  const r = await c.call("device.list", {});
  if (L.client !== c || !r.result) return;
  const l = readCame(r.result);
  if (keeps(l)) lists.set(L.record.id, l); else lists.delete(L.record.id);
  away.set(L.record.id, readAway(r.result));
  await again(L, l);
  draw();
}
/** A No this host hasn't confirmed: once more, now that it's here. It was said of one that nobody had let in there: let in
 *  by now, on another browser or at that computer, it stays, and the old No is over and says so. */
async function again(L: HostLink, l: Came[]) {
  for (const d of due().filter((x) => x.host === L.record.id)) {
    const its = l.find((x) => x.key === d.key);
    if (!its || its.answered) keep(withoutDue(due(), d.host, d.key));
    if (!its) continue;
    if (its.answered) { settle(d.key, its.name, { host: d.host, name: d.name, code: d.code, stay: 0, is: "in" }); continue; }
    settle(d.key, d.name, await end(L.record.id, d.name, d.key, d.code));
  }
}
/** Ended at one host, or why not. */
async function end(host: string, name: string, key: string, code: string): Promise<Out> {
  const L = linkAt(host), c = L?.client, at = { host, name, code, stay: 0 };
  let o: Out;
  if (!c) o = { ...at, is: "away" };
  else {
    const r = await c.call("device.remove", { key });
    const said = typeof r.error?.message === "string" ? r.error.message.replace(/\p{C}/gu, " ").trim().slice(0, 200) : undefined;
    // (it isn't there any more: another browser of theirs was quicker, or it left)
    o = r.result ? { ...at, is: "out" } : r.error ? { ...at, is: "refused", said } : { ...at, is: "none" };
  }
  if (o.is === "out") { keep(withoutDue(due(), host, key)); const l = lists.get(host); if (l) lists.set(host, l.filter((x) => x.key !== key)); }
  else keep(withDue(due(), { host, name, key, code, since: Date.now() }));
  return o;
}
/** What came of a No at one host, in the notice that has it. */
function settle(key: string, name: string, o: Out) {
  for (const n of outs.values()) { const i = n.at.findIndex((x) => x.host === o.host && x.code === o.code); if (i >= 0) { n.at[i] = o; return; } }
  outs.set(key, { name, at: [o] });
}
async function no(a: Ask) {
  if (busy) return;
  busy = a.id; draw();
  // (kept first: the page may go before a host has answered)
  let l = due();
  for (const h of a.hosts) l = withDue(l, { host: h.host, name: h.name, key: h.key, code: h.code, since: Date.now() });
  keep(l);
  try { outs.set(a.id, { name: a.name, at: await Promise.all(a.hosts.map((h) => end(h.host, h.name, h.key, h.code))) }); }
  finally { busy = ""; typing = null; draw(); }
}
/** `code`: as typed, whole. It's another at each host: it lets in only where it is that host's. */
async function yes(a: Ask, code: string) {
  if (busy) return;
  const open = a.hosts.filter((h) => !h.over), its = open.filter((h) => codeOf(h.host, h.key) === code);
  busy = a.id; draw();
  const failed: string[] = [];
  let left = Infinity, over = 0, none = 0;
  try {
    // (a wrong one goes to them too: each counts for itself, whichever page it was typed on)
    for (const h of its.length ? its : open) {
      const r = await linkAt(h.host)?.client?.call("device.answer", { key: h.key, code }), said = readSaid(r?.result);
      if (its.length) { if (said.is !== "in") failed.push(`${h.name}${typeof r?.error?.message === "string" ? `: ${r.error.message.replace(/\p{C}/gu, " ").slice(0, 200)}` : said.is === "over" ? `: ${overWords(said.why)}` : r?.result ? ": it didn't take the code" : " didn't answer"}`); }
      else if (said.is === "wrong") left = Math.min(left, said.left);
      else if (said.is === "over") over++;
      else none++;
    }
  } finally { busy = ""; }
  wrong = failed.length ? `Not let in on ${failed.join("; ")}.` : "";
  // (let in at one of several: the field stays for the next one's code)
  typing = its.length ? (open.length > its.length ? { id: a.id, bad: "" } : null)
    : over === open.length ? null
    : { id: a.id, bad: `That isn't the code of the browser that asks. If you typed it right, it isn't the one in front of you.${left < Infinity ? ` ${left === 1 ? "1 try" : `${left} tries`} left.` : none ? " That computer didn't answer." : ""}` };
  const box = bar?.querySelector("input");
  if (box && its.length) box.value = "";
  for (const h of a.hosts) { const L = linkAt(h.host); if (L) await look(L).catch(() => {}); }
  draw();
  if (typing) bar?.querySelector("input")?.focus();
}
let wrong = "";

let bar: HTMLElement | null = null, drawn = "";
const button = (label: string, press: () => void, o: { cls?: string; off?: boolean; slow?: string } = {}) => {
  const b = el("button", { type: "button", className: o.cls ?? "", textContent: label, disabled: !!o.off });
  b.onclick = () => { if (o.slow && performance.now() - (since.get(o.slow) ?? 0) < ARMED_MS) return; press(); };
  // (never by a key held down or meant for something else: a No is pressed on purpose)
  if (o.slow) b.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
  return b;
};
function rowOf(a: Ask): HTMLElement {
  const off = !!busy, r = el("div", { className: "nb-row" }), b = el("div", { className: "nb-acts" });
  r.dataset.ask = a.id;
  r.append(el("p", { textContent: question(a, when) }), el("small", { textContent: `${a.name ? "That is what it calls itself. " : ""}It has seen nothing yet.` }), ...a.hosts.filter((h) => away.get(h.host)).map((h) => el("small", { textContent: awayWords(away.get(h.host)!, h.name) })), b);
  const open = a.hosts.filter((h) => !h.over), lock = () => button("No, lock it out", () => void no(a), { cls: "nb-no", off, slow: a.id });
  if (!open.length) { r.insertBefore(el("small", { textContent: overWords(a.hosts[0]!.over!) }), b); b.append(lock()); }
  else if (typing?.id === a.id) {
    const box = el("input", { type: "text", autocomplete: "off", spellcheck: false, maxLength: 40, disabled: off });
    box.setAttribute("aria-label", "The code the new browser shows");
    const go = () => {
      if (!box.value.trim()) return;
      const t = typedCode(box.value);
      // (not a whole code: nobody's try)
      if (t) void yes(a, t); else { typing = { id: a.id, bad: `The code has ${CODE_LENGTH} characters, in three groups of four.` }; draw(); }
    };
    box.onkeydown = (e) => { if (e.isComposing) return; if (e.key === "Enter") { e.preventDefault(); go(); } if (e.key === "Escape") { e.stopPropagation(); typing = null; draw(); } };
    r.insertBefore(el("label", { className: "nb-type" }, el("span", { textContent: `The code it shows${a.hosts.length > 1 ? ` for ${open.map((h) => h.name).join(" or ")}` : ""}:` }), box), b);
    r.insertBefore(el("small", { textContent: "Type it from the screen of the device in front of you. Never from a message or a call." }), b);
    if (typing.bad) r.insertBefore(el("p", { className: "nb-bad", textContent: typing.bad }), b);
    b.append(lock(), button("Let it in", go, { off }), button("Cancel", () => { typing = null; draw(); }, { off }));
  } else b.append(lock(), button("It's me", () => { typing = { id: a.id, bad: "" }; draw(); bar?.querySelector("input")?.focus(); }, { off, slow: a.id }));
  return r;
}
function outRow(id: string, n: { name: string; at: Out[] }): HTMLElement {
  const its = n.at.map((o) => outWords(o, commandFor("remove", o.code))), r = el("div", { className: "nb-row" });
  r.dataset.out = id;
  r.append(el("p", { textContent: n.name || "The new browser" }), ...its.map((w) => el("p", { className: w.bad ? "nb-bad" : "", textContent: w.text })), el("div", { className: "nb-acts" }, button("Close", () => { outs.delete(id); draw(); })));
  return r;
}
/** This browser itself waits, at these hosts. */
function heldRows(): HTMLElement[] {
  // (the person's No came while it waited: said till it's put away)
  const out = allLinks().filter(isOut).map((L) => el("div", { className: "nb-row" }, el("p", { textContent: lockedOut(L.record.name) }), el("div", { className: "nb-acts" }, button("Close", () => { putAway.add(L); draw(); }))));
  return [...out, ...allLinks().filter((L) => L.held).map((L) => {
    const h = L.held!, key = metAs.get(h.client)?.channel, code = key ? browserCode(L.record.id, key) : "", r = el("div", { className: "nb-row" });
    r.dataset.held = L.record.id;
    if (h.over) {
      r.append(el("p", { textContent: overHere(h.over, L.record.name) }));
      if (h.no) r.append(el("p", { className: "nb-bad", textContent: h.no }));
      if (mayAskAgain(h.over)) r.append(el("div", { className: "nb-acts" }, button("Ask again", () => void askAgain(L), { off: asking.has(L.record.id) })));
      else if (h.over === "asked") r.append(el("pre", { textContent: code ? commandFor("yes", code) : "" }));
      return r;
    }
    r.append(el("p", { textContent: `${L.record.name} shows nothing here until you say that this browser is yours.` }), el("p", { className: "nb-code", textContent: code }));
    r.append(el("small", { textContent: h.others ? "Open Sagebrush on another browser of yours and type this code there. Or type this on that computer:" : "Type this on that computer:" }), el("pre", { textContent: code ? commandFor("yes", code) : "" }), el("small", { textContent: "Never read the code to anybody." }));
    return r;
  })];
}
const putAway = new WeakSet<HostLink>(), isOut = (L: HostLink) => !!L.lockedOut && !L.held && !L.dropped && !putAway.has(L);
/** A new request, by the person's press alone. */
async function askAgain(L: HostLink) {
  const h = L.held, id = L.record.id;
  if (!h || asking.has(id)) return;
  asking.add(id); draw();
  try { const r = await h.client.call("device.ask", {});
    if (L.held !== h) return;
    // (refused, as too many wait there now: in the host's words, and it may be tried later)
    h.no = r.result ? undefined : typeof r.error?.message === "string" ? r.error.message.replace(/\p{C}/gu, " ").trim().slice(0, 200) : `${L.record.name} didn't answer.`;
    if (r.result) h.over = readOver((r.result as { over?: unknown }).over);
  } finally { asking.delete(id); draw(); }
}
const asking = new Set<string>();

function draw() {
  // (a host forgotten, or one that can't be asked now: what it said last isn't pressed on)
  for (const id of lists.keys()) if (!linkAt(id)) { lists.delete(id); away.delete(id); }
  const at = [...lists].map(([host, devices]) => { const L = linkAt(host)!; return { host, name: L.record.name, on: !!L.client, devices }; });
  const waits = new Set(due().map((d) => `${d.host} ${d.key}`));
  const asks = asksOf(at).map((a) => ({ ...a, hosts: a.hosts.filter((h) => !waits.has(`${h.host} ${h.key}`)) })).filter((a) => a.hosts.length);
  const held = allLinks().filter((L) => L.held).map((L) => [L.record.id, L.record.name, L.held!.others, L.held!.over, L.held!.no, asking.has(L.record.id)]);
  const shut = allLinks().filter(isOut).map((L) => [L.record.id, L.record.name]);
  const now = JSON.stringify([shut, asks, [...away], [...outs], typing, busy, wrong, held]);
  if (now === drawn) return;
  drawn = now;
  for (const a of asks) if (!since.has(a.id)) since.set(a.id, performance.now());
  if (!asks.length && !outs.size && !held.length && !shut.length && !wrong) { bar?.remove(); bar = null; return; }
  if (!bar) { bar = el("div", { id: "new-browser" }); bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "New browsers"); bar.setAttribute("aria-live", "assertive"); style(); document.body.prepend(bar); }
  const typed = bar.querySelector("input"), text = typed?.value ?? "", on = !!typed && document.activeElement === typed;
  bar.classList.toggle("nb-calm", !asks.length && ![...outs.values()].some((n) => n.at.some((o) => o.is !== "out")) && !wrong);
  bar.replaceChildren(...(wrong ? [el("div", { className: "nb-row" }, el("p", { className: "nb-bad", textContent: wrong }), el("div", { className: "nb-acts" }, button("Close", () => { wrong = ""; draw(); })))] : []),
    ...asks.slice(0, ROWS).map(rowOf), ...(asks.length > ROWS ? [el("div", { className: "nb-row" }, el("p", { textContent: `${asks.length - ROWS} more ask to come in.` }))] : []), ...[...outs].map(([id, n]) => outRow(id, n)), ...heldRows());
  // (drawn anew under the person's typing: it goes on)
  const box = bar.querySelector("input");
  if (box && typed) box.value = text;
  if (box && on) box.focus();
}
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  document.head.append(el("style", { textContent: `
  #new-browser { position: fixed; z-index: 2000; top: 0; left: 0; right: 0; max-height: 70vh; overflow: auto; background: var(--card); color: var(--ink); border-bottom: 3px solid var(--accent); box-shadow: 0 8px 24px rgba(0, 0, 0, .22); }
  #new-browser.nb-calm { border-bottom-color: var(--accent2); }
  #new-browser .nb-row { max-width: 760px; margin: 0 auto; padding: 12px 16px; } #new-browser .nb-row + .nb-row { border-top: 1px solid var(--line); }
  #new-browser p { margin: 0 0 4px; font-size: 15px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; } #new-browser small { display: block; color: var(--muted); font-size: 13px; line-height: 1.4; }
  #new-browser .nb-bad { color: light-dark(#b3261e, #ff8a80); } #new-browser .nb-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  #new-browser button { font: inherit; font-size: 14px; min-height: 36px; padding: 4px 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; cursor: pointer; } #new-browser button:disabled { opacity: .55; }
  #new-browser .nb-no { background: #b3261e; border-color: #b3261e; color: #fff; font-weight: 600; } #new-browser button:focus-visible { outline: 2px solid var(--accent2); outline-offset: 2px; }
  #new-browser .nb-type { display: block; margin-top: 8px; font-size: 14px; } #new-browser input { display: block; margin-top: 4px; font: 16px ui-monospace, monospace; letter-spacing: .08em; text-transform: uppercase; width: 14em; max-width: 100%; box-sizing: border-box; padding: 6px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; }
  #new-browser .nb-code { font: 600 22px/1.5 ui-monospace, monospace; letter-spacing: .06em; } #new-browser pre { margin: 4px 0; font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
  @media (pointer: coarse) { #new-browser button { min-height: 44px; } }` }));
}

if (uiNext()) queueMicrotask(() => {
  const heard = (L: HostLink) => (method: string) => { if (/^device\.(added|answered|removed|left|over|asks|turnedAway)$/.test(method)) void look(L).catch(() => {}); };
  const ears = new WeakMap<HostLink, (m: string) => void>();
  openings.add((L) => { let f = ears.get(L); if (!f) ears.set(L, (f = heard(L))); L.notify.add(f); void look(L).catch(() => {}); draw(); });
  onTried.add(draw); drops.add((L) => { lists.delete(L.record.id); draw(); });
  // (another tab of this browser confirmed one)
  addEventListener("storage", (e) => { if (e.key === NEW_BROWSER_DUE || e.key === null) draw(); });
});
