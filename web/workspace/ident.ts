// A new file's identity and first revision, for the workspace (api.ts) and for a sync that chooses the identity before it
// makes the file (my-files-ws.ts).
import type { Kind } from "./paths";

const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
/** An identity for a new file of this kind (a data file's fid, a document's ref). */
export const newIdent = (kind: Exclude<Kind, "folder">): string => (kind === "notebook" ? crypto.randomUUID() : hex(kind === "board" ? 6 : 8));
/** A notebook's or a board's revision as it is made. */
export const FIRST_REV = 1;
