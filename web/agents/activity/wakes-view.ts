// The picture of what woke a computer's agents in the last 24 hours (Activity, view.ts): a lane for each agent, a small mark
// for each wake in the colour of its cause, the busiest first. When and why is said where the pointer is, on a tap, and
// with the arrow keys. And the person's way to have one agent look through it all: they choose the chat, read what it gets,
// and find the message in that chat's box; nothing goes to any agent before they press Send there.
import type { Host } from "./data";
import { auditText, type Ends, LAST, CAUSES, colWords, COLUMNS, dayOf, dayWords, type Day, endsOf, hoursOf, type Lane, type Mark, promptFor, totals, whyOf } from "./wakes";
import { cut, el, type Kid, plural, type Props, whole } from "../window/window";
import type { Answer } from "../window/computers";

const MOST = 20, TALL = 22, MARK = 4.4, NEAR = 12;
/** how many agents' last words are fetched; how many of their last events are read for it, so many at a time, until enough turns ended in them (endsIn) */
const ENDS = 20, EVENTS = 400, READ = 4000;
export type WakesOptions = {
  draw: () => void;
  button: (label: string, key: string, run: () => unknown, cls?: string, props?: Props) => HTMLButtonElement;
  titleOf: (host: string, chat: string) => string;
  /** a chat's own list, opened; what else is known of what can wake it, for its name's title */
  open: (host: string, chat: string) => void;
  about: (h: Host, chat: string) => string;
  /** a computer's chats, for the one that is asked */
  chats: (host: string) => { id: string; title: string }[];
  call: <T>(host: string, method: string, params: unknown) => Promise<Answer<T>>;
  /** the message with its file, in that chat's box (""; a new one's) */
  write: (host: string, chat: string, prompt: string, text: string) => void;
};
const svg = (tag: string, a: Record<string, string>) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };

export function wakesPicture(o: WakesOptions) {
  /** the mark looked at; the computers whose every agent is shown */
  let at: { host: string; chat: string; col: number } | null = null;
  const all = new Set<string>();
  let asking: { host: string; chat: string; text: string | null; shown: boolean } | null = null;

  // (its place is of the window's width then)
  addEventListener("resize", () => { at = null; for (const x of document.querySelectorAll(".win .wk-tip, .win .wk-at")) x.remove(); });

  function lane(h: Host, d: Day, l: Lane, max: number, hours: ReturnType<typeof hoursOf>): HTMLElement {
    const s = svg("svg", { viewBox: `0 0 ${COLUMNS} ${TALL}`, preserveAspectRatio: "none", "aria-hidden": "true" }), paths = new Map<string, string>();
    s.append(svg("path", { class: "wk-grid", d: hours.map((x) => `M${x.col} 0V${TALL}`).join("") }));
    for (const m of l.marks) {
      let y = TALL;
      const box = (cause: string, tall: number) => { paths.set(cause, `${paths.get(cause) ?? ""}M${m.col + 0.1} ${y.toFixed(2)}h.8v-${tall.toFixed(2)}h-.8z`); };
      // (each wake a mark of its own while there's room for it. Where a quarter of an hour had more than that, columns, tall
      //  by the root of how many: beside one agent's hundred, another's one is still seen. How many is said at the pointer)
      if (max * MARK <= TALL) { for (const [cause, n] of m.by) for (let i = 0; i < n; i++) { box(cause, MARK - 0.8); y -= MARK; } }
      else { const whole = Math.max(MARK - 0.8, TALL * Math.sqrt(m.n / max)); for (const [cause, n] of m.by) { const tall = (whole * n) / m.n; box(cause, tall); y -= tall; } }
    }
    for (const [cause, path] of paths) s.append(svg("path", { class: `wk-${cause}`, d: path }));
    const e = el("div", "wk-lane", { role: "img", tabIndex: 0, "data-key": `lane ${h.id}/${l.chat}`, "aria-label": `${o.titleOf(h.id, l.chat)}: ${plural(l.n, "wake")} in 24 hours${d.whole ? `, ${totals([l]).map(([c, n]) => `${n} by ${CAUSES[c][0]}`).join(", ")}. The arrow keys go through them` : ""}` });
    e.append(s);
    const show = (m: Mark | undefined) => { at = m ? { host: h.id, chat: l.chat, col: m.col } : null; tell(e, h, d, l, m); };
    const near = (ev: PointerEvent) => {
      const r = e.getBoundingClientRect(), x = ev.clientX - r.left, off = (m: Mark) => Math.abs(((m.col + 0.5) / COLUMNS) * r.width - x);
      const m = l.marks.length ? l.marks.reduce((a, b) => (off(b) < off(a) ? b : a)) : undefined;
      return m && off(m) <= NEAR ? m : undefined;
    };
    e.onpointermove = (ev) => { const m = near(ev); if (m?.col !== at?.col || at?.chat !== l.chat || at?.host !== h.id) show(m); };
    e.onpointerdown = (ev) => show(near(ev));
    e.onpointerleave = (ev) => { if (ev.pointerType === "mouse") show(undefined); };
    // (left, not only taken off the page as the lists come anew; another lane, just tapped, keeps its words)
    e.onblur = () => { setTimeout(() => { if (e.isConnected && document.activeElement !== e && at?.host === h.id && at.chat === l.chat) show(undefined); }); };
    e.onkeydown = (ev) => {
      const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0, i = l.marks.findIndex((m) => at?.chat === l.chat && at.host === h.id && m.col === at.col);
      if (!step || !l.marks.length) return;
      ev.preventDefault();
      show(l.marks[i < 0 ? (step > 0 ? 0 : l.marks.length - 1) : Math.max(0, Math.min(l.marks.length - 1, i + step))]);
    };
    // (drawn anew under the pointer: what was said stays)
    if (at?.host === h.id && at.chat === l.chat) { const m = l.marks.find((x) => x.col === at!.col); requestAnimationFrame(() => { if (e.isConnected && at?.host === h.id && at.chat === l.chat) show(m); }); }
    return e;
  }
  /** When and why, over the picture beside the mark. */
  function tell(e: HTMLElement, h: Host, d: Day, l: Lane, m: Mark | undefined) {
    const box = e.closest<HTMLElement>(".wk")!;
    for (const x of box.querySelectorAll(".wk-tip, .wk-at")) x.remove();
    if (!m) return;
    const left = ((m.col + 0.5) / COLUMNS) * e.offsetWidth, why = whyOf(h, m);
    e.append(el("i", "wk-at", { style: `left:${left}px` }));
    const tip = el("div", "wk-tip", { role: "status" }, el("b", "", {}, d.whole ? plural(m.n, "wake") : "The last one"), ` ${colWords(d, m.col)}`, ...why.lines.map((x) => el("div", "", {}, x)));
    box.append(tip);
    const b = box.getBoundingClientRect(), r = e.getBoundingClientRect();
    Object.assign(tip.style, { left: `${Math.max(0, Math.min(r.left - b.left + left - tip.offsetWidth / 2, box.clientWidth - tip.offsetWidth))}px`, top: `${r.bottom - b.top + 4}px` });
  }
  /** The sentence, what the colours are, and the lanes. */
  function picture(h: Host): Kid[] {
    const d = dayOf(h), hours = hoursOf(d), every = all.has(h.id), many = d.lanes.length > MOST, lanes = many && !every ? d.lanes.slice(0, MOST) : d.lanes, rest = d.lanes.slice(MOST);
    if (!d.lanes.length) return [el("p", "wk-say", {}, dayWords(d))];
    const max = Math.max(...d.lanes.flatMap((l) => l.marks.map((m) => m.n)), 1);
    return [
      el("p", "wk-say", {}, dayWords(d)),
      el("div", "wk", { role: "group", "aria-label": `The last 24 hours on ${h.name}` },
        el("div", "wk-key", {}, ...totals(d.lanes).map(([c, n]) => el("span", "", {}, el("i", `wk-sw wk-${c}`, { "aria-hidden": "true" }), CAUSES[c][0], d.whole && el("b", "", {}, n.toLocaleString("en"))))),
        ...lanes.flatMap((l) => [
          o.button(o.titleOf(h.id, l.chat), `chat ${h.id}/${l.chat}`, () => o.open(h.id, l.chat), "wk-name", { title: [o.titleOf(h.id, l.chat), o.about(h, l.chat)].filter(Boolean).join(": ") }),
          lane(h, d, l, max, hours), el("span", "wk-n", {}, l.n.toLocaleString("en"))]),
        el("div", "wk-hours", { "aria-hidden": "true" }, ...hours.map((x) => el("span", "", { style: `left:${(x.col / COLUMNS) * 100}%` }, x.words)), el("span", "wk-now", {}, "now"))),
      many && o.button(every ? "Show fewer" : `${plural(rest.length, "more agent")}, ${plural(rest.reduce((n, l) => n + l.n, 0), "wake")}`, `lanes ${h.id}`, () => { if (every) all.delete(h.id); else all.add(h.id); o.draw(); }, "act-more-of", { "aria-expanded": String(every) }),
    ];
  }

  // ---- one agent asked to look through it
  type Events = (Parameters<typeof endsOf>[0][number] & { seq: number })[];
  /** How a chat's last turns ended; null: it couldn't be read. A long turn that runs may have written all of the last events:
   *  older ones are read until enough turns ended in them, and what is quoted of those is there from its beginning. */
  async function endsIn(host: string, chat: string): Promise<Ends | null> {
    const ask = async (after: number, max: number) => { const r = await o.call<{ events: Events; last: number }>(host, "chat.events", { conversation: chat, after, max }); return "ok" in r && Array.isArray(r.ok.events) && Number.isSafeInteger(r.ok.last) ? r.ok : null; };
    const end = await ask(2 ** 40, 1);
    if (!end) return null;
    let from = end.last, all: Events = [], got = endsOf(all, from === 0);
    while (from > 0 && end.last - from < READ && (got.ends.length < LAST || got.cut)) {
      const to = from, part: Events = [];
      from = Math.max(0, to - EVENTS);
      // (an answer may have fewer than were asked for, where they are long; one that goes no further isn't asked for again)
      for (let at = from; at < to; ) { const r = await ask(at, to - at); if (!r) return null; if (!r.events.length) break; const seq = r.events.at(-1)!.seq; if (!(seq > at)) return null; part.push(...r.events); at = seq; }
      all = [...part, ...all];
      got = endsOf(all, from === 0);
    }
    return { ends: got.ends, ...(from > 0 ? { since: end.last - from } : {}) };
  }
  async function begin(h: Host) {
    const mine = (asking = { host: h.id, chat: "", text: null as string | null, shown: false });
    o.draw();
    const ends = new Map<string, Ends | null>();
    await Promise.all(dayOf(h).lanes.slice(0, ENDS).map(async ({ chat }) => { ends.set(chat, await endsIn(h.id, chat).catch(() => null)); }));
    if (asking !== mine) return;
    mine.text = auditText(h, (chat) => o.titleOf(h.id, chat), ends);
    o.draw();
  }
  const askButton = (h: Host) => asking?.host !== h.id && o.button("Ask an agent to check", `check ${h.id}`, () => begin(h), "btn wk-ask", { title: "Choose an agent to look through what woke the others. You see the message before it goes" });
  function askBox(h: Host): Kid {
    const a = asking;
    if (a?.host !== h.id) return null;
    const pick = el("select", "", { "data-key": `check-who ${h.id}`, "aria-label": "Which agent looks through it" }, el("option", "", { value: "" }, "A new chat"), ...o.chats(h.id).map((c) => el("option", "", { value: c.id }, cut(c.title, 60))));
    pick.value = a.chat; if (pick.selectedIndex < 0) { pick.value = a.chat = ""; }
    pick.onchange = () => { a.chat = pick.value; };
    return el("div", "act-ask wk-check", {},
      el("div", "act-line", {}, el("span", "", {}, "Who looks through it?"), pick),
      el("p", "act-note", {}, `Its message box opens with a question you can change and a file of what woke them, with the last words of ${dayOf(h).lanes.length > ENDS ? `the busiest ${ENDS} agents` : "each agent"}. The file is saved on ${h.name} as the message is written, even if you never send it. Nothing goes to the agent before you press Send.`),
      a.shown && a.text !== null && el("pre", "win-code", { tabIndex: 0, "data-scroll": `check ${h.id}`, "aria-label": "All that it gets" }, ...whole([["", a.text]])),
      el("div", "act-acts", {},
        o.button(a.text === null ? "Gathering it…" : "Write the message", `check-go ${h.id}`, () => { const text = a.text!; asking = null; o.write(h.id, a.chat, promptFor(h.name), text); }, "btn", { disabled: a.text === null || !h.on }),
        o.button(a.shown ? "Hide what it gets" : "Read what it gets", `check-read ${h.id}`, () => { a.shown = !a.shown; o.draw(); }, "btn", { disabled: a.text === null, "aria-expanded": String(a.shown) }),
        o.button("Cancel", `check-no ${h.id}`, () => { asking = null; o.draw(); })));
  }
  return { picture, askButton, askBox, /** whether the picture says how many there were, all of them */ counted: (h: Host) => { const d = dayOf(h); return d.whole && d.n > 0; }, /** the computer said what each came from; one too old for that did count some */ whole: (h: Host) => dayOf(h).whole, dark: (h: Host) => { const d = dayOf(h); return !d.whole && !d.n && d.used > 0; }, /** the lanes' chats */ woken: (h: Host) => new Set(dayOf(h).lanes.map((l) => l.chat)), state: () => [[...all], asking && [asking.host, asking.shown, asking.text !== null], asking && o.chats(asking.host)], /** the names in the picture, for whether it's to be drawn anew */ names: (h: Host) => dayOf(h).lanes.map((l) => o.titleOf(h.id, l.chat)), closed() { at = null; asking = null; all.clear(); } };
}
