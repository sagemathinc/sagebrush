// The Agents page: the chats made in this browser while nobody was signed in, which became the first account's with its first
// sign-in here (agent-chat/chat-space.ts giveFirst): how many, for the line that says so (global.ts), and taken back if the
// person wants. What was said in one since stays with the account.
import { FIRST_KEY, goBack, outSpace, shutsHere, spaceNow } from "../../workspace/agent-chat/chat-space";
import { space } from "../../workspace/agent-chat/page-space";
import { putIn, type Rec, recsOf, typedIn } from "../../workspace/agent-chat/thread-store";
import { signedInHere } from "../../workspace/signed-in";
import { afterwards } from "./delete-account";
import { flushDrafts } from "./drafts";
import { madeBefore } from "./global";
import { chatStore, session, state } from "./session";

const said = (): { at: number; ids: string[]; told?: true } | null => { try { const v = JSON.parse(localStorage.getItem(FIRST_KEY) ?? "null"); return typeof v?.at === "number" && Array.isArray(v.ids) ? v : null; } catch { return null; } };
const some = (r: Rec): boolean => { try { return (JSON.parse(r.json!) as { entries: unknown[] }).entries.length > 0; } catch { return false; } };
/** …or something typed in it, or made beside it */
const has = (r: Rec): boolean => { try { const t = JSON.parse(r.json!) as { artifacts?: unknown[] }; return some(r) || !!t.artifacts?.length || typedIn().has(r.id); } catch { return true; } };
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
/** These go from this page's store to another: there first, then out of here. Which went; null: they couldn't be put there. */
async function moveTo(to: string, go: Rec[]): Promise<Set<string> | null> {
  if (!(await putIn(to, go))) return null;
  // (its list has them, so that their drafts are known to be that store's: drafts.ts)
  const LIST = "sagebrush-agents-index-v1" + to, was = JSON.parse(localStorage.getItem(LIST) ?? "null") as { threads?: { id: string }[] } | null;
  localStorage.setItem(LIST, JSON.stringify({ ...was, threads: [...(was?.threads ?? []).filter((t) => !go.some((r) => r.id === t.id)), ...go.map((r) => ({ id: r.id, title: (JSON.parse(r.json!) as { title?: string }).title ?? "" }))] }));
  goBack();
  return new Set(await chatStore!.went(new Map(go.map((r) => [r.id, r.at]))));
}
/** Their account is deleted (delete-account.ts): nobody can sign in to it to have its chats again, so they are with those shown
 *  when nobody is signed in, as its dialog says. Not where that is so already ("*"). */
async function outOfDeleted(): Promise<void> {
  if (!chatStore || !signedInHere() || !shutsHere() || spaceNow() !== space) return;
  await session.pause();
  flushDrafts();
  chatStore.save(state);
  await chatStore.flush();
  // (as stored, and as a tab closed in the middle of a write left it: the later one)
  const last = new Map<string, Rec>();
  for (const r of await recsOf(space)) if (!last.has(r.id) || r.at >= last.get(r.id)!.at) last.set(r.id, r);
  const go = [...last.values()].filter((r) => r.deleted === undefined && r.json !== undefined && has(r));
  if (go.length) await moveTo(outSpace(), go);
}
/** They are nobody's again: found here when nobody is signed in. In the other store first, then out of the account's. */
async function firstBack(): Promise<{ went: number; since: number } | null> {
  const f = said(), OUT = "@out";
  if (!f || space || !chatStore) return { went: 0, since: 0 };
  try {
    flushDrafts();
    await chatStore.flush();
    const all = await theirs(f), go = all.filter((r) => r.at <= f.at);
    const gone = await moveTo(OUT, go);
    if (!gone) return null;
    firstRead();
    return { went: go.filter((r) => gone.has(r.id) && some(r)).length, since: all.filter((r) => !gone.has(r.id) && some(r)).length };
  } catch (e) { console.warn("chats:", e); return null; }
}
export const watchFirst = (): void => { Object.assign(madeBefore, { chats: firstChats, now: firstNow, read: firstRead, back: firstBack }); afterwards.chats = outOfDeleted; };
