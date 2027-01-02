// Whether the person's signed yes names just this folder (host/docs/drive.md, "Put away"). The site knows a yes only by its number: that it was for this
// folder, with what's left out and agreed to, nobody can tell but this computer, from the text that the browser signed. So it's asked of that text each
// time, also days later and after a restart, and never of a note that it was so once.
import { createHash } from "node:crypto";
import { folderYesList, foldersYesText, type AccountNamed, type FolderYes } from "../link/vouch.ts";
import { unb64u, verifySig } from "../relay/wire.ts";
import { accountOf } from "../sessions.ts";

/** What was signed beside the press and its days: the account as it's named there, the question (`id`, `sha`), all its folders, and when */
export type SaidYes = { of: AccountNamed; id: string; sha: string; at: number; sig: string; yes: FolderYes[] };
/** The browser that signed, its account (accountOf), the press and the days; `said`: the signed text's other parts */
export type YesSigned = { by: string; of: string; word?: { id: string; days: number; said?: SaidYes } };

const one = (l: readonly string[]) => JSON.stringify([...l].sort());
export function yesNames(s: YesSigned | undefined, here: { host: string; hostKey: string }, f: { folder: string; leave: readonly string[]; agreed: readonly string[] }): boolean {
  const w = s?.word, t = w?.said, pub = s && unb64u(s.by, 32);
  if (!w || !t || !pub || accountOf(t.of) !== s.of) return false;
  const y = t.yes.filter((x) => x.folder === f.folder);
  if (y.length !== 1 || one(y[0].leave) !== one(f.leave) || one(y[0].agreed) !== one(f.agreed)) return false;
  const list = createHash("sha256").update(folderYesList(t.yes)).digest("hex");
  return verifySig(pub, foldersYesText({ of: t.of, ...here, id: t.id, sha: t.sha, list, by: s.by, at: t.at, yes: w.id, days: w.days }), t.sig);
}
