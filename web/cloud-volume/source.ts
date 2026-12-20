// Cloud in the Files panel (plans/cloud-drive-interfaces.md §5, C1): the one interface the panel reads a Cloud volume
// through. The real source wraps the volume's HEAD and change feed (§3) and the format crate (§4); the panel and its
// tests use mock-source.ts until it lands. Writes (drops, saves, rm, restore) don't go through here in slice 1: they go
// through the host's plan/execute engine (C2).

/** A refusal or a failure, by kind, so the panel says it in words and never shows a part of a file as the whole of it. */
export type CloudError = "locked" | "offline" | "corrupt" | "missing" | "credential_expired" | "quota";

/** What a source throws (and a read's stream errors with): its kind, and words for the panel. */
export class CloudSourceError extends Error {
  constructor(public code: CloudError, message: string = CLOUD_ERROR_WORDS[code]) { super(message); }
}

/** The panel's words for each kind (a source may say more in `message`). */
export const CLOUD_ERROR_WORDS: Readonly<Record<CloudError, string>> = {
  locked: "This device can't open Cloud yet: approve it from a device that can",
  offline: "Cloud can't be reached (offline); what's kept on this device still opens",
  corrupt: "This file is damaged in Cloud: nothing of it is shown",
  missing: "Part of this file is missing in Cloud: nothing of it is shown",
  credential_expired: "Cloud's access ran out and couldn't be renewed: try again",
  quota: "This device's space for Cloud is full: keep fewer files here",
};

/** One file or folder in a volume, as of a generation (HEAD unless `at` was given). */
export type CloudEntry = {
  /** "/"-separated, from the volume's top ("/a/b.txt") */
  path: string;
  kind: "file" | "folder";
  /** bytes; a folder's: everything under it */
  size: number;
  mtime_ms: number;
  /** the generation that last changed it: conflict checks, and "the open file keeps its version" */
  version: number;
  /** how much of it is on this device: only "all" (every byte here and checked) opens offline */
  cache: "none" | "partial" | "all";
  /** kept on this device (it, or a folder above it): never evicted for room */
  pinned: boolean;
  /** downloading, or waiting to go up, with progress */
  transfer?: { dir: "down" | "up"; done: number; total: number };
  error?: CloudError;
};

/** A Trash entry: where it was, and when it went. */
export type CloudTrashEntry = CloudEntry & { trashed_ms: number; from_path: string };

/** A volume's state as the panel shows it: "locked" (no key on this device) is never shown as empty. */
export type CloudStatus = { state: "ok" | "offline" | "locked"; generation?: number };

export interface CloudSource {
  volumes(): Promise<{ vid: string; name: string }[]>;
  status(vid: string): Promise<CloudStatus>;
  head(vid: string): Promise<{ generation: number; snapshot: string }>;
  /** Told each time HEAD moves (the change feed); returns the unsubscribe. */
  onHead(vid: string, cb: (h: { generation: number; snapshot: string; device: string }) => void): () => void;
  /** One folder's entries, at HEAD or at generation `at`. */
  list(vid: string, path: string, at?: number): Promise<CloudEntry[]>;
  stat(vid: string, path: string, at?: number): Promise<CloudEntry | null>;
  /** A file's bytes (a range of them), at HEAD or at `at`: a stream whose error is a CloudSourceError. A credential
   *  that runs out mid-read is renewed inside the source, never surfaced unless renewal fails. */
  read(vid: string, path: string, opts?: { at?: number; start?: number; end?: number }): ReadableStream<Uint8Array>;
  versions(vid: string, path: string): Promise<{ generation: number; time_ms: number; size: number }[]>;
  trash(vid: string): Promise<CloudTrashEntry[]>;
  /** Keep (or stop keeping) a file or folder on this device. */
  keepOnDevice(vid: string, path: string, on: boolean): Promise<void>;
}
