// What is said offline of a part that the browser keeps only once it has been used (web/build.ts, KEPT_ONCE), and that
// this browser doesn't have.
export const needsOnce = (what) => `${what} isn't on this device, and this device is offline. It needs a connection once; after that it normally works offline too.`;
