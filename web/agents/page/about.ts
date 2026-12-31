// About, from the account's menu: which version this page is, whether the site has a newer one, and each host's.
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { note, row, settingsDialog } from "../om/settings";
import { toast } from "./dom";
import { linkOf, ourHosts } from "./host-live";
import { updatesOf } from "./host-update";
import { pageBuild, pageFrom, readFrom, reloadPage, type From } from "./page-version";

const day = (at: string) => new Date(at).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const words = (f: From) => (f ? `${f.commit.slice(0, 8)}${f.changed ? " with changes" : ""}, ${day(f.at)}` : "not known");
export function openAbout(returnTo: () => HTMLElement | null) {
  const l = document.createElement("div");
  l.className = "om-set-body"; l.id = "about-rows";
  const copy = Object.assign(document.createElement("button"), { type: "button", className: "om-change", textContent: "Copy" });
  const again = Object.assign(document.createElement("button"), { type: "button", className: "om-change", textContent: "Reload", onclick: () => { d.close(); void reloadPage().catch(() => {}); } });
  const d = settingsDialog([{ title: "", body: [l] }, { title: "", body: [row(copy)] }], returnTo, "About Sagebrush");
  const forgotten = () => d.close();
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  d.addEventListener("close", () => window.removeEventListener(HOSTS_FORGOTTEN, forgotten));
  /** what the site has now; undefined: being asked; null: it didn't answer */
  let site: { build: string; from: From } | null | undefined;
  const hosts = (ourHosts() ?? []).map((r) => ({ name: r.name, link: linkOf(r) }));
  const host = (h: (typeof hosts)[number]) => { const u = updatesOf(h.link); return u.status?.version ?? (!h.link.client ? "not connected" : u.kind ? "not known" : "…"); };
  const lines = (): [string, string, HTMLElement?][] => {
    const same = !!site && site.build === pageBuild();
    const there = site === undefined ? "…" : site === null ? "can't be reached" : same ? "the same version" : site.from ? words(site.from) : "another version";
    return [["Page", words(pageFrom())], site && !same ? ["Site", there, again] : ["Site", there],
      ...hosts.map((h): [string, string] => [h.name, /^\d/.test(host(h)) ? `host ${host(h)}` : host(h)])];
  };
  const draw = () => {
    if (!d.open) return;
    l.replaceChildren(...lines().map(([name, what, b]) => { const n = document.createElement("b"), w = document.createElement("span"); n.textContent = name; w.textContent = what; n.style.cssText = "min-width:min-content;max-width:50%;overflow-wrap:break-word"; w.style.cssText = "margin-left:auto;text-align:right;flex:0 1 auto"; return row(n, w, ...(b ? [b] : [])); }));
  };
  // (`d.open`: closed while it was being copied, or another window is in its place)
  copy.onclick = () => void navigator.clipboard.writeText(lines().map(([n, w]) => `${n}: ${w}`).join("\n")).then(() => toast("Copied"), () => { if (d.open) l.append(note("The browser didn't allow copying.")); });
  for (const h of hosts) { const u = updatesOf(h.link); u.told.add(draw); d.addEventListener("close", () => u.told.delete(draw)); if (h.link.client && !u.status && !u.kind) void u.ask(); }
  void readFrom().then((x) => { site = x; draw(); });
  draw();
}
