#!/usr/bin/env bun
// The toolchain of every job that can write (a release's contents, a package registry through OIDC, ...) is pinned
// to exact versions, as its actions are pinned to commits (scripts/check-action-pins.mjs): an action's commit doesn't
// pin the node, npm or deno it then installs.  A job can write when its permissions, or else the workflow's, grant any
// `write`, or neither states any (the token's default is then the repository's setting, not this file).  In such a
// job, and in everything it delegates to, failing closed on what the guard can't resolve:
//   - each setup action (SETUP below) names its version input, an exact X.Y.Z string; an action whose name looks
//     like a toolchain setup and isn't in SETUP fails, so a new one is decided here;
//   - a local composite action (uses: ./...) and a local reusable workflow (jobs.<id>.uses: ./...) are read and
//     checked as part of the calling job, to a bounded depth; a remote reusable workflow, or a local action that
//     isn't composite, fails;
//   - no Actions cache is restored (actions/cache, actions/cache/restore, a setup action's cache): any job of the
//     repository can write one, a read-only job running unpinned code included;
//   - a container or service image is pinned by digest (@sha256:...);
//   - each command of a bash step (sh steps the same; pwsh and other shells: any installer word fails) is read after
//     its environment assignments and wrappers (sudo, env, time, nice, nohup, command, exec, timeout, xargs):
//       npm, pnpm, bun, yarn, npx, bunx, pip and deno take only the forms MODELLED below, a package fetched by name
//         at an exact version (name@X.Y.Z; pip: name==X.Y.Z, or a literal local path, or --require-hashes -r);
//       every other installer (corepack, uv, uvx, pipx, cargo, go, gem, conda, brew, apt-get, ...), a download piped
//         into a shell, eval and source, and a command named by a variable fail;
//       a package.json script run (npm/pnpm/bun run X) is read as a command; a repo shell script it runs is read;
//         any other repo file it runs (node, bun, python, deno) must be one REVIEWED below, whose text must not name
//         an installer; a file under build/ or release/ is this job's own output.
// Not covered: what a reviewed script's imports do, the runner image and the tools it has installed, and the
// dependencies a pinned package resolves (pip; npm's lockfile installs pin theirs).
//   bun scripts/check-release-toolchain.mjs [files...]   (default: .github/workflows/*.yml)
// scripts/test-check-release-toolchain.mjs runs it on planted workflows first.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, normalize, relative, isAbsolute } from "node:path";

const EXACT = /^\d+\.\d+\.\d+$/;
const DEPTH = 6;
// owner/repo of each setup action, and the input that names its version
export const SETUP = {
  "actions/setup-node": "node-version",
  "actions/setup-python": "python-version",
  "actions/setup-go": "go-version",
  "actions/setup-java": "java-version",
  "denoland/setup-deno": "deno-version",
  "oven-sh/setup-bun": "bun-version",
  "pnpm/action-setup": "version",
};
// how each setup action is kept from restoring an Actions cache: a cache is written by any job of the repository,
// a read-only one included (its permissions don't govern cache writes), so a job that can write restores none
const NO_CACHE = {
  "actions/setup-node": (w) => w.cache === undefined || w.cache === "" || "no cache input",
  "actions/setup-python": (w) => w.cache === undefined || w.cache === "" || "no cache input",
  "actions/setup-java": (w) => w.cache === undefined || w.cache === "" || "no cache input",
  "actions/setup-go": (w) => w.cache === false || w.cache === "false" || "cache: false (its default is true)",
  "denoland/setup-deno": (w) => w.cache === undefined || w.cache === false || w.cache === "false" || "no cache, or cache: false",
  "oven-sh/setup-bun": (w) => w["no-cache"] === true || w["no-cache"] === "true" || 'no-cache: "true" (it caches its download by default)',
  "pnpm/action-setup": () => true,
};
const CACHE_ACTIONS = new Set(["actions/cache", "actions/cache/restore"]);
const LOOKS_SETUP = /(^|\/)(setup-|action-setup|.*-toolchain)/;
// repo files a job that can write runs, reviewed: they fetch nothing at run time (their text is checked for an
// installer's name on every run, so a new one is reviewed again)
export const REVIEWED = {
  "scripts/wasm-artifact.mjs": "checks and copies an artifact this run built",
  "scripts/wasm-fetch.mjs": "downloads the pinned modules and checks each sha256 against wasm/pins.json",
  "scripts/release-versions.mjs": "reads package and project files",
  "scripts/build-cli.mjs": "bundles with the lockfile's tools; deno compile with the pinned deno (its runtimes are that deno's version)",
  "web/build.ts": "bundles with the lockfile's tools and the bundle just built",
  "web/test-cli-assets.mjs": "runs the bundle just built",
  "cdn/build.mjs": "bundles with the lockfile's tools",
  "cdn/smoke.mjs": "loads the bundle just built",
  "packages/sagebrush-board/build.mjs": "bundles with the lockfile's tsc",
};
const INSTALLER_TEXT = /(?:^|[\s"'`(,\[])(?:npm|npx|pnpm|yarn|bunx|pip3?|uvx?|pipx|corepack|cargo|gem|brew|apt-get|conda)["'`]?\s*,?\s*\[?\s*["'`]?(?:install|i|add|dlx|exec|ci|x)\b|\bnpx\s|\bbunx\s|\buvx\s/m;
const GENERATED = /^(build|release)\//;
const OTHER_INSTALLERS = new Set(["corepack", "uv", "uvx", "pipx", "cargo", "go", "gem", "conda", "mamba", "micromamba", "brew", "apt", "apt-get", "dnf", "yum", "apk", "snap", "choco", "winget", "nix", "nix-env", "sdk", "rustup", "volta", "nvm", "fnm", "asdf", "mise", "easy_install"]);
const ANY_INSTALLER = new Set([...OTHER_INSTALLERS, "npm", "npx", "pnpm", "yarn", "bun", "bunx", "pip", "pip3", "deno"]);
const WRAPPERS = new Set(["sudo", "env", "time", "nice", "nohup", "command", "exec", "timeout", "xargs", "stdbuf", "builtin"]);
const KEYWORDS = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "fi", "done", "esac", ";;"]);

function defaultFiles(root = ".") {
  const wf = join(root, ".github/workflows");
  return existsSync(wf) ? readdirSync(wf).sort().filter((f) => /\.ya?ml$/.test(f)).map((f) => join(wf, f)) : [];
}

// the permissions in force for a job: any write, or none stated at either level
export function canWrite(job, doc) {
  const p = job.permissions !== undefined ? job.permissions : doc.permissions;
  if (p === undefined || p === null) return true;
  if (typeof p === "string") return p === "write-all";
  return Object.values(p).some((v) => v === "write");
}

// the commands of a script, as bash splits them: words, quotes removed (a quoted string is one word, read only for
// its command substitutions), split at newlines, ; && || | & ( ) { } and backquotes, with each $(...) its own
// command; with each, the words of the commands piped into it (for a download piped into a shell)
function commands(script) {
  const out = [];
  let words = [];
  let word = null;
  let piped = [];
  let pipeNext = false;
  const subst = []; // for each open $(...): whether it began inside double quotes
  let quote = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = (pipe = false) => {
    endWord();
    if (words.length) out.push({ words, piped: pipeNext ? piped : [] });
    if (pipe) {
      piped = (pipeNext ? piped : []).concat(words);
      pipeNext = true;
    } else if (words.length) pipeNext = false;
    words = [];
  };
  const add = (c) => (word = (word ?? "") + c);
  const s = script.replace(/\\\n/g, " ");
  for (let i = 0; i < s.length; i++) {
    const c = s[i], two = s.slice(i, i + 2);
    if (quote === "'") {
      if (c === "'") quote = null;
      else add(c);
      continue;
    }
    if (c === "\\") {
      add(s[++i] ?? "");
      continue;
    }
    if (two === "${") {
      let depth = 0, j = i;
      for (; j < s.length; j++) {
        if (s[j] === "{") depth++;
        else if (s[j] === "}" && --depth === 0) break;
      }
      add(s.slice(i, j + 1));
      i = j;
      continue;
    }
    if (two === "$(" && s[i + 2] !== "(") {
      subst.push(quote === '"');
      quote = null;
      endCommand();
      i++;
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = null;
      else add(c);
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      word = word ?? "";
      continue;
    }
    if (c === "#" && word === null) {
      while (i < s.length && s[i] !== "\n") i++;
      endCommand();
      continue;
    }
    if (c === ")" && subst.length) {
      endCommand();
      if (subst.pop()) quote = '"';
      continue;
    }
    if (two === "&&" || two === "||") {
      endCommand();
      i++;
      continue;
    }
    if (c === "|") {
      endCommand(true);
      continue;
    }
    if ("\n;&(){}`".includes(c)) {
      endCommand();
      continue;
    }
    if (c === " " || c === "\t") {
      endWord();
      continue;
    }
    add(c);
  }
  endCommand();
  return out;
}

// a command's own words: environment assignments, wrappers (and their options) and shell keywords dropped
function strip(words) {
  let w = words.slice();
  for (;;) {
    if (w.length && KEYWORDS.has(w[0])) w = w.slice(1);
    else if (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w = w.slice(1);
    else if (w.length && WRAPPERS.has(w[0])) {
      const wrapper = w[0];
      w = w.slice(1);
      while (w.length && w[0].startsWith("-")) w = w.slice(["-n", "-u", "-I", "-L", "-P", "-s", "-k"].includes(w[0]) ? 2 : 1);
      if (wrapper === "timeout" && w.length && /^\d/.test(w[0])) w = w.slice(1);
    } else break;
  }
  return w;
}

const exactNpm = (spec) => {
  const m = spec.match(/^(@[^@/\s]+\/[^@\s]+|[^@\s]+)@(.+)$/);
  return !!m && EXACT.test(m[2]);
};
const literalLocal = (spec) =>
  !/[$`*?]|:\/\/|^git\+|@/.test(spec) && (/^(\.{1,2}\/|\/)/.test(spec) || spec.includes("/") || /\.(whl|tar\.gz|zip)$/.test(spec));
const exactPip = (spec) => {
  const m = spec.match(/^([A-Za-z0-9_.-]+(?:\[[A-Za-z0-9_,.-]+\])?)==(.+)$/);
  return (!!m && EXACT.test(m[2])) || literalLocal(spec);
};

class Checker {
  constructor(root) {
    this.root = root;
    this.errors = [];
    this.jobs = 0;
  }
  err(where, msg) {
    this.errors.push(`${where}: ${msg}`);
  }
  repoPath(p, cwd) {
    for (const base of [cwd, "."]) {
      const rel = normalize(join(base, p));
      if (!rel.startsWith("..") && !isAbsolute(rel) && existsSync(join(this.root, rel)) && statSync(join(this.root, rel)).isFile()) return rel;
    }
    return null;
  }

  job(where, job, doc, depth) {
    if (depth > DEPTH) return this.err(where, "nested past the guard's depth");
    this.jobs++;
    for (const [what, c] of [["container", job.container], ...Object.entries(job.services ?? {}).map(([n, s]) => [`service ${n}`, s])]) {
      if (c === undefined) continue;
      const image = typeof c === "string" ? c : c?.image;
      if (typeof image !== "string" || !/@sha256:[0-9a-f]{64}$/.test(image)) this.err(where, `${what} image ${JSON.stringify(image)} isn't pinned by @sha256 digest`);
    }
    if (typeof job.uses === "string") {
      if (!job.uses.startsWith("./")) return this.err(where, `a remote reusable workflow (${job.uses}) the guard can't read`);
      const path = job.uses.replace(/^\.\//, "").split("@")[0];
      if (!existsSync(join(this.root, path))) return this.err(where, `the reusable workflow ${path} isn't there`);
      const called = Bun.YAML.parse(readFileSync(join(this.root, path), "utf8"));
      // (called under the caller's permissions: every job of it is checked)
      for (const [n, j] of Object.entries(called?.jobs ?? {})) if (j && typeof j === "object") this.job(`${where} -> ${path}: job ${n}`, j, called, depth + 1);
      return;
    }
    this.steps(where, job.steps ?? [], depth, job.defaults?.run?.shell ?? doc.defaults?.run?.shell);
  }

  steps(where, steps, depth, shell) {
    steps.forEach((step, k) => {
      const at = `${where}, step ${k + 1}${step?.name ? ` (${step.name})` : ""}`;
      if (typeof step?.uses === "string") this.uses(at, step, depth);
      if (typeof step?.run === "string") this.run(at, step.run, step.shell ?? shell, ".", depth);
    });
  }

  uses(at, step, depth) {
    const u = step.uses;
    if (u.startsWith("docker://")) {
      if (!/@sha256:[0-9a-f]{64}$/.test(u)) this.err(at, `${u} isn't pinned by @sha256 digest`);
      return;
    }
    if (u.startsWith("./")) {
      if (depth >= DEPTH) return this.err(at, `the local action ${u} is nested past the guard's depth`);
      const dir = u.replace(/^\.\//, "").replace(/\/$/, "");
      const file = ["action.yml", "action.yaml"].map((f) => join(dir, f)).find((f) => existsSync(join(this.root, f)));
      if (!file) return this.err(at, `the local action ${u} has no action.yml`);
      const action = Bun.YAML.parse(readFileSync(join(this.root, file), "utf8"));
      if (action?.runs?.using !== "composite") return this.err(at, `the local action ${u} isn't composite (${action?.runs?.using}): the guard can't read what it runs`);
      return this.steps(`${at} -> ${file}`, action.runs.steps ?? [], depth + 1, undefined);
    }
    const repo = u.split("@")[0].split("/").slice(0, 2).join("/");
    if (CACHE_ACTIONS.has(u.split("@")[0])) return this.err(at, `${u.split("@")[0]} restores an Actions cache, which any job of the repository can have written`);
    const cacheOk = NO_CACHE[repo]?.(step.with ?? {});
    if (typeof cacheOk === "string") this.err(at, `${repo} may restore an Actions cache (which any job can have written): it needs ${cacheOk}`);
    const input = SETUP[repo];
    if (input !== undefined) {
      const v = step.with?.[input];
      if (v === undefined) this.err(at, `${repo} without ${input}: its default is whatever is current`);
      else if (typeof v !== "string" || !EXACT.test(v)) this.err(at, `${repo} ${input} ${JSON.stringify(v)} is not an exact X.Y.Z (a string)`);
    } else if (LOOKS_SETUP.test(repo)) {
      this.err(at, `${repo} looks like a toolchain setup the guard doesn't know: add its version input to SETUP`);
    }
  }

  run(at, script, shell, cwd, depth) {
    const sh = (shell ?? "bash").split(/\s+/)[0];
    if (!["bash", "sh"].includes(sh)) {
      // (a shell the guard doesn't parse: no installer may appear in it at all)
      for (const { words } of commands(script)) {
        const w = strip(words.map((x) => x.replace(/^&$/, "")).filter(Boolean));
        if (w.length && ANY_INSTALLER.has(w[0].split(/[\\/]/).pop().replace(/\.(exe|cmd)$/, ""))) this.err(at, `"${words.join(" ")}": an installer in a ${sh} step, which the guard doesn't parse`);
      }
      return;
    }
    for (const { words, piped } of commands(script)) {
      const w = strip(words);
      if (!w.length) continue;
      if (w[0] === "cd" && w[1] && !w[1].includes("$")) {
        cwd = normalize(join(cwd, w[1]));
        continue;
      }
      this.command(at, w, words, piped, cwd, depth);
    }
  }

  command(at, w, words, piped, cwd, depth) {
    const show = `"${words.join(" ")}"`;
    const bad = (msg) => this.err(at, `${show}: ${msg}`);
    const name = w[0].split("/").pop();
    const args = (from) => w.slice(from).filter((x) => !x.startsWith("-"));
    if (/^\$/.test(w[0])) return bad("a command named by a variable, which the guard can't resolve");
    if (["eval", "source", "."].includes(w[0])) {
      if (w[0] !== "eval" && w[1]) return this.file(at, w[1], [], cwd, depth, show);
      return bad("eval, which the guard can't read");
    }
    if (["sh", "bash", "zsh", "dash"].includes(name) && piped.some((x) => /^(curl|wget)$/.test(x.split("/").pop()))) return bad("a download piped into a shell");
    if (["sh", "bash", "zsh"].includes(name)) {
      if (w[1] === "-c" && w[2]) return this.run(at, w.slice(2).join(" "), "bash", cwd, depth + 1);
      const f = w.slice(1).find((x) => !x.startsWith("-"));
      return f ? this.file(at, f, [], cwd, depth, show) : bad("a shell reading its script from input, which the guard can't read");
    }
    if (OTHER_INSTALLERS.has(name)) return bad(`${name}, an installer the guard doesn't model`);
    const global = w.includes("-g") || w.includes("--global");
    const sub = w[1];
    const needExact = (specs, how = "name@X.Y.Z") => {
      if (!specs.length) return bad("no package named, which the guard can't resolve");
      for (const s of specs) if (!exactNpm(s)) bad(`fetches ${s}, not ${how}`);
    };
    const script = (pm, s) => this.packageScript(at, s, cwd, depth, show, pm);
    switch (name) {
      case "npm":
        if (["install", "i", "add"].includes(sub) && global) return needExact(args(2));
        if (sub === "ci" || ["publish", "view", "pack", "version", "whoami", "ls", "--version", "-v", "config", "help"].includes(sub)) return;
        if (sub === "exec") return needExact(args(2).slice(0, 1));
        if (["run", "run-script"].includes(sub)) return script("npm", args(2)[0]);
        if (["test", "start"].includes(sub)) return script("npm", sub);
        return bad(`npm ${sub ?? ""}, a form the guard doesn't model`);
      case "npx":
      case "bunx":
        return needExact(args(1).slice(0, 1));
      case "pnpm":
        if (["install", "i"].includes(sub) && !global && args(2).length === 0) return w.includes("--frozen-lockfile") ? undefined : bad("pnpm install without --frozen-lockfile");
        if (["add", "install", "i"].includes(sub) && global) return needExact(args(2));
        if (sub === "dlx") return needExact(args(2).slice(0, 1));
        if (["exec", "store", "--version", "-v", "publish", "pack", "why", "list", "ls"].includes(sub)) return;
        if (sub === "run") return script("pnpm", args(2)[0]);
        if (sub === "test") return script("pnpm", "test");
        if (sub && !sub.startsWith("-")) return script("pnpm", sub);
        return bad(`pnpm ${sub ?? ""}, a form the guard doesn't model`);
      case "yarn":
        if (sub === "global" && w[2] === "add") return needExact(args(3));
        return bad(`yarn ${sub ?? ""}, a form the guard doesn't model`);
      case "bun":
        if (["install", "i"].includes(sub) && !global && args(2).length === 0) return w.includes("--frozen-lockfile") ? undefined : bad("bun install without --frozen-lockfile");
        if (["add", "install", "i"].includes(sub) && global) return needExact(args(2));
        if (sub === "x") return needExact(args(2).slice(0, 1));
        if (["build", "test", "--version", "-v"].includes(sub)) return;
        if (sub === "run") return /[./]/.test(args(2)[0] ?? "") ? this.file(at, args(2)[0], [], cwd, depth, show) : script("bun", args(2)[0]);
        if (sub && !sub.startsWith("-")) return this.file(at, sub, [], cwd, depth, show);
        return bad(`bun ${sub ?? ""}, a form the guard doesn't model`);
      case "deno": {
        if (["install", "add", "upgrade", "outdated", "remove", "uninstall"].includes(sub)) return bad(`deno ${sub}, a form the guard doesn't model`);
        for (const a of w.slice(2)) if (/^(npm:|jsr:|https?:)/.test(a) && !/@\d+\.\d+\.\d+(\/|$)/.test(a)) bad(`fetches ${a}, not at an exact version`);
        const f = ["run", "compile", "test", "check"].includes(sub) ? args(2).find((a) => !/^(npm:|jsr:|https?:)/.test(a)) : null;
        return f ? this.file(at, f, [], cwd, depth, show) : undefined;
      }
    }
    // pip, pip3, a venv's bin/pip, python -m pip
    let i = -1;
    if (/^pip3?(\.\d+)?$/.test(name)) i = 1;
    else if (/^python3?(\.\d+)?$/.test(name) && w[1] === "-m" && /^pip3?$/.test(w[2])) i = 3;
    if (i >= 0) return this.pip(bad, w.slice(i));
    if (/^python3?(\.\d+)?$/.test(name)) {
      if (w[1] === "-m" || w[1] === "-c") return;
      return w[1] ? this.file(at, w[1], [], cwd, depth, show) : bad("python reading its program from input");
    }
    if (["node", "tsx", "ts-node"].includes(name)) {
      if (["-e", "-p", "--eval", "--print", "--version", "-v"].includes(w[1])) return;
      const f = w.slice(1).find((x) => !x.startsWith("-"));
      return f ? this.file(at, f, [], cwd, depth, show) : undefined;
    }
    // a repo file run directly (./x.sh, scripts/x.sh)
    if (w[0].includes("/") && !w[0].startsWith("/usr/") && !w[0].startsWith("/bin/")) return this.file(at, w[0], [], cwd, depth, show);
  }

  pip(bad, w) {
    const sub = w[0];
    if (["list", "show", "freeze", "--version", "check", "help"].includes(sub)) return;
    if (sub !== "install") return bad(`pip ${sub ?? ""}, a form the guard doesn't model`);
    const hashes = w.includes("--require-hashes");
    const SIMPLE = new Set(["-q", "--quiet", "-qq", "--no-deps", "--require-hashes", "--no-cache-dir", "--disable-pip-version-check", "--only-binary=:all:", "--no-build-isolation", "-U", "--upgrade", "--force-reinstall", "--no-index", "--isolated"]);
    for (let k = 1; k < w.length; k++) {
      const a = w[k];
      if (["-r", "--requirement", "-c", "--constraint"].includes(a)) {
        if (!hashes) bad(`${a} without --require-hashes: its packages' versions aren't the guard's to see`);
        k++;
      } else if (["-i", "--index-url", "--extra-index-url", "-f", "--find-links", "-e", "--editable", "-t", "--target", "--prefix", "--root", "--src"].includes(a)) {
        bad(`pip option ${a}, which the guard doesn't model (an index, a link, an editable install, a target)`);
        k++;
      } else if (a.startsWith("-")) {
        if (!SIMPLE.has(a)) bad(`pip option ${a}, which the guard doesn't model (an index, a link, an editable install)`);
      } else if (!exactPip(a)) bad(`fetches ${a}, not name==X.Y.Z or a literal local path`);
    }
    if (w.slice(1).every((a) => a.startsWith("-"))) bad("no package named, which the guard can't resolve");
  }

  packageScript(at, s, cwd, depth, show, pm) {
    if (!s) return this.err(at, `${show}: no script named`);
    const pj = this.repoPath("package.json", cwd);
    const body = pj && JSON.parse(readFileSync(join(this.root, pj), "utf8")).scripts?.[s];
    if (typeof body !== "string") return this.err(at, `${show}: ${pm} runs "${s}", which isn't a script of ${pj ?? "a package.json"} the guard can read`);
    if (depth >= DEPTH) return this.err(at, `${show}: nested past the guard's depth`);
    this.run(`${at} -> ${pj} "${s}"`, body, "bash", dirname(pj), depth + 1);
  }

  file(at, f, _args, cwd, depth, show) {
    if (/[$`*?]/.test(f)) return this.err(at, `${show}: runs ${f}, which the guard can't resolve`);
    const rel = this.repoPath(f, cwd);
    if (!rel) {
      const built = normalize(join(cwd, f));
      if (GENERATED.test(built) || GENERATED.test(normalize(f))) return;
      return this.err(at, `${show}: runs ${f}, which isn't a repo file the guard can read`);
    }
    if (/\.(sh|bash)$/.test(rel)) {
      if (depth >= DEPTH) return this.err(at, `${show}: nested past the guard's depth`);
      return this.run(`${at} -> ${rel}`, readFileSync(join(this.root, rel), "utf8"), "bash", dirname(rel), depth + 1);
    }
    if (!(rel in REVIEWED)) return this.err(at, `${show}: runs ${rel}, which isn't in the guard's REVIEWED list (a script it delegates to must fetch nothing at run time)`);
    if (INSTALLER_TEXT.test(readFileSync(join(this.root, rel), "utf8"))) this.err(at, `${show}: ${rel} is REVIEWED but now names an installer: review it again`);
  }
}

export function check(files, { root = "." } = {}) {
  const c = new Checker(root);
  for (const file of files) {
    const doc = Bun.YAML.parse(readFileSync(file, "utf8"));
    for (const [name, job] of Object.entries(doc?.jobs ?? {})) {
      if (!job || typeof job !== "object" || !canWrite(job, doc)) continue;
      c.job(`${relative(root, file) || file}: job ${name}`, job, doc, 0);
    }
  }
  return { errors: c.errors, jobs: c.jobs };
}

if (import.meta.main) {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : defaultFiles();
  const { errors, jobs } = check(files);
  for (const e of errors) console.log(e);
  console.log(errors.length ? `${errors.length} mutable or unresolved toolchain inputs in jobs that can write` : `ok: ${jobs} jobs that can write, every toolchain input exact (${files.length} workflows)`);
  process.exit(errors.length ? 1 : 0);
}
