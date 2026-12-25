// The two switches for command-line devices (cloud-cli.ts): signing in, and joining an account with a one-time code. DEV
// only, whatever is bound, and nothing without the end-to-end key chain and both limits per IP address.
import { e2eOn, type SyncEnv } from "../../sync/env.ts";
import type { RateLimit } from "./server.ts";

export type CliEnv = {
  /** "1": a command-line device signs in by its signature */
  CLOUD_CLI?: string;
  /** "1", with CLOUD_CLI: one joins an account with a one-time code */
  CLOUD_CLI_JOIN?: string;
  /** every sign-in request, and the failed ones, for each IP address */
  CLOUD_DEVICE_IP?: RateLimit;
  CLOUD_DEVICE_FAIL?: RateLimit;
};
export const cliOn = (env: SyncEnv & CliEnv): boolean => env.SHARE_DEV === "1" && env.CLOUD_CLI === "1" && e2eOn(env) && !!env.CLOUD_DEVICE_IP && !!env.CLOUD_DEVICE_FAIL;
export const joinOn = (env: SyncEnv & CliEnv): boolean => cliOn(env) && env.CLOUD_CLI_JOIN === "1";
