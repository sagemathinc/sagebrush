// Loads special-chunk.ts and the Unicode tables at their first use. The worker build substitutes web/special-load.ts.
import { late } from "../late";

export const special = late(() => require("./special-chunk") as typeof import("./special-chunk"));
export const unicodeTables = late(() => require("./unicodedata-tables") as typeof import("./unicodedata-tables"));
