// A dialog's elements, for views that only show what they are given.
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
export const button = (text: string, run: (b: HTMLButtonElement) => unknown, primary = false) => { const b = el("button", { type: "button", textContent: text, className: primary ? "primary" : "" }); b.onclick = () => void run(b); return b; };
