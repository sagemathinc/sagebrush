// The Agents page: the chats made in this browser while nobody was signed in, which became the first account's with its first
// sign-in here (agent-chat/chat-space.ts giveFirst): how many, for the line that says so (global.ts), and taken back if the
// person wants. What was said in one since stays with the account.
import { FIRST_KEY, goBack } from "../../workspace/agent-chat/chat-space";
import { space } from "../../workspace/agent-chat/page-space";
import { putIn, type Rec, recsOf } from "../../workspace/agent-chat/thread-store";
import { flushDrafts } from "./drafts";
import { madeBefore } from "./global";
import { chatStore } from "./session";

const said = (): { at: number; ids: string[]; told?: true } | null => { try { const v = JSON.parse(localStorage.getItem(FIRST_KEY) ?? "null"); return typeof v?.at === "number" && Array.isArray(v.ids) ? v : null; } catch { return null; } };
const some = (r: Rec): boolean => { try { return (JSON.parse(r.json!) as { entries: unknown[] }).entries.length > 0; } catch { return false; } };
const theirs = async (f: { ids: string[] }): Promise<Rec[]> => (await recsOf("")).filter((r) => r.rev > 0 && r.deleted === undefined && r.json !== undefined && f.ids.includes(r.id));

/** How many there are, till the line has been read. */
async function firstChats(): Promise<number> {
  const f = said();
  return !f || space ? 0 : (await theirs(f).catch(() => [])).filter(some).length;
}
/** Whether that was never said yet; it is now. */
function firstNow(): boolean {
  const f = said();
  if (!f || f.told) return false;
  try { localStorage.setItem(FIRST_KEY, JSON.stringify({ ...f, told: true })); } catch {}
  return true;
}
const firstRead = (): void => { try { localStorage.removeItem(FIRST_KEY); } catch {} };
/** They are nobody's again: found here when nobody is signed in. In the other store first, then out of the account's. */
async function firstBack(): Promise<{ went: number; since: number } | null> {
  const f = said(), OUT = "@out";
  if (!f || space || !chatStore) return { went: 0, since: 0 };
  try {
    flushDrafts();
    await chatStore.flush();
    const all = await theirs(f), go = all.filter((r) => r.at <= f.at);
    if (!(await putIn(OUT, go))) return null;
    // (its list has them, so that their drafts are known to be that store's: drafts.ts)
    const LIST = "sagebrush-agents-index-v1" + OUT, was = JSON.parse(localStorage.getItem(LIST) ?? "null") as { threads?: { id: string }[] } | null;
    localStorage.setItem(LIST, JSON.stringify({ ...was, threads: [...(was?.threads ?? []).filter((t) => !go.some((r) => r.id === t.id)), ...go.map((r) => ({ id: r.id, title: (JSON.parse(r.json!) as { title?: string }).title ?? "" }))] }));
    goBack();
    const gone = new Set(await chatStore.went(new Map(go.map((r) => [r.id, r.at]))));
    firstRead();
    return { went: go.filter((r) => gone.has(r.id) && some(r)).length, since: all.filter((r) => !gone.has(r.id) && some(r)).length };
  } catch (e) { console.warn("chats:", e); return null; }
}
export const watchFirst = (): void => { Object.assign(madeBefore, { chats: firstChats, now: firstNow, read: firstRead, back: firstBack }); };
