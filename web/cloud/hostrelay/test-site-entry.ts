// The site Worker as web/cloud/hostrelay/test-hostrelay-site.mjs runs it in Miniflare: the site's own public entry
// (../site/src/index.ts, every route in its order, then its static assets), with the relay's object class exported as
// ../site/src/dev.ts exports it. No test hook: what a pairing link's relay reaches here is what it reaches on the site.
export { default, SignerGate } from "../site/src/index.ts";
export { HostRelay } from "./relay.ts";
