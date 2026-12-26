// The page entry for test-host-chats-page.mjs: the Agents page's hosts module and a host's chats window, with the probes
// the test calls (pair from a link's fragment, open a host's chats).
import { openHostsDialog } from "./page/hosts";
import { openHostChats } from "./page/host-chats";
import { forgetHostRecord, pairFromLink } from "../workspace/hostlink/hosts";
import { forgetHosts } from "../workspace/hostlink/sign-out";
import { readPairing } from "../workspace/hostlink/pair-url";

(window as any).t = {
  async pair(href: string) {
    const f = readPairing(href);
    if ("none" in f || "refused" in f) return { failed: JSON.stringify(f) };
    const r = await pairFromLink(f.pairing, { relays: [], name: "test browser" });
    return r.ok ? { id: r.record.id } : { failed: r.message };
  },
  open: (id: string) => openHostChats(id),
  hosts: () => openHostsDialog(),
  forgetOne: (id: string) => forgetHostRecord(id),
  signOut: () => forgetHosts(),
};
localStorage.setItem("sb-hosts-preview", "1");
(window as any).ready = true;
