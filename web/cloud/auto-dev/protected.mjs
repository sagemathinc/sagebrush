// The core paths an automatic bump never carries to DEV by itself: one list, read by the bump PR's body (what it
// explains) and by the merge predicate (what it refuses), computed from git, never from the body's text.
//   OVERLAY_DIRS: the directories build-release.sh replaces with this repository's own copies (its DIRS; a test holds
//     the two equal), so a core change there doesn't ship through core.lock and needs a cloud port first;
//   PROTECTED: those, and web/share (ruled in: core's copy ships as it is, and a change there reaches DEV only through
//     a person).  A Durable Object class or migration is declared in the site's config, web/cloud/site/cloudflare.config.ts:
//     a core change there is under web/cloud/site above, and a cloud change there is the deploy's drift stop.
// Listed with rename detection off, so a rename is its deletion and its addition, and deletions are listed.
export const OVERLAY_DIRS = ["web/cloud/site", "web/cloud/files", "web/cloud/sync", "web/cloud/lti", "web/cloud/fund"];
export const PROTECTED = [...OVERLAY_DIRS, "web/share"];
