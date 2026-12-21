// The Agents page's hooks (web/agents/page.ts): where an addition to the page registers, in a module of its own, rather
// than editing the page's modules. Each list is run in its order where its kind of addition goes; with none
// registered, the page is as it was.
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import type { SessionHost } from "../../workspace/agent-chat/session";
import type { Host } from "./pane";

/** An item of a chat's ⋯ menu in the chat list, before Delete: shown where `shows` says (always without it). */
export type SideMenuItem = { label: string; shows?: (t: Thread) => boolean; run: (t: Thread) => void };
/** A pane host for the artifacts it claims, asked before the page's own (notebook, board, 3D, LaTeX, file, text): it
 *  fills `h.el`, and sets on `h` what it can do (copy, flush, release, dispose, download), as mountHost's own do. */
export type PaneHost = { claims: (a: Artifact) => boolean; mount: (threadId: string, a: Artifact, h: Host) => void };

export const hooks = {
  /** Optional context supplied at send time, only for a paired chat. */
  preface: undefined as SessionHost["preface"],
  /** After the chat shown is drawn (renderThread), with that chat. */
  threadRender: [] as ((thread: Thread) => void)[],
  /** After the header is drawn (renderHeader), with the chat shown. */
  headerRender: [] as ((thread: Thread) => void)[],
  /** Once, as the page starts, after the composer and its attachments are mounted: the composer's element. */
  composerExtras: [] as ((composer: HTMLElement) => void)[],
  /** After the composer's draft changes. */
  draftChange: [] as (() => void)[],
  /** A chat's ⋯ menu's items. */
  sideMenuItems: [] as SideMenuItem[],
  /** The pane's hosts for kinds of artifact. */
  paneHosts: [] as PaneHost[],
};
