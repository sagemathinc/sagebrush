// The licences of what is in this program besides our own code: the Bun runtime it's built with, and everything Bun links
// (packages/sagebrush/BUN-NOTICES.txt, made by scripts/bun-notices.mjs), then the npm packages and the core's crates in it
// (host/THIRD-PARTY-NOTICES.txt, made by scripts/third-party-notices.mjs). The build says which commit it is of, and
// checks for each release that both are of what it built (host/build.ts).
declare const SB_BUILD_SOURCE: string | undefined;
export const SOURCE: string = typeof SB_BUILD_SOURCE === "string" && SB_BUILD_SOURCE ? SB_BUILD_SOURCE : "(not said: it runs from a source folder, or was built from one that isn't a commit)";
/** made with somebody's own Bun (host/build.ts --own-bun): the sentence that says so, in no other program (release/own-bun.ts) */
declare const SB_OWN_BUN: string | undefined;
/** How it's made again, with a Bun of one's own, in a checkout of that commit: the text has the lines before these. */
const BUILD = ["pnpm install --frozen-lockfile --ignore-scripts", "bun host/build.ts --own-bun"].map((l) => `    ${l}`).join("\n");

export async function licenses(): Promise<string> {
  // @ts-ignore (Bun takes the file into the program, as text)
  const text: string = (await import("../../../packages/sagebrush/BUN-NOTICES.txt", { with: { type: "text" } })).default;
  // @ts-ignore (the same)
  const rest: string = (await import("../../THIRD-PARTY-NOTICES.txt", { with: { type: "text" } })).default;
  // (its texts are those of the Bun we release with)
  const own = typeof SB_OWN_BUN === "string" && SB_OWN_BUN ? `${SB_OWN_BUN} (it says that it's ${process.versions.bun}). What follows is what a release says of its own.\n\n` : "";
  return own + text.replaceAll("{{PROGRAM}}", "sagebrush-host").replaceAll("{{SOURCE}}", SOURCE).replaceAll("{{BUILD}}", BUILD).trimEnd() + "\n\n" + "=".repeat(72) + "\n\n" + rest;
}
