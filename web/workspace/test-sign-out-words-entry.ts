// The page of test-sign-out-words.mjs: the real account control, with what a sign-out takes and who may see it.
import { knowOwner, mountAccount } from "./account";
import { goingHere } from "./hostlink/going";
import { leaveAccount } from "./hostlink/account-local";
import { answerPresence } from "../shell/presence";
import { ownerLeft } from "./hostlink/sign-out";
import { sentHere, writeSent } from "./hostlink/sent-record";
import { filesUnsaved, takeLeft } from "../agents/page/kept-files";

const w = window as any;
const m = mountAccount(document.getElementById("acct")!, { deleteAccount: async (o: { forget: () => Promise<void> }) => { await o.forget(); w.forgot = true; } } as any);
void m.ready.then((a) => { w.state = a.state; });
void knowOwner().then((x) => { w.whose = x; });
Object.assign(w, { answerPresence, goingHere, leaveAccount, ownerLeft, sentHere, writeSent, filesUnsaved, takeLeft });
