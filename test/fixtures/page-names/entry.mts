import { keysCss, taken, unshared } from "./styles.mts";
import { nothing } from "./not-there";
import { plain } from "./plain.js";
import "./no-effect";

const box = { putBeside: (text: string) => text };
export const all = [keysCss(".keys"), taken, nothing, unshared, plain(), box.putBesides("x")];
export const count: number = "one";
setImmediate(() => all);
export const cores = process.argv;
