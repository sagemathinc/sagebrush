// What the person has to say yes to before code they ran can run on one of their hosts (a program to install there, or
// that it can't run there at all), asked in the middle of the screen while it waits.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
let asks = 0;

/** What yes does, told how far it is (0 to 1); `going`: whether it's still wanted. */
export type Going = (far: (part: number) => void, going: () => boolean) => Promise<void>;
export type Asked = { /** true once what yes does is done */ answer: Promise<boolean>; close(): void };
/** `go`: what yes does (null: there's no yes); `here`: they'd rather run it in this browser. */
export function askInMiddle({ title, text, yes, go, here: runHere }: { title: string; text: string; yes: string; go: Going | null; here(): void }): Asked {
  const d = el("dialog", "nb-ask"), h = el("h3", "", title), p = el("p", "", text), bar = document.createElement("progress"), row = el("div", "row");
  h.id = `nb-ask-${++asks}`; d.setAttribute("aria-labelledby", h.id);
  bar.max = 1; bar.style.visibility = "hidden"; bar.setAttribute("aria-label", title);
  const button = (label: string, cls: string, run: () => void) => { const b = Object.assign(el("button", cls, label), { type: "button", onclick: run }); row.append(b); return b; };
  d.append(h, p, ...(go ? [bar] : []), row);
  document.body.append(d);
  const answer = new Promise<boolean>((settle) => {
    let done = false;
    const over = (v: boolean) => { if (done) return; done = true; settle(v); d.close(); };
    d.addEventListener("close", () => { over(false); d.remove(); }, { once: true });
    button("Cancel", "", () => over(false));
    const here = button("Run in this browser", "", () => { over(false); runHere(); });
    const main = go && button(yes, "primary", () => {
      main!.disabled = here.disabled = true;
      bar.value = 0; bar.style.visibility = "visible"; p.textContent = "Installing…";
      go((part) => { bar.value = part; }, () => !done).then(() => over(true), (e) => {
        if (done) return;
        bar.style.visibility = "hidden"; p.textContent = `It wasn't installed: ${String((e as Error)?.message ?? e).slice(0, 300)}`;
        main!.textContent = "Try again"; main!.disabled = here.disabled = false; main!.focus();
      });
    });
    d.showModal();
    (main ?? here).focus();
  });
  return { answer, close: () => d.close() };
}
