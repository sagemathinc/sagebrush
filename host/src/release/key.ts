// The key the host's releases are signed with: an Ed25519 public key (raw, 32 bytes, base64). A host installs or
// downloads a version only if its manifest (manifest.json) carries a valid signature (manifest.sig) by the private
// half, which never enters this repository: the release workflow reads it from a repository secret.
export const RELEASE_PUBLIC_KEY = "9GTex2OUVtEBADw0Kcq+A4evYVh3YQ+TYNVBQray53Q=";

// (a test build only: bun build --define SB_TEST_RELEASE_KEY='"<base64>"' replaces it with a key the test makes and
//  throws away. Never set by a release build, and never read from the environment or a file by a running host.)
declare const SB_TEST_RELEASE_KEY: string | undefined;
export const releaseKey = (): string => (typeof SB_TEST_RELEASE_KEY === "string" && SB_TEST_RELEASE_KEY ? SB_TEST_RELEASE_KEY : RELEASE_PUBLIC_KEY);
