// The worker's replacement for src/runtime/special-load.ts: the same parts, linked into the worker.
import * as chunk from "../src/runtime/special-chunk";
import * as tables from "../src/runtime/unicodedata-tables";

export const special = () => chunk;
export const unicodeTables = () => tables;
