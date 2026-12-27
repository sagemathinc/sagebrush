// A space only looked at (/space/?embed=1&look=1): a version of it, as TimeTravel shows it (web/timetravel/space-look.ts).
// No code is run, not the viewer's own patterns and surfaces either (what this browser has of them from before is shown);
// nothing can be changed; and what a person left unsaved in the space as it is now isn't read, nor anything kept.
export const LOOK = typeof location !== "undefined" && new URLSearchParams(location.search).has("look");
export const NOT_RUN = "A past version isn't run.";
