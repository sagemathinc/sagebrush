// The Linux Worker's deployments: every name of each, here once. cloudflare.config.ts, copy-assets.mjs and the tests take
// them from here; the two origins are web/linux-origins.mts's.
import { LINUX_ORIGINS, type LinuxDeployment } from "../../linux-origins.mts";

export interface Deployment {
  /** the Worker's name */
  worker: string;
  /** the private R2 bucket its files are in (no public address, no domain) */
  bucket: string;
  /** its own origin, and the app origin that may frame it */
  linux: string;
  app: string;
  /** the relay the guest's network goes through: exactly one origin, in the pages' connect-src */
  relay: string;
  /** that relay still takes the token in the address (?t=); without this, as a WebSocket subprotocol */
  relayByQuery?: true;
  /** that relay also lets the guest reach the package servers (its INSTALL_HOSTS); without this, the agents' own services */
  relayInstalls?: true;
}
export const DEPLOYMENTS: Readonly<Record<LinuxDeployment, Readonly<Deployment>>> = Object.freeze({
  dev: Object.freeze({ worker: "sagebrush-linux-dev", bucket: "sagebrush-linux-dev", ...LINUX_ORIGINS.dev, relay: "wss://relay-dev.sagebrush.cloud", relayByQuery: true as const, relayInstalls: true as const }),
  prod: Object.freeze({ worker: "sagebrush-linux", bucket: "sagebrush-linux", ...LINUX_ORIGINS.prod, relay: "wss://relay.sagebrush.space" }),
});
