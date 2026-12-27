// The files a person made here before they ever signed in: as the first account that comes in is a new one's, they are its
// files, and go into its My files by themselves (my-files-other.ts bindHere), said in Files with an Undo. Not so, and held
// until the person moves them (my-files.ts moveHeld), when:
//   - this browser has had another account, or it isn't known (`begun`, below; signed-in.ts onlyEver);
//   - the notebook page's sync has had these files (my-files-other.ts asks about those);
//   - a file was made in another account's time, or while it wasn't known whose time it was, or its contents aren't here.
// An account that has files in Cloud already gets these in a folder of their own (`folderFor`), so nothing there is written
// over or put together with one that only has the same name.
import { req } from "./db";
import { doubted, onlyEver, signedInHere, type Seen } from "./signed-in";

/** The switch. (Off, for the suites: those files stay held until the person moves them.) */
export const FIRST_FILES = { on: true };

/** Meta: which accounts had been here as this workspace was made (their count), and the first one read since. By a version
 *  that knows this: without it, an account may have been here that nothing says any more. */
export const BEGUN = "begun";
type Begun = { n: number; who: string };
const begunIn = async (meta: IDBObjectStore): Promise<Begun | null> => {
  const b = (await req(meta.get(BEGUN))) as Begun | undefined;
  return b && typeof b.n === "number" && typeof b.who === "string" ? b : null;
};
/** At each opening of the workspace, in the transaction `meta` is of (`made`: this one makes it). */
export async function noteBegun(meta: IDBObjectStore, made: boolean, seen: Seen): Promise<void> {
  const b = made ? null : await begunIn(meta);
  if (made || (b && !b.who && seen.who)) meta.put({ n: b?.n ?? seen.n, who: seen.who } satisfies Begun, BEGUN);
}
/** Whether what was made here goes to `account` by itself, asked in the transaction that decides it: it is the first account
 *  there ever was here, and no other sync has had these files. */
export async function goesTo(meta: IDBObjectStore, account: string): Promise<boolean> {
  const b = FIRST_FILES.on && onlyEver(account) ? await begunIn(meta) : null;
  return !!b && (b.who ? b.who === account : b.n === 0) && (await req(meta.get("sync:current"))) === undefined;
}
/** Whether `account` is still the one that is in, for what goes on after that. */
export const stillIn = (account: string): boolean => signedInHere() === account && !doubted(account);

/** The folder these files go into where the account has some already, from the browser named `device`. */
export const folderFor = (device: string): string => `Files from ${device.replace(/[^\p{L}\p{N} ._()-]+/gu, " ").replace(/^[ .]+|[ .]+$/g, "").slice(0, 60) || "a browser"}`;
