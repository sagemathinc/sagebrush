// The Agents page: what is open only to invited accounts for now (Claude and Codex in the browser, and hosts through this
// site), said to somebody signed in who isn't invited, where they'd use it. Only once the site itself has said so
// (workspace/linux-may.ts, ./relay-tokens.ts): not while it's asked, nor for want of an answer, nor on a site that has none
// of it to offer.
import { signedInAs } from "../../workspace/account";
import { linuxNotInvited } from "../../workspace/linux-may";

/** Whom to ask. (The site has no address of its own for this: one goes here once there is) */
const WHOM = "the person who told you about Sagebrush";
export const HOSTS_INVITATION = "Connecting a host through this site is";
export const invitation = (what: string): string => {
  const who = signedInAs();
  return `${who && `You're signed in as ${who}. `}${what} by invitation for now, and this account isn't invited. To be invited, ask ${WHOM}.`;
};
/** …for Claude and Codex in the browser; "" when there's nothing to say. */
export const linuxInvitation = (): string => (linuxNotInvited() ? invitation("Claude and Codex in the browser are") : "");
