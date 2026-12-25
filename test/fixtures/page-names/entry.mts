import { keysCss, taken, unshared } from "./styles.mts";
import { nothing } from "./not-there";
import { plain } from "./plain.js";
import "./no-effect";
import * as styles from "./styles.mts";

const box = { putBeside: (text: string) => text };
export const all = [keysCss(".keys"), taken, nothing, unshared, plain(), box.putBesides("x")];
export const count: number = "one";
export const size: number = "one";
export const cores = typeof process === "undefined" ? [] : process.argv;
export const args = process.argv;
setImmediate(() => all);
export const timers = { setTimeout, clearImmediate };
export const old = [styles.unshared, box.away];
import { READ, type Kind } from "./on-node.mts";
export const kind: Kind = READ;
export type { Kind as Kinds } from "./on-node.mts";
