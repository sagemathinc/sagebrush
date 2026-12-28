// The licence texts of Sagebrush and of what it contains, whole: [name, text] each. `sagebrush --licenses` prints them
// (scripts/build-cli.mjs embeds them), and web/build.ts writes them to a file beside the worker (src/licences.ts).
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

export const LICENCE_FILES = ["LICENSE-MIT", "LICENSE-APACHE", "cdn/LICENSE-CPython.txt", "LICENSE-Artistic-2.0.txt", "packages/sagebrush/THIRD-PARTY-NOTICES.txt"];
export const licenceFiles = (root) => LICENCE_FILES.map((f) => [basename(f), readFileSync(join(root, f), "utf8")]);
