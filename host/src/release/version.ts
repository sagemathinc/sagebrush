// The host's version, in one place. A release build stamps it (host/build.ts: bun build --define
// SB_BUILD_VERSION='"0.1.N"', the same version its signed manifest names). Run from source, or built without the
// stamp, it's 0.1.0-dev, older than every release, so a source checkout is never "upgraded" by a release.
declare const SB_BUILD_VERSION: string | undefined;
export const VERSION: string = typeof SB_BUILD_VERSION === "string" && SB_BUILD_VERSION ? SB_BUILD_VERSION : "0.1.0-dev";
