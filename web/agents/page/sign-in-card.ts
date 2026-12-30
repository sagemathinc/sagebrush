// A sign-in's link and the field for its code, above the terminal it runs in on the person's host (host-term.ts). The link is
// read from what the program prints; what's pasted is typed to that program, as if in the terminal, and kept nowhere here.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** The site a program's own sign-in sends the person to for a code: a link anywhere else gets no button (signInLink). */
export const CODE_SITES: Record<string, RegExp> = { claude: /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/ };
/** The link in what a sign-in has printed so far, once it asks for the code; undefined: none yet, or none that is surely whole. */
export function signInLink(out: string, sites: RegExp): string | undefined {
  const asks = out.search(/paste (the )?code|prompted/i);
  if (asks < 0) return;
  const before = out.slice(0, asks), good = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password && !x.port && sites.test(x.hostname) ? x.href : undefined; } catch { return undefined; } };
  // (as the program marks it: whole, however narrow the terminal is)
  const marked = [...before.matchAll(/\x1b\]8;[^;\x07\x1b]*;(https:[^\x07\x1b]+)(?:\x07|\x1b\\)/g)].map((m) => good(m[1])).findLast((u) => u);
  if (marked) return marked;
  const plain = before.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g, "");
  // (broken over lines by the program itself, its next line goes on without a space: which part is the link's isn't known)
  return [...plain.matchAll(/https:\/\/[^\s\x00-\x1f]+(?=\s)(?!\r?\n[^\s]+[ \t]*(?:\r?\n|$))/g)].map((m) => good(m[0])).findLast((u) => u);
}
/** what such a code is made of: nothing in it is a key or a second line */
const MAY_BE_CODE = /^[\w.~#%+=/-]{10,1000}$/;
/** Above a sign-in's terminal: its link as a button, and one field for the code that site shows. The code goes to `give` and is
 *  let go of here: it's in no storage, draft, log or message. `give`: why it couldn't go now, or "" once it has. */
export function signInCard(agent: string, give: (code: string) => string) {
  const link = el("a", { className: "ht-go", target: "_blank", rel: "noopener noreferrer" });
  const field = el("input", { type: "text", autocomplete: "off", spellcheck: false, placeholder: "2. Paste the code here", enterKeyHint: "send" }), send = el("button", { type: "button", className: "ht-give", textContent: "Send" });
  const words = el("p", { className: "ht-hint" });
  field.setAttribute("aria-label", "The code from that page"); field.setAttribute("autocapitalize", "off"); field.setAttribute("autocorrect", "off"); words.setAttribute("role", "status");
  const box = el("div", { className: "ht-signin", hidden: true }, link, el("div", { className: "ht-code" }, field, send), words);
  let site = "";
  const go = () => {
    const code = field.value.trim();
    if (!code || field.disabled) return;
    if (!MAY_BE_CODE.test(code)) { words.textContent = `That doesn't look like the code from ${site}. Copy all of it there.`; return; }
    const why = give(code);
    if (why) { words.textContent = why; return; }
    field.value = ""; field.disabled = send.disabled = true; words.textContent = "Signing in…";
  };
  send.onclick = go;
  field.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } };
  // (back from that page, the code can be pasted at once)
  link.onclick = () => { setTimeout(() => field.focus({ preventScroll: true })); };
  return {
    box,
    /** The link is there: said, and a code can be given. */
    ready(url: string) {
      site = new URL(url).hostname;
      link.href = url; link.textContent = `1. Open ${site}`;
      words.textContent = `Sign in to ${agent} there, and copy the code it shows.`;
      box.hidden = false;
      // (on a phone the terminal's keyboard would lie over it)
      if (matchMedia("(pointer: coarse)").matches && box.parentElement?.contains(document.activeElement)) link.focus({ preventScroll: true });
    },
    /** Gone, with what was in it. */
    clear() { box.hidden = true; field.value = ""; field.disabled = send.disabled = false; link.removeAttribute("href"); words.textContent = ""; },
    /** What was given didn't get there: another can be. */
    open() { if (field.disabled) { field.disabled = send.disabled = false; words.textContent = ""; } },
  };
}
