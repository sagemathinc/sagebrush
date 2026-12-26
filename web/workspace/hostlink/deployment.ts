// What a host's agents can reach on its machine, in words for the person. How the host is deployed is what it says itself
// in its answer to hello (host/src/protocol.ts Deployment): shown, and never a reason to allow anything.

/** What a host said it is; one from before it said so is a plain account's. */
export const deploymentOf = (hello: unknown): string => {
  const d = (hello as { deployment?: unknown } | null | undefined)?.deployment;
  return d === undefined ? "account" : typeof d === "string" ? d.replace(/\p{C}/gu, "").slice(0, 40) || "?" : "?";
};
/** For the plain account, the only way this page knows. `where`: "on this host", "there". */
export const asYou = (where: string): string[] => [`Agents run as you ${where}: they can read and change your files.`, "They don't ask first, unless you choose another mode in a chat."];
/** For any other: a newer host's. */
export const NOT_KNOWN = ["This host runs agents in a way this page doesn't know.", "Reload the page to update it."];
