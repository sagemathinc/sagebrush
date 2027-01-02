// The page of test-sign-out-words.mjs: the real account control, with what a sign-out takes and who may see it.
import { knowOwner, mountAccount } from "./account";
import { goingHere } from "./hostlink/going";
import { leaveAccount } from "./hostlink/account-local";
import { answerPresence } from "../shell/presence";
import { asideHere } from "./hostlink/aside";
import { forgetHosts, forgetKept, notRemoved, ownerLeft, TYPED_GONE } from "./hostlink/sign-out";
import { keepHost } from "./hostlink/hosts";
import { filesLocked } from "./signed-in";
import { sentHere, writeSent } from "./hostlink/sent-record";
import { filesUnsaved, fileUnkept, flush, keepFile, keepInTab, mayBeLeft, takeLeft } from "../agents/page/kept-files";

const w = window as any;
const m = mountAccount(document.getElementById("acct")!, { deleteAccount: async (o: { forget: () => Promise<void> }) => { await o.forget(); w.forgot = true; } } as any);
void m.ready.then((a) => { w.state = a.state; });
void knowOwner().then((x) => { w.whose = x; });
Object.assign(w, { knowOwner, answerPresence, goingHere, leaveAccount, forgetHosts, forgetKept, keepHost, notRemoved, filesLocked, ownerLeft, sentHere, writeSent, filesUnsaved, mayBeLeft, takeLeft, fileUnkept, keepFile, keepInTab });
w.keepText = (k: string, v: any) => { keepFile(k, v, keepInTab(k, v)); flush(); };
w.letGo = [];
window.addEventListener(TYPED_GONE, (e) => w.letGo.push(["machine:h1", "machine:h2", "browser"].filter((e as CustomEvent).detail)));
w.aside = () => asideHere().map((x) => [x.of, x.what]);
