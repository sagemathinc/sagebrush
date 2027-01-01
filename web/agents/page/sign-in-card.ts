// A sign-in's link and the field for its code, above the terminal it runs in on the person's host (host-term.ts). The link is
// read from what the program prints; what's pasted is typed to that program, as if in the terminal, and kept nowhere here.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** The site a program's own sign-in sends the person to for a code: a link anywhere else gets no button (signInLink). */
export const CODE_SITES: Record<string, RegExp> = { claude: /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/ };
/** The link in what a sign-in has printed, once it asks for the code. undefined: it hasn't asked yet; null: it has, and there is no
 *  link that is surely whole. Either way nothing after the question counts, so once it has asked its text needn't be kept. */
export function signInLink(out: string, sites: RegExp): string | null | undefined {
  const asks = out.search(/paste (the )?code|prompted/i);
  if (asks < 0) return;
  const before = out.slice(0, asks), good = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password && !x.port && sites.test(x.hostname) ? x.href : undefined; } catch { return undefined; } };
  // (as the program marks it: whole, however narrow the terminal is)
  const marked = [...before.matchAll(/\x1b\]8;[^;\x07\x1b]*;(https:[^\x07\x1b]+)(?:\x07|\x1b\\)/g)].map((m) => good(m[1])).findLast((u) => u);
  if (marked) return marked;
  const plain = before.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g, "");
  // (broken over lines by the program itself, its next line goes on without a space: which part is the link's isn't known)
  return [...plain.matchAll(/https:\/\/[^\s\x00-\x1f]+(?=\s)(?!\r?\n[^\s]+[ \t]*(?:\r?\n|$))/g)].map((m) => good(m[0])).findLast((u) => u) ?? null;
}
/** Whether the program asks for a code again, after one it was given. Of what it prints then, nothing is kept: it may show the
 *  code itself. Only how far each of these words has come is known, from the line after the code's own on; "new link": it has
 *  printed another link before it asked. */
export function asksAgain(): (b: Uint8Array) => "" | "again" | "new link" {
  const words = ["paste code", "paste the code", "prompted", "https://"], at = words.map(() => 0);
  let line = false, link = false;
  return (b) => {
    for (const x of b) {
      if (!line) { line = x === 10; continue; }
      const c = String.fromCharCode(x).toLowerCase();
      for (const [i, w] of words.entries()) {
        at[i] = c === w[at[i]] ? at[i] + 1 : c === w[0] ? 1 : 0;
        if (at[i] < w.length) continue;
        at[i] = 0;
        if (w === "https://") link = true; else return link ? "new link" : "again";
      }
    }
    return "";
  };
}
/** how long a program may take over a code before another can be given */
const SLOW_MS = 20_000;
/** what such a code is made of: nothing in it is a key or a second line */
const MAY_BE_CODE = /^[\w.~#%+=/-]{10,1000}$/;
/** Other ways to sign in than the one under way: each a button, and what a press does. */
export type OtherWays = { ways: { way: string; label: string }[]; go: (way: string) => void };
/** Above a sign-in's terminal: its link as a button, and one field for the code that site shows. The code goes to `give` and is
 *  let go of here: the page puts it in no storage, draft, log or message. If the program prints it, its terminal shows it. `give`: why it couldn't go now, or "" once it has. */
export function signInCard(agent: string, give: (code: string) => string) {
  const link = el("a", { className: "ht-go", target: "_blank", rel: "noopener noreferrer" });
  const field = el("input", { type: "text", autocomplete: "off", spellcheck: false, placeholder: "2. Paste the code here", enterKeyHint: "send" }), send = el("button", { type: "button", className: "ht-give", textContent: "Send" });
  const words = el("p", { className: "ht-hint" });
  field.setAttribute("aria-label", "The code from that page"); field.setAttribute("autocapitalize", "off"); field.setAttribute("autocorrect", "off"); words.setAttribute("role", "status");
  const others = el("p", { className: "ht-ways", hidden: true });
  const box = el("div", { className: "ht-signin", hidden: true }, link, el("div", { className: "ht-code" }, field, send), words, others);
  let site = "", slow: ReturnType<typeof setTimeout> | undefined;
  const open = (say: string) => {
    clearTimeout(slow);
    words.textContent = say;
    if (!field.disabled) return;
    field.disabled = send.disabled = false;
    // (it was typed there: the next one is too, unless the person has gone elsewhere)
    if (!document.activeElement || document.activeElement === document.body) field.focus({ preventScroll: true });
  };
  const go = () => {
    const code = field.value.trim();
    if (!code || field.disabled) return;
    if (!MAY_BE_CODE.test(code)) { words.textContent = `That doesn't look like the code from ${site}. Copy all of it there.`; return; }
    const why = give(code);
    if (why) { words.textContent = why; return; }
    field.value = ""; field.disabled = send.disabled = true; words.textContent = "Signing in…";
    slow = setTimeout(() => open("No answer yet. If the code was mistyped or old, paste it again."), SLOW_MS);
  };
  send.onclick = go;
  field.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } };
  // (back from that page, the code can be pasted at once)
  link.onclick = () => { setTimeout(() => field.focus({ preventScroll: true })); };
  return {
    box,
    /** The link is there: said, and a code can be given. */
    ready(url: string, other?: OtherWays) {
      others.hidden = !other?.ways.length;
      others.replaceChildren(...(other?.ways.length ? ["Or sign in with: ", ...other.ways.flatMap((w, i) => [...(i ? [" "] : []), el("button", { type: "button", className: "ht-way", textContent: w.label, onclick: () => other.go(w.way) })])] : []));
      site = new URL(url).hostname;
      link.href = url; link.textContent = `1. Open ${site}`;
      words.textContent = `Sign in to ${agent} there, and copy the code it shows.`;
      box.hidden = false;
      // (on a phone the terminal's keyboard would lie over it)
      if (matchMedia("(pointer: coarse)").matches && box.parentElement?.contains(document.activeElement)) link.focus({ preventScroll: true });
    },
    /** Gone, with what was in it. */
    clear() { clearTimeout(slow); box.hidden = true; field.value = ""; field.disabled = send.disabled = false; link.removeAttribute("href"); link.hidden = false; words.textContent = ""; },
    /** What was given didn't get there: another can be. */
    open() { if (field.disabled) open(""); },
    /** The program asks again. With a link of its own since, the button's is an old one: it's gone, and the terminal has the new. */
    again(how: "again" | "new link") {
      link.hidden ||= how === "new link";
      open(link.hidden ? "It asks for a code again. There is a new link in the terminal below: open it, and paste the code from there." : `It asks for a code again. Copy all of it from ${site}, and paste it again.`);
    },
  };
}
