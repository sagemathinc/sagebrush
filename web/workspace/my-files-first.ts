// The files a person made here before they ever signed in: as the first account that comes in is a new one's, they are its
// files, and go into its My files by themselves (my-files-other.ts bindHere), said in Files with an Undo. Not so, and held
// until the person moves them (my-files.ts moveHeld), when:
//   - this browser has had another account, or it isn't known (`begun`, below; signed-in.ts onlyEver);
//   - the notebook page's sync has had these files (my-files-other.ts asks about those);
//   - a file was made in another account's time, or while it wasn't known whose time it was, or its contents aren't here.
// An account that has files in Cloud already gets these in a folder of their own (`placeFor`), so nothing there is written
// over or put together with one that only has the same name.
import type { Entry } from "./api";
import type { Head } from "./cloud-client";
import type { Fetch, Repo } from "./cloud-core";
import { req } from "./db";
import { doubted, onlyEver, recordHere, signedInHere, type Seen } from "./signed-in";

/** The switch. (Off, for the suites: those files stay held until the person moves them.) */
export const FIRST_FILES = { on: true };

/** Meta: which accounts had been here as this workspace was made (their count), the first one read since, and whose record says
 *  so (signed-in.ts recordHere). By a version that knows this: without it, or with another record by now, an account may have
 *  been here that nothing says any more. */
export const BEGUN = "begun";
type Begun = { n: number; who: string; record?: string };
const begunIn = async (meta: IDBObjectStore): Promise<Begun | null> => {
  const b = (await req(meta.get(BEGUN))) as Begun | undefined;
  return b && typeof b.n === "number" && typeof b.who === "string" ? b : null;
};
/** At each opening of the workspace, in the transaction `meta` is of (`made`: this one makes it). */
export async function noteBegun(meta: IDBObjectStore, made: boolean, seen: Seen): Promise<void> {
  const b = made ? null : await begunIn(meta);
  const record = made ? recordHere(true) : b?.record;
  if (made || (b && !b.who && seen.who)) meta.put({ n: b?.n ?? seen.n, who: seen.who, ...(record ? { record } : {}) } satisfies Begun, BEGUN);
}
/** Whether what was made here goes to `account` by itself, asked in the transaction that decides it: it is the first account
 *  there ever was here, and no other sync has had these files. */
export async function goesTo(meta: IDBObjectStore, account: string): Promise<boolean> {
  const b = FIRST_FILES.on && onlyEver(account) ? await begunIn(meta) : null;
  return !!b && !!b.record && b.record === recordHere() && b.n <= 1 && (b.who ? b.who === account : b.n === 0) && (await req(meta.get("sync:current"))) === undefined;
}
/** Whether `account` is still the one that is in, for what goes on after that. */
export const stillIn = (account: string): boolean => signedInHere() === account && !doubted(account);

/** What of these files goes where, in an account that has files already (`bring`): into the folder `into`, but for the chats'
 *  working folders (`Chats`), which stay: a chat names its own, and its agent goes on in it. */
export type Place = { into: string; stay?: string[] };
/** The chats of this browser: the folders they work in, and that one of them, or a folder it is in, is at another path now.
 *  `tabs`: the files open beside them; `moving`: this file or folder is about to be moved, and then where it is (null: it wasn't); it's
 *  moved once `held` is there, and not now if that's false: a save of something open in it is still on its way. */
export type Chats = { folders(): string[]; moved(from: string, to: string): void; tabs?(): string[]; moving?(from: string): ((to: string | null) => void) & { held?: Promise<boolean> } };
/** `path` isn't moved now: it's still being saved. */
export class StillSaved extends Error { constructor(public path: string) { super(`${path} is still being saved`); } }
/** The names there are in Cloud: at the top, and in the folder Agents (none, too, where there is no such folder; null: what has
 *  that name there is a file, so it can have none). */
export type InCloud = { top: string[]; agents: string[] | null };
export async function namesIn(repo: Repo, head: Head, fetch: Fetch): Promise<InCloud | null> {
  if (!head.snapshot) return null;
  await repo.loadIndex(head.index, fetch, head);
  const snap = await repo.snapshot(head.snapshot, fetch), top = await repo.list(snap, "", fetch), agents = top.find((n) => n.name === "Agents");
  return { top: top.map((n) => n.name), agents: !agents ? [] : agents.type === "dir" ? (await repo.list(snap, "Agents", fetch)).map((n) => n.name) : null };
}
const same = (name: string) => name.normalize("NFC").toLowerCase(), has = (names: string[], name: string) => names.some((x) => same(x) === same(name));
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** Of these folders of chats, those that can stay where they are: Cloud has none of that name in Agents, nor a file called so. */
export const canStay = (cloud: InCloud, folders: string[]): string[] => (cloud.agents === null ? [] : folders.filter((p) => !has(cloud.agents!, nameOf(p))));
/** `name`, or with a number, as none of `taken` is called: two browsers of one day don't meet in one folder. */
export function freeOf(name: string, taken: string[]): string {
  for (let n = 1; ; n++) { const x = n === 1 ? name : `${name} (${n})`; if (!has(taken, x)) return x; }
}
/** `here`: what is at the top here, and in /Agents; `chats`: the folders chats work in. (One that Cloud has another of isn't left
 *  there: it goes with the rest, and its chat with it. Nor is any other folder in Agents) */
export function placeFor(cloud: InCloud, here: Pick<Entry, "path" | "kind">[], chats: string[], now = new Date()): Place {
  const day = now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const top = here.filter((e) => e.path.lastIndexOf("/") === 0).map((e) => nameOf(e.path));
  const stay = canStay(cloud, here.filter((e) => e.kind === "folder" && /^\/Agents\/[^/]+$/.test(e.path) && chats.includes(e.path)).map((e) => e.path));
  return { into: freeOf(`Files from before you signed in, ${day}`, [...cloud.top, ...top]), ...(stay.length ? { stay } : {}) };
}
