import { readFileSync } from "node:fs";
// (of this file the page may take the types alone)
export type Kind = string;
export const READ: Kind = typeof readFileSync;
