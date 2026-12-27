// What tells about My files, from its name in Files: how it is, what it takes in Cloud, what its keys wait for, and the way
// to the account's browsers. All of it is somewhere else already, on its row or in the account's menu; here it's together.
import { row, note, settingsDialog, type Section } from "../om/settings";
import { sizeWords } from "../../workspace/size-words";
import { myBrowsers, myFilesKeys, myFilesView, onMyFiles } from "./my-files";

const said = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export function openMyFiles() {
  if (!myFilesView()) return;
  const button = (text: string, f: () => void, title = "") => Object.assign(document.createElement("button"), { type: "button", className: "om-change", textContent: text, title, onclick: () => { d.close(); f(); } });
  const span = () => document.createElement("span"), line = span(), size = span(), todo = document.createElement("div"), who = document.createElement("div");
  todo.className = "om-set-body"; who.append(row("The browsers that can open it, and your recovery code", button("Browsers and recovery…", () => myBrowsers()?.())));
  line.setAttribute("role", "status");
  const sections: Section[] = [{ title: "Now", body: [row(line)] }, { title: "To do", body: [todo] },
    { title: "Size", body: [row(size), note("Encrypted, with the earlier versions of its files.")] }, { title: "Browsers", body: [who] }];
  const d: HTMLDialogElement = settingsDialog(sections, () => document.querySelector<HTMLElement>('#side-files .ft-place[data-place="browser"]'), "My files");
  const put = (e: HTMLElement, text: string) => { if (e.textContent !== text) e.textContent = text; };
  const show = (e: HTMLElement, on: boolean) => { e.closest("section")!.style.display = on ? "" : "none"; };
  // (it goes on syncing, is given or loses a browser, or is signed out of, while this is open)
  let was = "";
  const draw = () => {
    const now = myFilesView(), keys = myFilesKeys(), sig = JSON.stringify(keys && [keys.text, keys.acts.map((a) => [a.label, a.title])]);
    if (!now) { d.close(); return; }
    put(line, said(now.line));
    if (now.used !== undefined) put(size, `${sizeWords(now.used)} in Cloud`);
    show(size, now.used !== undefined); show(todo, !!keys); show(who, !!myBrowsers());
    if (sig !== was) { was = sig; todo.replaceChildren(...(keys ? [note(keys.text), row(...keys.acts.map((a, i) => button(a.label, () => (myFilesKeys()?.acts[i] ?? a).run(), a.title)))] : [])); }
  };
  draw();
  d.addEventListener("close", onMyFiles(draw));
}
