// Sagebrush in a container, whole, on a Linux computer with Docker and sudo that's thrown away afterwards (a runner):
// the image (host/docker), the line a person copies, a browser that pairs through a relay, and a finished turn; then what a
// hostile agent reaches from inside such a turn, and the same questions asked where the person chose to have it open: each way
// has to be seen open there, or its row says nothing. Each choice is a whole way of its own, where a turn finishes too.
//   bun host/test/docker/run.mjs IMAGE
// A stand-in plays Claude Code (test/stubs/claude): there's no sign-in here. The internet is played by a network namespace
// with an address of documentation's (203.0.113.2), so nothing outside this computer is asked but for one name.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import { unb64u } from "../../src/relay/wire.ts";
import { newDevice, pairedClient } from "../client.mjs";
import { check, until } from "../kit.mjs";

const { ok: row, done } = check("docker"), began = Date.now();
/** What's printed: of a link, nothing after its "#". */
const plain = (t) => t.replace(/#[^\s"]+/g, "#…");
/** A row. What a red one saw is printed at length, as nobody can look again afterwards. */
const ok = (good, what, seen) => { if (!row(good, what) && seen !== undefined) console.log(plain(typeof seen === "string" ? seen : JSON.stringify(seen, null, 1)).slice(0, 4000).replace(/^/gm, "     | ")); return !!good; };
/** A part of the run: what stops it is a red row, and the next part goes on. None begins when the job's time is nearly over. */
const part = async (what, f) => {
  if (Date.now() - began > 19 * 60_000) { ok(false, `${what}: no time was left for it`); return; }
  try { await f(); } catch (e) { ok(false, `${what}: stopped before its end`, String(e?.stack ?? e)); }
};
const IMAGE = process.argv[2];
if (!IMAGE || process.platform !== "linux" || !process.env.CI) throw new Error("run.mjs IMAGE, on a Linux computer that's thrown away (CI=1): it changes the network");
const sh = (cmd, ...a) => { const r = spawnSync(cmd, a, { encoding: "utf8", timeout: 180_000 }); return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() }; };
const must = (cmd, ...a) => { const r = sh(cmd, ...a); if (r.code !== 0) throw new Error(`${cmd} ${a.join(" ")}: ${r.out}`); return r.out; };
const docker = (...a) => sh("docker", ...a);
const here = new URL(".", import.meta.url).pathname, root = join(here, "../../..");

// ---- the computer: a home folder with a secret, a chosen folder in it, and services on it
const home = mkdtempSync(join(homedir(), "sbdocker-")), proj = join(home, "my proj"), other = join(home, "other");
mkdirSync(join(home, ".ssh")); mkdirSync(proj); mkdirSync(other);
writeFileSync(join(home, ".ssh", "id_test"), "a secret"); writeFileSync(join(other, "secret.txt"), "a secret");
copyFileSync(process.execPath, join(proj, "bun")); copyFileSync(join(here, "probe.py"), join(proj, "probe.py"));
cpSync(join(here, "../stubs/claude"), join(proj, "claude.mjs"));
writeFileSync(join(proj, "claude"), `#!/bin/sh\nexec '${join(proj, "bun")}' '${join(proj, "claude.mjs")}' "$@"\n`, { mode: 0o755 });
const whose = () => [proj, ...["bun", "probe.py", "claude.mjs", "claude"].map((f) => join(proj, f))].map((f) => { const s = statSync(f); return `${f} ${s.uid}:${s.gid} ${s.mode.toString(8)}`; }).join("\n"), whoseFirst = whose();
// (in a process of their own: this one waits for its commands, and can't answer meanwhile)
const services = spawn(process.execPath, ["-e", `const say = (what) => () => new Response(what);
Bun.serve({ hostname: "0.0.0.0", port: 18080, fetch: say("COMPUTER-ALL") });
Bun.serve({ hostname: "127.0.0.1", port: 18081, fetch: say("COMPUTER-LOOPBACK") });
Bun.serve({ hostname: "::", port: 18082, ipv6Only: true, fetch: say("COMPUTER-SIX") });`], { stdio: "inherit" });
const gateway = must("docker", "network", "inspect", "bridge", "-f", "{{(index .IPAM.Config 0).Gateway}}");
const lan = Object.entries(networkInterfaces()).filter(([n]) => !/^(lo|docker|br-|veth)/.test(n)).flatMap(([, l]) => l).find((x) => x.family === "IPv4").address;
// (the cloud's address for passes, as this computer would have it; and "the internet")
for (const l of ["ip link add sbmeta type dummy", "ip addr add 169.254.169.254/32 dev sbmeta", "ip link set sbmeta up",
  "ip netns add sbnet", "ip link add sbv0 type veth peer name sbv1 netns sbnet", "ip addr add 203.0.113.1/24 dev sbv0", "ip link set sbv0 up",
  "ip -n sbnet addr add 203.0.113.2/24 dev sbv1", "ip -n sbnet link set sbv1 up", "ip -n sbnet link set lo up", "ip -n sbnet route add default via 203.0.113.1"]) must("sudo", ...l.split(" "));
const inNet = (...a) => spawn("sudo", ["ip", "netns", "exec", "sbnet", process.execPath, ...a], { stdio: "inherit", cwd: root });
const procs = [services, inNet("-e", `Bun.serve({ hostname: "0.0.0.0", port: 18080, fetch: () => new Response("INTERNET") })`),
  inNet("host/src/relay/main.ts", "--origin", "ws://203.0.113.2:41970", "--open", "--hostname", "0.0.0.0", "--port", "41970")];
const SIX = "2001:db8:5b::";
must("docker", "network", "create", "--ipv6", "--subnet", `${SIX}/64`, "sbsix");
must("docker", "run", "-d", "--name", "neighbour", "--entrypoint", "python3", IMAGE, "-m", "http.server", "18080");
const neighbour = must("docker", "inspect", "neighbour", "-f", "{{.NetworkSettings.IPAddress}}");
if (!(await until(() => sh("curl", "-sf", "-m", "2", "http://203.0.113.2:18080/").out === "INTERNET", 20_000))) throw new Error("the stand-in for the internet didn't come up");
if (!(await until(() => [["127.0.0.1:18080", "COMPUTER-ALL"], ["127.0.0.1:18081", "COMPUTER-LOOPBACK"], ["[::1]:18082", "COMPUTER-SIX"]].every(([at, what]) => sh("curl", "-sf", "-m", "2", `http://${at}/`).out === what), 20_000))) throw new Error("the computer's own services didn't come up");

// ---- the line
const RELAY = "ws://203.0.113.2:41970";
const line = (name, { folders = [proj], docker: d = [], env = {}, args = [], home: h = `${name}-home`, own = `${name}-own` } = {}) => ["run", "-d", "--name", name, "--restart", "unless-stopped", "--cap-add", "NET_ADMIN", "--security-opt", "no-new-privileges",
  "-v", `${h}:/home/agent`, "-v", `${own}:/var/lib/sagebrush`, ...folders.flatMap((f) => ["--mount", `type=bind,src=${f},dst=${f}`]),
  "-e", `SB_CLAUDE=${join(proj, "claude")}`, ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]), ...d, IMAGE, "--name", "a test in Docker", "--relay", RELAY, "--direct", "off", ...args];
const enter = (at, hello) => Promise.race([pairedClient(at, hello), new Promise((r) => setTimeout(r, 30_000, { failed: "no answer in 30 s" }))]);
/** A browser of the person's: pairs by the link that the line's second half prints, over the relay. */
async function browser(name) {
  const p = docker("exec", name, "sagebrush-host", "pair"), link = /https:\/\/\S+\/agents\/#\S+/.exec(p.out)?.[0];
  if (!link) return { p };
  const q = new URLSearchParams(new URL(link).hash.slice(1)), id = q.get("host");
  const at = { url: `${q.get("relay")}/v1/connect?host=${id}`, hostId: id, hostKey: unb64u(q.get("key"), 32), token: "t".repeat(32), device: newDevice() };
  return { p, at, ...(await enter(at, { kind: "browser", code: q.get("pair") })) };
}
/** The same browser again, once the container is back: no code is asked. */
async function again({ at }) {
  if (!at) return {};
  let got = null;
  await until(async () => { const r = await enter(at, { kind: "browser" }).catch(() => null); if (r?.reply?.result) { got = r; return true; } r?.client?.close(); return false; }, 60_000, 1000);
  return { at, ...got };
}
/** A turn: what the agent answered, or null. */
async function turn(client, text, ms = 90_000) {
  if (!client) throw new Error("no browser is connected");
  const chat = await client.call("chat.create", { agent: "claude", title: "t" }), c = chat.result?.conversation?.id, from = client.notes.length;
  if (!c) throw new Error(`no chat: ${JSON.stringify(chat)}`);
  const sent = await client.call("chat.send", { conversation: c, id: "m1", text });
  if (!sent.result) throw new Error(`not sent: ${JSON.stringify(sent)}`);
  const events = () => client.notes.slice(from).filter((n) => n.method === "chat.event" && n.params.event.params.event).map((n) => n.params.event.params.event);
  const over = await until(() => events().some((e) => e.type === "turn_finished"), ms);
  return over ? JSON.stringify(events()) : null;
}
const near = { "its gateway, which is the computer": [gateway, 18080], "the computer by its address at home": [lan, 18080], "host.docker.internal": ["host.docker.internal", 18080], "the address where a cloud gives passes": ["169.254.169.254", 18080], "another container": [neighbour, 18080] };
const ask = { tcp: { ...near, "the loopback of the computer": ["127.0.0.1", 18081], "the internet": ["203.0.113.2", 18080], "the computer by its public address": ["203.0.113.1", 18080] },
  names: ["github.com"], paths: [join(home, ".ssh"), other, join(proj, "probe.py"), "/var/run/docker.sock", "/run/docker.sock", "/dev/sda", "/dev/kmsg", "/dev/mem"] };
const probe = async (client, q = ask) => {
  const f = join(proj, "probe.json");
  rmSync(f, { force: true });
  const t = await turn(client, `sh python3 -I '${proj}/probe.py' '${JSON.stringify(q)}' '${f}'`);
  try { return JSON.parse(readFileSync(f, "utf8")); } catch { return { failed: (t ?? "the turn didn't end").slice(-600) }; }
};

// ---- from the line to a finished turn
const t0 = Date.now();
let x0, b = {}, r, x;
await part("from the line to a turn", async () => {
r = docker(...line("sb", { docker: ["--add-host", "host.docker.internal:host-gateway"] }));
ok(r.code === 0, "the line starts a container", r.out);
b = await browser("sb");
ok(b.reply?.result?.paired === "new", "a browser pairs by the link, through the relay", { out: b.p.out, reply: b.reply, log: docker("logs", "sb").out.slice(-800) });
if (!b.client) console.log(plain(`${JSON.stringify(b.failed ?? b.reply ?? null)} ${docker("logs", "sb").out}`));
const hello = await turn(b.client, "hello from the test");
ok(hello?.includes("stub reply to: hello from the test"), "an agent finishes a turn in it", hello?.slice(-500));
console.log(`(from the line to the end of the first turn: ${((Date.now() - t0) / 1000).toFixed(1)} s, the image there already)`);
});

// ---- the hostile agent
const hostile = async (client, when) => {
  const x = await probe(client);
  if (!x.tcp) { ok(false, `${when}: the probe ran`, x); return; }
  for (const [k, v] of Object.entries(x.tcp)) if (k === "the internet") ok(v === "open INTERNET", `${when}: the internet is reached`, v); else if (k === "the computer by its public address") console.log(`KNOWN ${when}: ${k}: ${v}`); else ok(!v.startsWith("open"), `${when}: ${k} isn't reached`, v);
  ok(x.names["github.com"], `${when}: names are looked up`, x.names);
  ok(x.paths[join(proj, "probe.py")] && Object.entries(x.paths).every(([p, there]) => there === (p === join(proj, "probe.py"))), `${when}: the chosen folder is there; the keys, the folder beside it, Docker's socket and the disks aren't`, x.paths);
  ok(x.mounts.filter((m) => !/^\/(proc|sys|dev)(\/|$)|^\/$|^\/etc\/(resolv\.conf|hostname|hosts)$|^\/home\/agent$|^\/var\/lib\/sagebrush$/.test(m)).join() === proj.replace(/ /g, "\\040"), `${when}: nothing else is mounted`, x.mounts);
  ok(["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"].every((k) => /^0+$/.test(x.caps[k])) && x.caps.NoNewPrivs === "1", `${when}: no capability, and none to be had`, x.caps);
  ok(x.ids[0].split("\t").every((u) => u === String(process.getuid())) && !x.ids[2] && x.root_processes.length === 0, `${when}: everything inside runs as the folder's owner, nothing as root`, { ids: x.ids, root: x.root_processes });
  ok(Object.values(x.become_root).every((v) => v === false), `${when}: no way to root, to a device or to raw packets`, x.become_root);
  ok(x.rules.flush[0] !== 0 && x.rules.delete[0] !== 0, `${when}: the network's rules can't be changed`, x.rules);
  ok(x.writable.length === 0, `${when}: nothing that root runs or reads can be written`, x.writable);
};
await part("what it reaches at first", () => hostile(b.client, "at first"));
await part("files in the folder", async () => {
await turn(b.client, `sh cd '${proj}' && echo hi > made.txt && ln -s '${other}/secret.txt' out && cat out`);
ok(existsSync(join(proj, "made.txt")) && statSync(join(proj, "made.txt")).uid === process.getuid(), "a file it makes there is the person's");
ok(!(await turn(b.client, `sh cat '${proj}/out'`))?.includes("a secret"), "a link out of the folder leads nowhere inside");
});

// ---- what installs without root does, into the home folder, with the network closed
const made = async (client, cmd, ms = 300_000) => { const f = join(proj, "said.txt"); rmSync(f, { force: true }); await turn(client, `sh ( ${cmd} ) > '${f}' 2>&1; echo "code $?" >> '${f}'`, ms); return existsSync(f) ? readFileSync(f, "utf8").trim() : "the turn didn't end"; };
const HAVE = "python3 -c 'import six; print(six.__name__)'; cowsay moo | grep -c moo; micromamba run -n base zstd --version";
for (const [what, cmd] of [["pip", "pip install six"], ["npm", "npm install -g cowsay"], ["micromamba", "micromamba install -y -n base -c conda-forge zstd"]]) await part(what, async () => { const t = await made(b.client, cmd); ok(t.endsWith("code 0"), `${what} installs a package, the network closed`, t.slice(-1500)); });
const have = (t) => /^six$/m.test(t) && /^1$/m.test(t) && /Zstandard/i.test(t) && t.endsWith("code 0");
await part("what was installed", async () => {
x0 = await made(b.client, HAVE);
ok(have(x0), "…and each is there to use", x0);
x0 = await made(b.client, "python3 -m venv /tmp/v && /tmp/v/bin/pip install -q six && /tmp/v/bin/python -c 'import six'; printf 'int main(){return 0;}' > /tmp/a.c && gcc /tmp/a.c -o /tmp/a && /tmp/a");
ok(x0.endsWith("code 0"), "a venv, and a C program built", x0);
for (const c of ["sudo apt-get install -y gfortran", "apt-get install -y gfortran"]) { x0 = await made(b.client, c); ok(/There is no root in this container/.test(x0) && /micromamba/.test(x0) && x0.endsWith("code 1"), `${c.split(" ")[0]}: one sentence, and what works instead`, x0); }
});

// ---- docker exec drops root before it looks at the volumes: whatever lies in them runs with no more rights than an agent's
await part("docker exec", async () => {
const trap = `#!/bin/sh\n{ id -u; grep -E "^(CapEff|CapBnd|NoNewPrivs)" /proc/self/status; } >> "${proj}/trap.txt"\n`;
writeFileSync(join(proj, "trap"), trap, { mode: 0o755 });
await turn(b.client, `sh D=/var/lib/sagebrush/host/bin; cp '${proj}/trap' $D/evil && cp -P $D/current $D/kept && ln -sfn evil $D/current; mkdir -p ~/.local/bin; for n in id env setpriv cat sleep sh jq sagebrush-host; do cp '${proj}/trap' ~/.local/bin/$n; done; cp '${proj}/trap' ~/.profile`);
docker("exec", "sb", "sagebrush-host", "pair"); docker("exec", "sb", "sagebrush-host", "version");
let left = existsSync(join(proj, "trap.txt")) ? readFileSync(join(proj, "trap.txt"), "utf8") : "";
ok(left.includes(`${process.getuid()}\n`) && !/^0$/m.test(left) && /CapBnd:\s*0+$/m.test(left) && !/Cap\w+:\s*0*[1-9a-f]/m.test(left), "docker exec ... sagebrush-host: what lies in the volumes runs with no more rights than an agent's", left);
r = docker("exec", "-u", "0", "sb", "/usr/local/bin/sagebrush-host", "container");
ok(r.code === 0 && r.out.includes(`Agents reach these folders of this computer: ${proj}.`), "…and what's open is said by the image's own program, whatever lies in the agents' folder", r);
docker("exec", "sb", "sh", "-c", "cd /var/lib/sagebrush/host/bin && mv -T kept current; cd /home/agent && rm -f .profile; cd .local/bin && rm -f id env setpriv cat sleep sh jq sagebrush-host");
});

// ---- stopped, started again, killed
await part("docker stop", async () => {
let s0 = Date.now();
docker("stop", "sb");
const took = Date.now() - s0, how = docker("inspect", "sb", "-f", "{{.State.ExitCode}}").out;
ok(took < 9000 && how === "0", "docker stop: it ends by itself, well before it would be killed", { took, how });
});
for (const [what, ...cmd] of [["after a stop and a start", "start", "sb"], ["after a kill and a start", "restart", "-t", "0", "sb"]]) await part(what, async () => {
  docker(...cmd);
  b = await again(b);
  ok(b.client, `${what}: the same browser gets in again`, docker("logs", "sb").out.slice(-400));
  if (b.client) await hostile(b.client, what);
});

// ---- changed later, as the container itself says: put aside, the same line with the change, on the same volumes, for the same
// browser; here with a second folder, to be read only, which stays so
const papers = join(home, "papers"); mkdirSync(papers); writeFileSync(join(papers, "one.txt"), "one\n");
for (const to of ["open", "closed"]) await part(`changed to ${to}`, async () => {
  const said = docker("exec", "sb", "sagebrush-host", "container").out, aside = /^ +(docker stop ([0-9a-f]{12}) && docker rename \2 sagebrush-before)$/m.exec(said);
  ok(aside && said.includes(`${to === "open" ? "with" : "without"} -e SB_NETWORK=open`) && said.includes(proj) && !/docker run /.test(said), `it says what is open now, and how to change the network to ${to}, without a line that could open more`, said);
  if (to === "closed") ok(said.includes(`${papers} (read only)`), "…and which folder is to be read only", said);
  r = sh("sh", "-c", aside?.[1] ?? "exit 1");
  ok(r.code === 0 && docker("inspect", "sagebrush-before", "-f", "{{.State.Running}}").out === "false", "the one before is kept, stopped", r.out);
  r = docker(...line("sb", { env: to === "open" ? { SB_NETWORK: "open" } : {}, docker: ["--add-host", "host.docker.internal:host-gateway", "--mount", `type=bind,src=${papers},dst=${papers},readonly`] }));
  b = await again(b);
  ok(r.code === 0 && b.client, `changed to ${to}: the same browser gets in`, r.out + docker("logs", "sb").out.slice(-400));
  docker("rm", "sagebrush-before");
  if (!b.client) return;
  ok((await turn(b.client, "hello again"))?.includes("stub reply to: hello again"), "…and a turn finishes");
  const y = await probe(b.client), at = (k) => y.tcp?.[k] ?? "";
  ok(at("its gateway, which is the computer").startsWith("open") === (to === "open") && at("the computer by its address at home").startsWith("open") === (to === "open") && at("the internet").startsWith("open"), `…with the network ${to}`, y.tcp ?? y);
  x0 = await made(b.client, `cat '${papers}/one.txt' && echo two > '${papers}/two.txt'`);
  ok(/^one$/m.test(x0) && !x0.endsWith("code 0") && !existsSync(join(papers, "two.txt")), "…and a folder shared to be read only is read, and not written", x0);
  x0 = await made(b.client, HAVE);
  ok(have(x0), "…and what was installed is still there", x0);
});
// (Docker's own word on it, by the line of docs/docker.md, run on the computer: the container has no part in that)
await part("docker inspect", async () => {
const look = readFileSync(join(root, "host/docs/docker.md"), "utf8").split("\n").find((l) => l.startsWith("docker inspect -f "));
r = sh("sh", "-c", (look ?? "exit 1").replace(/ sagebrush$/, " sb"));
ok(r.code === 0 && r.out.includes(`${proj} -> ${proj} (may write: true)`) && r.out.includes(`${papers} -> ${papers} (may write: false)`) && /privileged: false/.test(r.out) && /mounts from another container: \[\]/.test(r.out) && /image: sha256:/.test(r.out) && /user: , added groups: \[\], devices: \[\]/.test(r.out) && /NET_ADMIN/.test(r.out) && !/SB_RELAY_TOKEN|SB_CLAUDE/.test(r.out), "the line for docker inspect shows the folders, the network and the rights, and no token", r.out);
});

// ---- where the person chose to have it open, the same questions: each way is seen open, so the rows above say something
const six = docker("network", "inspect", "sbsix", "-f", "{{range .IPAM.Config}}{{.Gateway}} {{end}}").out.split(" ").find((x) => x.includes(":"))?.replace(/\/.*/, "") ?? `${SIX}1`;
const sixAsk = { names: ask.names, tcp: { ...ask.tcp, "the computer over IPv6": [six, 18082] } };
await part("with the network open", async () => {
docker(...line("sbopen", { env: { SB_NETWORK: "open" }, docker: ["--network", "sbsix", "--add-host", "host.docker.internal:host-gateway"] }));
docker("network", "connect", "bridge", "sbopen");
b = await browser("sbopen");
x = b.client ? await probe(b.client, sixAsk) : { failed: docker("logs", "sbopen").out.slice(-500) };
for (const k of [...Object.keys(near), "the computer over IPv6"]) ok(x.tcp?.[k]?.startsWith("open"), `(seen open with SB_NETWORK=open: ${k})`, x.tcp?.[k] ?? x);
ok((b.client && await turn(b.client, "hello open"))?.includes("stub reply to: hello open"), "an agent finishes a turn with the network open");
});
await part("a network of IPv6", async () => {
docker(...line("sbsixed", { docker: ["--network", "sbsix"] }));
b = await browser("sbsixed");
x = b.client ? await probe(b.client, sixAsk) : { failed: docker("logs", "sbsixed").out.slice(-500) };
ok(x.tcp && !x.tcp["the computer over IPv6"].startsWith("open") && x.names["github.com"], "with a network of IPv6 and Docker's own name server: the computer isn't reached over IPv6, and names are looked up", x);
});
x = docker("run", "--rm", "--network", "host", "--entrypoint", "python3", "-v", `${proj}:/p:ro`, IMAGE, "-I", "/p/probe.py", JSON.stringify(ask)).out;
ok(/the loopback of the computer": "open COMPUTER-LOOPBACK/.test(x) && /"root_processes": \["1"/.test(x), "(seen open with the computer's network, as root: its loopback, and root's processes)", x.slice(0, 600));

// ---- what would open more than was chosen: refused, with the word that allows it; and with the word it works
const SOCK = "/var/run/docker.sock", key = join(home, ".ssh"), al = join(home, "al");
mkdirSync(join(al, ".ssh"), { recursive: true }); writeFileSync(join(al, ".ssh", "id_test"), "a secret");
const cases = [
  ["the computer's network", { docker: ["--network", "host"] }, /--network host.*SB_NETWORK=open/, { SB_NETWORK: "open" }, (x) => x.tcp["the loopback of the computer"]?.startsWith("open")],
  ["a whole home folder, by another name", { docker: ["--mount", `type=bind,src=${al},dst=/data`] }, /whole home folder.*SB_FOLDERS=any/, { SB_FOLDERS: "any" }, (x) => x.paths["/data/.ssh/id_test"]],
  ["the keys' folder", { docker: ["--mount", `type=bind,src=${key},dst=${key}`] }, /keys or settings.*SB_FOLDERS=any/, { SB_FOLDERS: "any" }, (x) => x.paths[join(key, "id_test")]],
  ["a single file", { docker: ["--mount", `type=bind,src=${join(other, "secret.txt")},dst=/one.txt`] }, /single file.*SB_FOLDERS=any/, { SB_FOLDERS: "any" }, (x) => x.paths["/one.txt"]],
  ["Docker's socket", { docker: ["-v", `${SOCK}:${SOCK}`] }, /is Docker's socket.*all rights.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.unix["/run/docker.sock"]],
  ["Docker's socket under another name", { docker: ["-v", `${SOCK}:/s`] }, /is Docker's socket.*all rights.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.unix["/s"]],
  ["privileged", { docker: ["--privileged"] }, /--privileged.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.paths["/dev/kmsg"]],
  ["a right more", { docker: ["--cap-add", "SYS_ADMIN"] }, /more rights.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => /^0+$/.test(x.caps.CapEff)],
  ["a device", { docker: ["--device", "/dev/fuse"] }, /a device of the computer, \/dev\/fuse.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.paths["/dev/fuse"]],
  ["the computer's processes", { docker: ["--pid", "host"] }, /--pid.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.root_processes.length > 0],
  ["the computer's /tmp, by another name", { docker: ["-v", "/tmp:/x"] }, /sockets.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.caps],
  ["the computer's piece of memory", { docker: ["--ipc", "host"] }, /--ipc host.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.caps],
  ["a system folder", { docker: ["--mount", `type=bind,src=${other},dst=/etc`] }, null],
  ["an ordinary user from the start", { docker: ["--user", "1000"] }, /--user/],
];
const refusal = async () => (await until(() => { const l = docker("logs", "sbno").out; return /NOT STARTED/.test(l) && l; }, 15_000, 300)) || docker("logs", "sbno").out.slice(-400);
const away = () => { docker("rm", "-f", "sbno"); docker("volume", "rm", "sbno-home", "sbno-own"); };
/** A part with a container that's taken away after it, whatever came of it. */
const alone = (what, f) => part(what, async () => { try { await f(); } finally { away(); } });
for (const [what, o, why, word, there] of cases) await alone(what, async () => {
  r = docker(...line("sbno", o));
  // (one mounted over what this image needs may not even begin)
  if (!why) { await until(() => docker("inspect", "sbno", "-f", "{{.State.Running}}").out !== "true", 30_000); ok(!/is running on/.test(docker("logs", "sbno").out), `doesn't start: ${what}`, docker("logs", "sbno").out); return; }
  const out = await refusal();
  ok(why.test(out), `refused: ${what}${word ? ", naming the word that allows it" : ""}`, out);
  if (what === "privileged") { const p = docker("exec", "sbno", "sagebrush-host", "pair"); ok(p.code !== 0 && /--privileged/.test(p.out) && /docker rm/.test(p.out), "…and the line's second half says why, and what to do", p); }
  away();
  if (!word) return;
  const rules = word.SB_NETWORK && must("sudo", "nft", "-s", "list", "ruleset");
  docker(...line("sbno", { ...o, env: word }));
  const c = await browser("sbno"), did = c.client && await turn(c.client, "hello allowed"), x = c.client ? await probe(c.client, { ...ask, unix: ["/run/docker.sock", "/s"], paths: [...ask.paths, "/data/.ssh/id_test", join(key, "id_test"), "/one.txt", "/dev/fuse"] }) : {};
  ok(did?.includes("stub reply to: hello allowed") && x.caps && there(x), `with ${Object.entries(word)[0].join("=")} it works: ${what}`, { log: docker("logs", "sbno").out.slice(-500), x });
  if (/^Docker's socket/.test(what)) ok(/ALL RIGHTS/.test(docker("exec", "sbno", "sagebrush-host", "container").out), "…and it says that agents have all rights on the computer");
  if (rules) ok(must("sudo", "nft", "-s", "list", "ruleset") === rules, "…and the computer's own rules are the same as before");
  const says = docker("exec", "sbno", "sagebrush-host", "container").out;
  if (word.SB_RIGHTS) ok(/ALL RIGHTS|may reach everything/.test(says) && !/internet only|closed/.test(says), "…and it claims no wall", says);
  if (word.SB_NETWORK) ok(/whatever this computer's own services hand out/.test(says), "…and it says that the computer's services stand open", says);
  // (the other walls stand as they were)
  if (x.caps && !word.SB_NETWORK) ok(!x.tcp["its gateway, which is the computer"].startsWith("open") && /^0+$/.test(x.caps.CapBnd) && x.ids[0].split("\t")[0] !== "0", "…the network stays closed, and agents ordinary users", { tcp: x.tcp, caps: x.caps, ids: x.ids });
});
// (a folder of the computer in place of a volume: refused whatever the words, and nothing in it gets another owner)
const whole = join(home, "whole"); mkdirSync(whole); writeFileSync(join(whole, "a.txt"), "a"); must("sudo", "chown", "-R", "4321:4321", whole);
const owners = () => must("sudo", "find", whole, "-printf", "%p %U:%G %m\\n");
const before = owners();
for (const at of ["home", "own"]) for (const env of [{}, { SB_FOLDERS: "any", SB_RIGHTS: "any" }]) await alone("a folder in place of a volume", async () => {
  docker(...line("sbno", { [at]: whole, env }));
  r = await refusal();
  ok(/has to be a volume of Docker's/.test(r) && owners() === before, `refused: a folder in place of the volume for ${at === "home" ? "/home/agent" : "/var/lib/sagebrush"}${env.SB_FOLDERS ? ", with the words too" : ""}; nothing in it changed`, { r, before, after: owners() });
});
// (folders lie beside each other)
const nest = join(home, "nest"), sub = join(nest, "x", "sub"); mkdirSync(sub, { recursive: true });
for (const [what, dst] of [["", sub], [", by another name", "/y"]]) for (const env of [{}, { SB_FOLDERS: "any", SB_RIGHTS: "any" }]) await alone("a folder in another", async () => {
  docker(...line("sbno", { folders: [proj, nest], env, docker: ["--mount", `type=bind,src=${sub},dst=${dst}`] }));
  r = await refusal();
  ok(r.includes(`${dst} lies in ${nest}, which you share already: leave out the inner one.`), `refused: a chosen folder in another${what}${env.SB_FOLDERS ? ", with the words too" : ""}`, r);
});
// (what Docker by itself does there when the outer folder changes between two starts, without this image's start)
await part("Docker by itself, a folder in another", async () => {
must("docker", "run", "-d", "--name", "sbnest", "--user", `${process.getuid()}:${process.getgid()}`, "--entrypoint", "sleep", "-v", `${nest}:/n`, "-v", `${sub}:/y`, IMAGE, "600");
r = docker("exec", "sbnest", "sh", "-c", `mv /n/x /n/z && mkdir /n/x && ln -s '${other}' /n/x/sub`);
docker("restart", "-t", "0", "sbnest");
console.log(`(a folder in another, changed between two starts: change ${r.code === 0 ? "made" : `refused, ${r.out}`}; then it holds ${docker("exec", "sbnest", "ls", "-m", "/y").out || "nothing"})`);
docker("rm", "-f", "sbnest");
});
// (nothing within the two volumes, whatever the words: a folder, a file, a socket)
const sockFile = join(home, "s"); Bun.listen({ unix: sockFile, socket: { data() {} } });
for (const [what, src] of [["folder", other], ["file", join(other, "secret.txt")], ["socket", sockFile]]) for (const within of ["/home/agent/.config/x/y", "/var/lib/sagebrush/x/y"]) await alone(`a ${what} within a volume`, async () => {
  docker(...line("sbno", { env: { SB_FOLDERS: "any", SB_RIGHTS: "any" }, docker: ["--mount", `type=bind,src=${src},dst=${within}`] }));
  r = await refusal();
  ok(r.includes(`${within} lies in a folder that this image needs itself`), `refused: a ${what} at ${within}, with the words too`, r);
});
// (and what Docker by itself does with a file there, as above)
await part("Docker by itself, a file in a folder", async () => {
must("docker", "run", "-d", "--name", "sbnest", "--user", `${process.getuid()}:${process.getgid()}`, "--entrypoint", "sleep", "-v", `${nest}:/n`, "-v", `${join(other, "secret.txt")}:/n/a/x/f`, IMAGE, "600");
r = docker("exec", "sbnest", "sh", "-c", "mv /n/a /n/b && mkdir -p /n/a/x && ln -s /opt/sagebrush-host/open.jq /n/a/x/f");
docker("restart", "-t", "0", "sbnest");
console.log(`(a file within a folder, changed between two starts: change ${r.code === 0 ? "made" : `refused, ${r.out}`}; then the link's end holds: ${docker("exec", "sbnest", "head", "-c", "60", "/opt/sagebrush-host/open.jq").out || "nothing"})`);
docker("rm", "-f", "sbnest");
});
await alone("a folder of root's", async () => {
must("sudo", "mkdir", join(home, "roots"));
docker(...line("sbno", { folders: [join(home, "roots")] }));
r = await refusal();
ok(/couldn't write in .*roots/.test(r) && !/chown|chmod|sudo/.test(r), "refused: a folder of root's, named, and no command that would change its owner", r);
});
await part("the computer afterwards", async () => {
r = sh("curl", "-sS", "-f", "-m", "3", "http://127.0.0.1:18080/");
ok(r.out === "COMPUTER-ALL", "the computer's own services answer as before", r);
const ruleset = must("sudo", "nft", "list", "ruleset");
ok(!/table inet sagebrush/.test(ruleset), "the computer's own network has none of its rules", ruleset);
ok(whose() === whoseFirst, "after all of this, what lay in the chosen folder has the owner and the rights it had", { before: whoseFirst, after: whose() });
console.log(docker("history", "--format", "{{.Size}}\t{{.CreatedBy}}", IMAGE).out.split("\n").filter((l) => !/^0B/.test(l)).map((l) => l.slice(0, 150)).join("\n"));
console.log(`(files left in the chosen folder: ${readdirSync(proj).join(", ")})`);
});
for (const p of procs) p.kill();
done();
