// "Key file": what to do when somebody else got the key file of your backups (web/docs/backups.md has the same steps).
// The names in bold are those of this page's own menu and buttons (host-drive.ts, files.ts): test-key-file.mjs looks for
// each of them there. Nothing opens this yet: the form that saves a key file comes into `.sb-key-file-form`, and with it
// the menu's entry.
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";

export const BACKUPS = "/docs/backups";
/** the text, with **a name on this page** and [a part of the guide](#its-anchor) */
export const STEPS = {
  title: "If somebody else got your key file",
  first: ["The file alone opens nothing: they also need a copy, from your backup or from Cloud. Whoever has both can read what is in that copy, and that can't be taken back. So put your copies where they can't reach them.",
    "If they may be in your account too, begin there: sign out everywhere, and remove the browsers that aren't yours.",
    "Then give each folder in the backup a new key:"],
  steps: ["Make one more backup, and [check it](#check). It keeps your earlier versions, which will go from Cloud. If the check says that something is missing, stop here and write to us first.",
    "Look whether the folder's files are on your computer. In Files, open the menu of that computer, choose **Saved in Cloud…**, and choose **Delete the copy**. The folder on your computer stays as it is. Cloud keeps the deleted copy for seven days, in case you change your mind, and then removes it.",
    "In the same window, choose **Begin a new copy…** and save the folder again. You don't have to wait for the seven days. Wait until it says that it's saved. The older copy is then listed on its own. If you choose **Keep the older copy**, it stays, and nothing new is saved to it. The old key file still opens it, so keep it only if you need it.",
    "When you have done 2 and 3 for every folder, do step 2 of [Make a backup](#make) again: choose the folders, and save the new key file. Then begin a new backup folder.",
    "The old key file still opens the old backup. Keep both for as long as you want the earlier versions, where nobody else can get at them. Then delete both."],
  last: "The key of My files can't be changed yet. Put your backups where nobody else can reach them.",
};

/** The text's marks as nodes; everything else is text alone */
export function marked(text: string): Node[] {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(#[a-z-]+\))/).filter(Boolean).map((t) => {
    const link = /^\[(.+)\]\((#[a-z-]+)\)$/.exec(t);
    if (link) return Object.assign(document.createElement("a"), { href: BACKUPS + link[2], target: "_blank", rel: "noopener", textContent: link[1] });
    return t.startsWith("**") ? Object.assign(document.createElement("b"), { textContent: t.slice(2, -2) }) : document.createTextNode(t);
  });
}

export function openKeyFile(): HTMLDialogElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...kids: (Node | string)[]) => { const e = document.createElement(tag); e.className = className; e.append(...kids); return e; };
  const d = el("dialog", "arts-dlg sb-drive-dlg sb-key-file"), title = el("h3", "", "Key file"), close = Object.assign(el("button", "", "Close"), { type: "button" as const });
  title.id = "sb-key-file-title"; d.setAttribute("aria-labelledby", title.id);
  close.onclick = () => d.close();
  d.append(title, el("div", "sb-key-file-form"), el("h4", "", STEPS.title), ...STEPS.first.map((t) => el("p", "", ...marked(t))), el("ol", "", ...STEPS.steps.map((t) => el("li", "", ...marked(t)))), el("p", "", STEPS.last), el("div", "row", close));
  const gone = () => d.close();
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  d.addEventListener("close", () => { window.removeEventListener(HOSTS_FORGOTTEN, gone); d.remove(); });
  document.body.append(d);
  d.showModal();
  return d;
}
