// Content-host configuration shared by the files Worker and its API binding.
// William supplies the new names and performs DNS/deploys. Empty values keep
// today's files routes; they do not enable hosted execution or rendering.
export type ContentEnvironment = "dev" | "prod";
export const LEGACY_CONTENT_ROOTS = Object.freeze(["cocalcusercontent.com", "cocalcusercontent.dev"]);
const legacyFiles = { dev: `https://files.${LEGACY_CONTENT_ROOTS[1]}`, prod: `https://files.${LEGACY_CONTENT_ROOTS[0]}` };
// agentOrigin: the in-browser agent's guest (Claude in this browser, design agent-in-tab d2), its own origin so that the
// person's Claude credential in its storage is out of the app's reach; it can never be on the content root (G-O1 below).
export const CONTENT_DOMAINS = Object.freeze({
  dev: { root: "", filesOrigin: "", runOrigin: "", renderOrigin: "", agentOrigin: "" },
  prod: { root: "", filesOrigin: "", runOrigin: "", renderOrigin: "", agentOrigin: "" },
});
export type ContentDomains = typeof CONTENT_DOMAINS;

// The role hosts on a content root.  A first label beginning "p-" is reserved there for the option 3 project pages,
// p-<26 base32> (web/cocalc-entry-worker; the security review U3): no role or other host may take a p- name, and no host on a content
// root is ever named by a person.
export const CONTENT_ROLES = Object.freeze([["filesOrigin", "files"], ["runOrigin", "run"], ["renderOrigin", "render"], ["agentOrigin", "agent"]] as const);
export const RESERVED_LABEL_PREFIX = "p-";
export const PROJECT_PAGE_LABEL = /^p-[a-z2-7]{26}$/;
/** What is wrong with a host the deployment serves on a content root: "" if nothing.  Allowed: a role host, exactly, and
 *  (wildcard true: only the project entry's own routes) "*", which answers only p-<k> (web/cocalc-entry-worker/worker.mjs
 *  HOST_RE).  Host names are compared in lower case, as routing does. */
export function contentHostProblem(host: string, root: string, wildcard = false): string {
  host = host.toLowerCase(); root = root.toLowerCase();
  if (!host.endsWith("." + root)) return `${host}: not on ${root}`;
  const label = host.slice(0, -root.length - 1);
  if (label === "*") return wildcard ? "" : `${host}: only the project entry's route is the wildcard`;
  if (label.startsWith(RESERVED_LABEL_PREFIX)) return `${host}: p- names on a content root are the project pages' (sec2 U3)`;
  if (!CONTENT_ROLES.some(([, role]) => role === label)) return `${host}: only the role hosts (${CONTENT_ROLES.map(([, r]) => r).join(", ")}) and the project pages are on a content root`;
  return "";
}

// All new values are exact origins, not URL prefixes or wildcard routes.
// roots remain different across environments; role hosts are fixed, and no
// hosted role is switched on by this preparation change.
export function checkContentDomains(config: ContentDomains = CONTENT_DOMAINS): string[] {
  const problems: string[] = [];
  for (const env of ["dev", "prod"] as const) {
    const c = config[env];
    if (c.root && (!/^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?\.(?:com|dev)$/.test(c.root) || !c.root.endsWith(env === "dev" ? ".dev" : ".com") || LEGACY_CONTENT_ROOTS.includes(c.root))) problems.push(`${env}: choose a dedicated ${env === "dev" ? ".dev" : ".com"} content root`);
    for (const [key, role] of CONTENT_ROLES) {
      if (!c[key]) continue;
      if (!c.root || c[key] !== `https://${role}.${c.root}`) problems.push(`${env}: ${key} must be the exact https ${role} origin under its content root`);
    }
    // (SEC G-O1, permanent: same-site pages can share a renderer process, so no host that runs people's script shares a
    //  root with the agent's guest, which holds the person's Claude credential. The content root always has such hosts:
    //  the option 3 project pages, p-<k>.<root>, run notebooks there. And no Public Suffix List listing will ever make
    //  its hosts separate sites (William, Dec 6 2026). So the guest is never on the content root.)
    if (c.agentOrigin) problems.push(`${env}: agentOrigin can never be on the content root: project pages (p-<k>) run people's code there (SEC G-O1)`);
  }
  if (config.dev.root && config.dev.root === config.prod.root) problems.push("dev and prod must use different content roots");
  return problems;
}
export function filesOrigin(env: ContentEnvironment, config: ContentDomains = CONTENT_DOMAINS): string {
  const problems = checkContentDomains(config);
  if (problems.length) throw new Error(problems.join("; "));
  return config[env].filesOrigin || legacyFiles[env];
}
/** The agent guest's origin for this environment, or "" while it has none (no legacy fallback: it is new). */
export function agentOrigin(env: ContentEnvironment, config: ContentDomains = CONTENT_DOMAINS): string {
  const problems = checkContentDomains(config);
  if (problems.length) throw new Error(problems.join("; "));
  return config[env].agentOrigin;
}
export const filesHost = (env: ContentEnvironment, config: ContentDomains = CONTENT_DOMAINS): string => new URL(filesOrigin(env, config)).hostname;
// Keep old raw download links working during the reviewed dual-host cutover.
export const filesHosts = (env: ContentEnvironment, config: ContentDomains = CONTENT_DOMAINS): string[] => [...new Set([new URL(legacyFiles[env]).hostname, filesHost(env, config)])];
// Until real-host isolation gates are reviewed,
// neither a pending root nor its role hosts are eligible output-shell sites.
export function forbiddenContentRoots(config: ContentDomains = CONTENT_DOMAINS): string[] {
  return [...LEGACY_CONTENT_ROOTS, ...Object.values(config).map((c) => c.root).filter(Boolean)];
}
