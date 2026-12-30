// A sign-in's link and the field for its code, above the terminal it runs in on the person's host (host-term.ts). The link is
// read from what the program prints; what's pasted is typed to that program, as if in the terminal, and kept nowhere here.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** The site a program's own sign-in sends the person to for a code: a link anywhere else gets no button (signInLink). */
export const CODE_SITES = { claude: /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/, codex: /(^|\.)(openai\.com|chatgpt\.com)$/ };
const good = (u: string, sites: RegExp) => { try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password && !x.port && sites.test(x.hostname) ? x.href : undefined; } catch { return undefined; } };
const plainOf = (out: string) => out.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g, "");
/** The last such link in `plain`. (Broken over lines by the program itself, its next line goes on without a space: which part is
 *  the link's isn't known.) */
const linkIn = (plain: string, sites: RegExp) => [...plain.matchAll(/https:\/\/[^\s\x00-\x1f]+(?=\s)(?!\r?\n[^\s]+[ \t]*(?:\r?\n|$))/g)].map((m) => good(m[0], sites)).findLast((u) => u) ?? null;
/** The link in what a sign-in has printed, once it asks for the code. undefined: it hasn't asked yet; null: it has, and there is no
 *  link that is surely whole. Either way nothing after the question counts, so once it has asked its text needn't be kept. */
export function signInLink(out: string, sites: RegExp): string | null | undefined {
  const asks = out.search(/paste (the )?code|prompted/i);
  if (asks < 0) return;
  const before = out.slice(0, asks);
  // (as the program marks it: whole, however narrow the terminal is)
  const marked = [...before.matchAll(/\x1b\]8;[^;\x07\x1b]*;(https:[^\x07\x1b]+)(?:\x07|\x1b\\)/g)].map((m) => good(m[1], sites)).findLast((u) => u);
  return marked ?? linkIn(plainOf(before), sites);
}
/** The other way round (Codex): the program shows a code, to be entered at its link. undefined: it hasn't shown one yet; null: it
 *  has, and there is no link that is surely whole. */
export function deviceCode(out: string, sites: RegExp): { url: string; code: string } | null | undefined {
  const plain = plainOf(out), m = /one-time code[^\n]*\n\s*([A-Z0-9]{3,8}(?:-[A-Z0-9]{3,8}){1,3})\s/.exec(plain);
  if (!m) return;
  const url = linkIn(plain.slice(0, m.index), sites);
  return url ? { url, code: m[1] } : null;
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
/** What stands above a sign-in's terminal. */
export type SignInCard = {
  box: HTMLElement;
  /** All it has printed so far; true: nothing more of it is needed, and its text is let go of. */
  read(out: string): boolean;
  /** Gone, with what was in it. */
  clear(): void;
  /** What was given didn't get there: another can be. */
  open(): void;
  /** The program asks again. */
  again(how: "again" | "new link"): void;
};
const goLink = () => el("a", { className: "ht-go", target: "_blank", rel: "noopener noreferrer" });
// (on a phone the terminal's keyboard would lie over it)
const keysAway = (box: HTMLElement, to: HTMLElement) => { if (matchMedia("(pointer: coarse)").matches && box.parentElement?.contains(document.activeElement)) to.focus({ preventScroll: true }); };
/** The card for this program's sign-in, or null where it has none. */
export const cardFor = (agent: string, give: (code: string) => string): SignInCard | null => (agent === "claude" ? signInCard("Claude Code", give) : agent === "codex" ? deviceCard("Codex") : null);
const COPY = "1. Copy the code";
/** Codex's: its code, with a button that copies it, and its link. That it's signed in the program finds by itself. */
function deviceCard(agent: string): SignInCard {
  const code = el("code", { className: "ht-show" }), copy = el("button", { type: "button", className: "ht-give" }), link = goLink(), words = el("p", { className: "ht-hint" });
  words.setAttribute("role", "status");
  const box = el("div", { className: "ht-signin", hidden: true }, el("div", { className: "ht-code" }, code, copy), link,
    // (always there, whatever the words below it say)
    el("p", { className: "ht-hint ht-care", textContent: "Enter it only if you started this sign-in yourself just now, and give it to nobody." }), words);
  let hint = "";
  copy.onclick = async () => {
    copy.textContent = COPY; words.textContent = hint;
    // (no clipboard at all where the page isn't on https)
    try { await navigator.clipboard.writeText(code.textContent!); copy.textContent = "Copied"; }
    catch { getSelection()?.selectAllChildren(code); words.textContent = "This browser didn't allow copying: the code is selected, copy it from here."; }
  };
  return {
    box,
    read(out) {
      const its = deviceCode(out, CODE_SITES.codex);
      if (its) {
        const site = new URL(its.url).hostname;
        code.textContent = its.code; copy.textContent = COPY;
        link.href = its.url; link.textContent = `2. Open ${site}`;
        words.textContent = hint = `Sign in there and enter this code: ${agent} here then goes on by itself. If the code is refused, turn on device code sign-in in ChatGPT's settings, and try again.`;
        box.hidden = false;
        keysAway(box, copy);
      }
      return its !== undefined;
    },
    clear() { box.hidden = true; code.textContent = words.textContent = ""; link.removeAttribute("href"); },
    open() {}, again() {},
  };
}
/** how long a program may take over a code before another can be given */
const SLOW_MS = 20_000;
/** what such a code is made of: nothing in it is a key or a second line */
const MAY_BE_CODE = /^[\w.~#%+=/-]{10,1000}$/;
/** Above a sign-in's terminal: its link as a button, and one field for the code that site shows. The code goes to `give` and is
 *  let go of here: the page puts it in no storage, draft, log or message. If the program prints it, its terminal shows it. `give`: why it couldn't go now, or "" once it has. */
function signInCard(agent: string, give: (code: string) => string): SignInCard {
  const link = goLink();
  const field = el("input", { type: "text", autocomplete: "off", spellcheck: false, placeholder: "2. Paste the code here", enterKeyHint: "send" }), send = el("button", { type: "button", className: "ht-give", textContent: "Send" });
  const words = el("p", { className: "ht-hint" });
  field.setAttribute("aria-label", "The code from that page"); field.setAttribute("autocapitalize", "off"); field.setAttribute("autocorrect", "off"); words.setAttribute("role", "status");
  const box = el("div", { className: "ht-signin", hidden: true }, link, el("div", { className: "ht-code" }, field, send), words);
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
    // (it has asked for the code, and its link is there: said, and a code can be given)
    read(out) {
      const url = signInLink(out, CODE_SITES.claude);
      if (!url) return url === null;
      site = new URL(url).hostname;
      link.href = url; link.textContent = `1. Open ${site}`;
      words.textContent = `Sign in to ${agent} there, and copy the code it shows.`;
      box.hidden = false;
      keysAway(box, link);
      return true;
    },
    clear() { clearTimeout(slow); box.hidden = true; field.value = ""; field.disabled = send.disabled = false; link.removeAttribute("href"); link.hidden = false; words.textContent = ""; },
    open() { if (field.disabled) open(""); },
    // (with a link of its own since, the button's is an old one: it's gone, and the terminal has the new)
    again(how) {
      link.hidden ||= how === "new link";
      open(link.hidden ? "It asks for a code again. There is a new link in the terminal below: open it, and paste the code from there." : `It asks for a code again. Copy all of it from ${site}, and paste it again.`);
    },
  };
}
