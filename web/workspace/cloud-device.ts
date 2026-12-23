// This browser's device for its cloud token (cloud-client.ts), asked for only once the token route wants a device's
// signature: the account has a key chain. The device's keys are the E2E chunk's (sagebrush-e2e.js), fetched then, as
// sync-e2e.ts does, and loaded under the account binding: the E2E account id this page makes from the signed-in account,
// never one an answer names.
import { accountHash } from "../sync-protocol/protocol";
import { ACCOUNT_URL } from "./account";
import type { CloudDevice } from "./cloud-client";
import { e2eAccountOf } from "./e2e-here";
import type { E2EChunk } from "./sync-e2e";

/** The signed-in account's device in this browser, or null if it has none. Throws when that can't be read, or when the
 *  device's own checks refuse the account's key chain. */
export async function pageDevice(
  get: (path: string) => Promise<Response> = (p) => fetch(p, { credentials: "same-origin" }),
  chunk: () => Promise<Pick<E2EChunk, "DeviceKeys">> = () => import(/* @vite-ignore */ new URL("/sagebrush-e2e.js", location.href).href),
): Promise<CloudDevice | null> {
  const me = await get(ACCOUNT_URL);
  const id = me.ok ? ((await me.json()) as { account_id?: unknown } | null)?.account_id : undefined;
  if (typeof id !== "string" || !id) throw new Error("the signed-in account couldn't be read");
  return (await chunk()).DeviceKeys.load(e2eAccountOf(await accountHash(id)));
}
