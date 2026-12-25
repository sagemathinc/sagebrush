// What a page gives openTerminal as `exact` (host.ts ExactNumbers): src/exact-json.ts, which the page has already.  Not
// for the Terminal's own chunk to import: it would carry a second copy.

import { exactNotebook, numberText, parseNotebook } from "../../src/exact-json";
import type { ExactNumbers } from "./host";

export const exact: ExactNumbers = { parse: parseNotebook, mark: exactNotebook, text: numberText };
