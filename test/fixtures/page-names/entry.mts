import { keysCss, taken } from "./styles.mts";
import { nothing } from "./not-there";
import { plain } from "./plain.js";

const box = { putBeside: (text: string) => text };
export const all = [keysCss(".keys"), taken, nothing, plain(), box.putBesides("x")];
export const count: number = "one";
