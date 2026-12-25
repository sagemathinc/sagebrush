// What opens My files (my-files.ts MyFilesKeys) for the account signed in: this browser's own keys, once it's one of the
// account's browsers. None are given yet, so My files isn't on at any site, and Files has this browser's files as before.
import type { Core } from "./cloud-core";
import type { MyFilesKeys } from "./my-files";

/** `account`'s keys in this browser; null: My files isn't offered. */
export const driveKeys = (_o: { account: string; core: Core }): MyFilesKeys | null => null;
