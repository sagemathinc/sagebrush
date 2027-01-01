// The site's routes for hosts' folders saved in Cloud (web/cloud/hostdrive/server.ts), asked from this page. Where the
// account has a key chain they want this browser's own token, as the cloud volumes do (cloud-client.ts): the first refusal
// says so (the list of the copies: by leaving out which they are), and then one is got for this browser's device and the request sent once more. An account without a chain is
// never asked for one.
import type { CloudDevice } from "../cloud-client";

export const DRIVE_API = "/api/drive/v1/";
/** This browser isn't one of the account's devices: nothing of the copies is read or changed from here. */
export class NotDevice extends Error {
  constructor() { super("This browser isn't one of your account's devices. Approve it from another one first."); this.name = "NotDevice"; }
}
/** For what is answered without a token too, and then says less. `enough`: whether an answer says all that's wanted; where it doesn't,
 *  a new token is got. Where none can be had, whatever the reason, that answer is given all the same, and `without` told why. */
export type Short = { enough(r: Response): Promise<boolean>; without(why: unknown): void };
export type Ask = (url: string, init?: RequestInit, short?: Short) => Promise<Response>;

/** Whether the site's list of the copies says which they are: it doesn't without this browser's token, or with one that has lapsed. */
export const saysWhich = async (r: Response): Promise<boolean> => ((await r.json().catch(() => null)) as { hosts?: { volume?: string }[] } | null)?.hosts?.every?.((h) => !!h.volume) !== false;

/** `device`: this browser's (cloud-device.ts pageDevice), asked for only when a token is needed. */
export function driveAsk(device: () => Promise<CloudDevice | null>, send: Ask = (u, i) => fetch(u, i)): Ask {
  let token: string | null = null, getting: Promise<string> | null = null;
  const own = { credentials: "same-origin" } as const;
  const read = async (r: Response) => {
    const v = (await r.json().catch(() => null)) as { token?: string; challenge?: string; code?: string; error?: string } | null;
    if (!r.ok && v?.code === "device") throw new NotDevice();
    if (!r.ok) throw new Error(r.status === 401 ? "Sign in first." : String(v?.error ?? `The site answered ${r.status}.`));
    return v;
  };
  const get = async () => {
    const first = await read(await send(DRIVE_API + "device", own));
    if (first?.token) return first.token;
    let proof: Awaited<ReturnType<CloudDevice["cloudProof"]>> | undefined;
    // (no keys in this browser, or none that the chain still has)
    try { proof = await (await device())?.cloudProof(String(first?.challenge)); } catch (e) { if ((e as { code?: unknown } | null)?.code !== "no_device") throw e; }
    if (!proof) throw new NotDevice();
    const v = await read(await send(DRIVE_API + "device", { ...own, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challenge: first!.challenge, ...proof }) }));
    if (!v?.token) throw new Error("The site's answer isn't a token.");
    return v.token;
  };
  /** another than `was`, the one refused; one that several want is got once */
  const fresh = (was: string | null) => (token !== null && token !== was ? Promise.resolve(token) : (getting ??= get().then((t) => (token = t)).finally(() => { getting = null; })));
  return async (url, init = {}, short) => {
    const go = (t: string | null) => send(url, { ...own, ...init, headers: { ...(init.headers as Record<string, string> | undefined), ...(t === null ? {} : { authorization: "Bearer " + t }) } });
    const used = token, r = await go(used);
    if (r.ok && short && !(await short.enough(r.clone()))) {
      try { const full = await go(await fresh(used)); if (full.ok) return full; throw new Error(`The site answered ${full.status}.`); } catch (e) { short.without(e); return r; }
    }
    if (r.status !== 401 && r.status !== 403) return r;
    const code = ((await r.clone().json().catch(() => null)) as { code?: unknown } | null)?.code;
    if (code !== "device" && code !== "removed") return r;
    const again = await go(await fresh(used));
    if (again.status === 403 && ((await again.clone().json().catch(() => null)) as { code?: unknown } | null)?.code === "removed") throw new NotDevice();
    return again;
  };
}
