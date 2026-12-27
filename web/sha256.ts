// SHA-256 in step, for a page that has no crypto.subtle (one on plain http) or can't wait.  (web/board/ reads nothing from
// src/ itself: test/modes.test.ts.)
export { sha256Hex } from "../src/runtime/sha256";
