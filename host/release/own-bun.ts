// A program made with somebody's own Bun (host/build.ts --own-bun) says so, and is never published: the build puts this
// sentence into it, and no other build does, so the release's manifest step (manifest.ts) finds it in the file's bytes.
export const OWN_BUN = "This sagebrush-host was made with another Bun than Sagebrush's releases";

/** Throws unless these are the bytes of a program made with the Bun that a release is made with, by what the notices in it say. */
export function releaseProgram(name: string, bytes: Uint8Array, bun = process.versions.bun): void {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // (Bun stores a text with 16 bits a character once it has one beyond Latin-1, as the notices do)
  const has = (t: string) => b.includes(t) || b.includes(Buffer.from(t, "utf16le"));
  if (has(OWN_BUN)) throw new Error(`${name} was made with --own-bun: it's never published`);
  if (!has(`Notice: {{PROGRAM}} is made with Bun ${bun} `)) throw new Error(`${name} doesn't have the notices for Bun ${bun} in it`);
}
