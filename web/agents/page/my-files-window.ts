// What tells about My files, from its name in Files: how it is, what it takes in Cloud, what its keys wait for, and the way
// to the account's browsers. All of it is somewhere else already, on its row or in the account's menu; here it's together.
import { row, note, settingsDialog, type Section } from "../om/settings";
import { sizeWords } from "../../workspace/size-words";
import { myBrowsers, myFilesKeys, myFilesView, onMyFiles } from "./my-files";

const said = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export function openMyFiles() {
  const v = myFilesView();
  if (!v) return;
  const button = (text: string, f: () => void, title = "") => Object.assign(document.createElement("button"), { type: "button", className: "om-change", textContent: text, title, onclick: () => { d.close(); f(); } });
  const line = Object.assign(document.createElement("span"), { textContent: said(v.line) }), keys = myFilesKeys(), browsers = myBrowsers();
  line.setAttribute("role", "status");
  const sections: Section[] = [{ title: "Now", body: [row(line)] }];
  if (keys) sections.push({ title: "To do", body: [note(keys.text), row(...keys.acts.map((a) => button(a.label, a.run, a.title)))] });
  if (v.used !== undefined) sections.push({ title: "Size", body: [row(`${sizeWords(v.used)} in Cloud`), note("Encrypted, with the earlier versions of its files.")] });
  if (browsers) sections.push({ title: "Browsers", body: [row("The browsers that can open it, and your recovery code", button("Browsers and recovery…", browsers))] });
  const d: HTMLDialogElement = settingsDialog(sections, () => document.querySelector<HTMLElement>('#side-files .ft-place[data-place="browser"]'), "My files");
  // (it goes on syncing, or is signed out of, while this is open)
  const off = onMyFiles(() => { const now = myFilesView(); if (now) line.textContent = said(now.line); else d.close(); });
  d.addEventListener("close", off);
}
