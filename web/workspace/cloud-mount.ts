// The page's ?cloud= hook (DEV): mount a cloud volume on one folder of this workspace and keep it in sync
// (cloud-volume.ts). `?cloud=new` makes a volume and puts its id in the address; `?cloud=<vid>` opens one. The
// passphrase unlocks the volume's key file (an interim, DEV-only path until A3; A0 §1): the page says plainly what it
// protects, and refuses a weak one when it makes a volume (the core refuses a weak KDF on its own).
import { CloudClient } from "./cloud-client.ts";
import { pageDevice } from "./cloud-device.ts";
import type { Core } from "./cloud-core.ts";
import { VolumeSync, type BaseStore, type Files, type SyncState } from "./cloud-volume.ts";
import { withoutHistories } from "./tt-hidden.ts";

/** What the page tells the person before they choose or type a passphrase. */
export const PASSPHRASE_COPY =
  "Your passphrase plus your account unlocks this drive. Anyone with both can read its files, and anyone who can read " +
  "its key file can try to guess the passphrase, so choose a long one that you use nowhere else. If you lose it, the " +
  "files in the drive can't be recovered.";

/** Why `p` is too weak for a new volume's key, or null. A long passphrase passes on length alone; a shorter one needs
 *  12 characters or more from at least three kinds (lower case, upper case, digits, other). */
export function passphraseProblem(p: string): string | null {
  const s = p.normalize("NFC");
  if (s.trim() !== s) return "Leading or trailing spaces are easy to lose: remove them.";
  const chars = [...s];
  if (chars.length >= 20) return new Set(chars).size >= 8 ? null : "Use more different characters.";
  if (chars.length < 12) return "Use at least 12 characters (20 or more if it's words).";
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\p{Nd}/u, /[^\p{Ll}\p{Lu}\p{Nd}]/u].filter((r) => r.test(s)).length;
  return kinds >= 3 ? null : "Mix upper and lower case, digits and symbols, or use 20 characters or more.";
}

export type MountHost = {
  core: Core;
  client?: CloudClient;
  /** the folder the volume is mounted on (made if missing), as Files; or, per volume, the folder for a volume id (each
   *  volume its own, so one volume's files never reach another) */
  files: Files | ((vid: string) => Promise<Files>);
  /** asked before the first sync of this folder with a volume this device didn't just make, when the folder
   *  already holds files: they would all go up to it. False (or no answer) and nothing is mounted. */
  confirmFirstSync?(o: { vid: string; files: number }): Promise<boolean>;
  /** this device's name in conflict copies */
  device: string;
  /** asks for the passphrase, showing PASSPHRASE_COPY; null if the person cancels. `again` names the last problem */
  askPassphrase(o: { creating: boolean; again?: string }): Promise<string | null>;
  /** puts the new volume's id in the address (?cloud=<vid>), without a reload */
  setVolumeInUrl?(vid: string): void;
  onState?(s: SyncState): void;
  /** where each volume's sync base is kept (the page's localStorage by default; tests give their own) */
  store?: BaseStore;
};

/** The volume `?cloud=` names: "new", a volume id, or null when absent or not one. */
export function cloudParam(search: string): "new" | string | null {
  const v = new URLSearchParams(search).get("cloud");
  return v === "new" || (v !== null && /^[a-z2-7]{26}$/.test(v)) ? v : null;
}

/** Mount the volume `param` names on `host.files` and start syncing; null if the person cancels. A wrong passphrase
 *  asks again (three times), a weak one for a new volume too. */
export async function mountCloud(param: "new" | string, host: MountHost): Promise<{ vid: string; sync: VolumeSync } | null> {
  const client = host.client ?? new CloudClient("", { device: pageDevice });
  const creating = param === "new";
  let again: string | undefined;
  for (let tries = 0; tries < 3; tries++) {
    const pass = await host.askPassphrase({ creating, ...(again ? { again } : {}) });
    if (pass === null) return null;
    if (creating) {
      const weak = passphraseProblem(pass);
      if (weak) {
        again = weak;
        continue;
      }
    }
    try {
      const vid = creating ? await VolumeSync.create(client, host.core, pass) : param;
      if (creating) host.setVolumeInUrl?.(vid);
      const repo = withoutHistories(await VolumeSync.open(client, host.core, vid, pass));
      const files = typeof host.files === "function" ? await host.files(vid) : host.files;
      const sync = new VolumeSync(files, { vid, client, repo, device: host.device, ...(host.store ? { store: host.store } : {}) });
      // (a volume opened on this folder for the first time: whatever it already holds would be uploaded to it, so say how
      // much and ask first; a volume this device just made starts from its own folder)
      if (!creating && !sync.hasBase()) {
        const skipped = new Set<string>();
        const n = (await files.list(skipped)).size + skipped.size;
        if (n > 0 && !(await host.confirmFirstSync?.({ vid, files: n }))) return null;
      }
      if (host.onState) sync.onState(host.onState);
      void sync.start();
      return { vid, sync };
    } catch (e) {
      if ((e as { kind?: string })?.kind === "BadKey") {
        again = "That passphrase doesn't open this drive.";
        continue;
      }
      throw e;
    }
  }
  return null;
}
