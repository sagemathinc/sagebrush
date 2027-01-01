/** What of a cell's files isn't saved, a line each; `read`: with an OK, for what is said till the person has read it. */
export function writtenBox(lines: string[], read?: () => void): HTMLElement {
  const box = document.createElement("div");
  box.className = "nb-written";
  box.setAttribute("role", "status");
  box.append(...lines.map((t) => { const d = document.createElement("div"); d.textContent = t; return d; }));
  if (read) box.append(Object.assign(document.createElement("button"), { type: "button", textContent: "OK", title: "Don't say this again", onclick: () => { box.remove(); read(); } }));
  return box;
}
/** The same of no cell that is there, put before `at`: once, however often it's found. */
export function writtenBefore(at: Element, lines: string[], read: () => void) {
  const box = writtenBox(lines, read);
  for (const x of [...at.parentElement!.children]) if (x.className === box.className && x.textContent === box.textContent) x.remove();
  at.before(box);
}
