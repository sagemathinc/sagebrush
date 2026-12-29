// The worker's replacement for pyparse/src/unames.gen.ts, the 1.1 MB table of Unicode names: a library chunk of its own,
// fetched at the first "\N{...}" in Python source (pyparse/src/helpers.ts).
import { unamesSource } from "../lib-lazy";

export const load = (): { ALGORITHMIC_RANGES: [string, [number, number][]][]; DATA: string } => JSON.parse(unamesSource());
