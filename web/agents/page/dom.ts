// The Agents page (web/agents/page.ts): its small DOM helpers.

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const setText = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };

let toastTimer = 0;
export function toast(text: string, ms = 1500) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}
