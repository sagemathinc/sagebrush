// A pairing link handed over by the board page (pair-handoff.ts) taken as the page's own, before anything asks for one: the
// Agents page's first import, where it is the site's first page (elsewhere the notebook page is, and takes it).
import { adoptLink, pairLink } from "./pair-link";
import { takeHandoff } from "./pair-handoff";

if (typeof location !== "undefined" && !pairLink() && !location.search && !location.hash) { const l = takeHandoff(location.pathname); if (l) adoptLink(l); }
