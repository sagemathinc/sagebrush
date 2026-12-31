// The licences of what is in this program besides our own code: the Bun runtime it's built with, and everything Bun links
// (packages/sagebrush/BUN-NOTICES.txt, made by scripts/bun-notices.mjs). The build says which commit it is of (host/build.ts).
declare const SB_BUILD_SOURCE: string | undefined;
export const SOURCE: string = typeof SB_BUILD_SOURCE === "string" && SB_BUILD_SOURCE ? SB_BUILD_SOURCE : "(not said: it runs from a source folder, or was built from one that isn't a commit)";
/** How it's made again, with a Bun of one's own: as the text says it. */
const BUILD = "bun host/build.ts --targets native";

export async function licenses(): Promise<string> {
  // @ts-ignore (Bun takes the file into the program, as text)
  const text: string = (await import("../../../packages/sagebrush/BUN-NOTICES.txt", { with: { type: "text" } })).default;
  return text.replaceAll("{{PROGRAM}}", "sagebrush-host").replaceAll("{{SOURCE}}", SOURCE).replaceAll("{{BUILD}}", BUILD);
}
