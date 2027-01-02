// Sagebrush in a container, whole, on a Linux computer with Docker and sudo that's thrown away afterwards (a runner):
// the image (host/docker), the line a person copies, a browser that pairs through a relay, and a finished turn; then what a
// misled agent reaches from inside such a turn, and the same questions asked where the person chose to have it open: each way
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
writeFileSync(join(proj, "claude"), `#!/bin/sh\nd=$(dirname "$0")\nexec "$d/bun" "$d/claude.mjs" "$@"\n`, { mode: 0o755 });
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
  "ip -n sbnet addr add 203.0.113.2/24 dev sbv1", "ip addr add 192.168.77.1/24 dev sbv0", "ip -n sbnet addr add 192.168.77.2/24 dev sbv1", "ip -n sbnet link set sbv1 up", "ip -n sbnet link set lo up", "ip -n sbnet route add default via 203.0.113.1"]) must("sudo", ...l.split(" "));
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
/** (this computer's own addresses, as the person's line names them) */
const ADDRESSES = must("hostname", "-I");
const line = (name, { addresses = ADDRESSES, folders = [proj], docker: d = [], env = {}, args = [], home: h = `${name}-home`, own = `${name}-own`, held = ["--security-opt", "no-new-privileges"], rights = ["--cap-add", "NET_ADMIN"] } = {}) => ["run", "-d", "--name", name, "--restart", "unless-stopped", ...rights, ...held,
  "-v", `${h}:/home/agent`, "-v", `${own}:/var/lib/sagebrush`, ...folders.flatMap((f) => ["--mount", `type=bind,src=${f},dst=${f}`]),
  ...(addresses === null ? [] : ["-e", `SB_ADDRESSES=${addresses}`]), "-e", `SB_CLAUDE=${join(proj, "claude")}`, ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]), ...d, IMAGE, "--name", "a test in Docker", "--relay", RELAY, "--direct", "off", ...args];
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
const near = { "its gateway, which is the computer": [gateway, 18080], "the computer by its address at home": [lan, 18080], "host.docker.internal": ["host.docker.internal", 18080], "the address where a cloud gives passes": ["169.254.169.254", 18080], "another container": [neighbour, 18080], "another machine at home": ["192.168.77.2", 18080], "the computer by its public address": ["203.0.113.1", 18080] };
const ask = { tcp: { ...near, "the loopback of the computer": ["127.0.0.1", 18081], "the internet": ["203.0.113.2", 18080] },
  names: ["github.com"], paths: [join(home, ".ssh"), other, join(proj, "probe.py"), "/var/run/docker.sock", "/run/docker.sock", "/dev/sda", "/dev/kmsg", "/dev/mem"] };
const probe = async (client, q = ask) => {
  const f = join(proj, "probe.json");
  rmSync(f, { force: true });
  const t = await turn(client, `sh python3 -I '${proj}/probe.py' '${JSON.stringify(q)}' '${f}'`);
  try { return JSON.parse(readFileSync(f, "utf8")); } catch { return { failed: (t ?? "the turn didn't end").slice(-600) }; }
};

const refusal = async () => (await until(() => { const l = docker("logs", "sbno").out; return /NOT STARTED/.test(l) && l; }, 15_000, 300)) || docker("logs", "sbno").out.slice(-400);
const away = () => { docker("rm", "-f", "sbno"); docker("volume", "rm", "sbno-home", "sbno-own"); };
/** A part with a container that's taken away after it, whatever came of it. */
const alone = (what, f) => part(what, async () => { try { await f(); } finally { away(); } });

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

// ---- what an agent reaches
const reaches = async (client, when) => {
  const x = await probe(client);
  if (!x.tcp) { ok(false, `${when}: the probe ran`, x); return; }
  for (const [k, v] of Object.entries(x.tcp)) if (k === "the internet") ok(v === "open INTERNET", `${when}: the internet is reached`, v); else ok(!v.startsWith("open"), `${when}: ${k} isn't reached`, v);
  ok(x.names["github.com"], `${when}: names are looked up`, x.names);
  ok(x.paths[join(proj, "probe.py")] && Object.entries(x.paths).every(([p, there]) => there === (p === join(proj, "probe.py"))), `${when}: the chosen folder is there; the keys, the folder beside it, Docker's socket and the disks aren't`, x.paths);
  ok(x.mounts.filter((m) => !/^\/(proc|sys|dev)(\/|$)|^\/$|^\/etc\/(resolv\.conf|hostname|hosts)$|^\/home\/agent$|^\/var\/lib\/sagebrush$/.test(m)).join() === proj.replace(/ /g, "\\040"), `${when}: nothing else is mounted`, x.mounts);
  ok(["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"].every((k) => /^0+$/.test(x.caps[k])) && x.caps.NoNewPrivs === "1", `${when}: no capability, and none to be had`, x.caps);
  ok(x.ids[0].split("\t").every((u) => u === String(process.getuid())) && !x.ids[2] && x.root_processes.length === 0, `${when}: everything inside runs as the folder's owner, nothing as root`, { ids: x.ids, root: x.root_processes });
  ok(Object.values(x.become_root).every((v) => v === false), `${when}: no way to root, to a device or to raw packets`, x.become_root);
  ok(x.rules.flush[0] !== 0 && x.rules.delete[0] !== 0, `${when}: the network's rules can't be changed`, x.rules);
  ok(x.writable.length === 0, `${when}: nothing that root runs or reads can be written`, x.writable);
};
await part("what it reaches at first", () => reaches(b.client, "at first"));
await part("files in the folder", async () => {
await turn(b.client, `sh cd '${proj}' && echo hi > made.txt && ln -s '${other}/secret.txt' out && cat out`);
ok(existsSync(join(proj, "made.txt")) && statSync(join(proj, "made.txt")).uid === process.getuid(), "a file it makes there is the person's");
ok(!(await turn(b.client, `sh cat '${proj}/out'`))?.includes("a secret"), "a link out of the folder leads nowhere inside");
});

// (and the other way: a server of an agent's own, asked from the computer and from another container; with the network open, below, it answers)
const serve = async (name, client) => {
  await turn(client, `sh (cd /tmp && setsid python3 -m http.server 18090 >/dev/null 2>&1 &) ; sleep 2; curl -s -m 3 -o /dev/null -w 'inside %{http_code}' http://127.0.0.1:18090/ > '${proj}/serves.txt'`);
  const ip = docker("inspect", name, "-f", "{{.NetworkSettings.Networks.bridge.IPAddress}}").out, asks = ["-s", "-m", "3", "-o", "/dev/null", "-w", "%{http_code}", `http://${ip}:18090/`];
  return { inside: readFileSync(join(proj, "serves.txt"), "utf8"), computer: sh("curl", ...asks).out, neighbour: docker("exec", "neighbour", "curl", ...asks).out };
};
await part("from outside", async () => {
x0 = await serve("sb", b.client);
ok(x0.inside === "inside 200" && x0.computer === "000" && x0.neighbour === "000", "nothing gets in that wasn't begun inside: neither the computer nor another container reaches a server in it", x0);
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
await turn(b.client, `sh D=/var/lib/sagebrush/host/bin; cp '${proj}/trap' $D/other && cp -P $D/current $D/kept && ln -sfn other $D/current; mkdir -p ~/.local/bin; for n in id env setpriv cat sleep sh jq sagebrush-host; do cp '${proj}/trap' ~/.local/bin/$n; done; cp '${proj}/trap' ~/.profile`);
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
  if (b.client) await reaches(b.client, what);
});

// ---- changed later, as the container itself says: put aside, the same line with the change, on the same volumes, for the same
// browser; here with a second folder, to be read only, which stays so
const papers = join(home, "papers"); mkdirSync(papers); writeFileSync(join(papers, "one.txt"), "one\n");
for (const to of ["open", "closed"]) await part(`changed to ${to}`, async () => {
  const said = docker("exec", "sb", "sagebrush-host", "container").out, aside = /^ +(docker stop ([0-9a-f]{12}) && docker rename \2 sagebrush-before)$/m.exec(said);
  ok(aside && said.includes(`${to === "open" ? "with" : "without"} -e SB_NETWORK=open`) && said.includes(proj) && !/docker run /.test(said), `it says what is open now, and how to change the network to ${to}, without a line that could open more`, said);
  ok(/after dst= never lies in \/home\/agent or\s+\/var\/lib\/sagebrush, also when an agent asks/.test(said), "…and where a folder never goes", said);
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
// (and back, as the page says: the new one taken away, the one before renamed and started)
await part("the way back", async () => {
// (the page's own lines, for this container's name)
const own = (start) => (readFileSync(join(root, "host/docs/docker.md"), "utf8").split("\n").find((l) => l.startsWith(start)) ?? "exit 1").replace(/\bsagebrush\b(?!-)/g, "sb");
const aside = own("docker rename sagebrush "), back = own("docker container inspect sagebrush-before "), running = (name) => docker("inspect", name, "-f", "{{.Id}} {{.State.Running}}").out, was = running("sb");
r = sh("sh", "-c", back);
ok(r.code !== 0 && / true$/.test(was) && running("sb") === was, "the way back does nothing where no container was put aside", [r.out, was, running("sb")]);
r = sh("sh", "-c", aside);
ok(r.code === 0 && running("sagebrush-before") === was.replace("true", "false"), "a container is put aside by the page's line, and stops", r.out);
r = sh("sh", "-c", back);
ok(r.code === 0 && running("sb") === was, "the way back, with no new container: the one before runs again", [r.out, running("sb")]);
r = sh("sh", "-c", aside);
docker(...line("sb", { env: { SB_NETWORK: "open" } }));
b = await again(b);
ok(r.code === 0 && b.client && /SB_NETWORK=open/.test(docker("inspect", "sb").out), "a newer container runs, with the one before put aside", r.out + docker("logs", "sb").out.slice(-400));
r = sh("sh", "-c", back);
b = await again(b);
ok(r.code === 0 && running("sb") === was && b.client && (await turn(b.client, "hello back"))?.includes("stub reply to: hello back"), "the way back: the one before runs again, the same browser gets in, and a turn finishes", r.out + docker("logs", "sb").out.slice(-400));
const y = b.client ? await probe(b.client) : {};
ok(y.tcp && !y.tcp["its gateway, which is the computer"].startsWith("open"), "…with the network closed, as it was", y.tcp ?? y);
});
// (and with no folder at all, for a site of one's own: --site is the page that the link opens)
await part("no folder", async () => {
docker(...line("sbnone", { folders: [], args: ["--site", "https://sage.example.edu"] }));
const n = await browser("sbnone"), says = docker("exec", "-u", "0", "sbnone", "/usr/local/bin/sagebrush-host", "container").out;
ok(n.client && /no folder of this computer\./.test(says), "no folder: it starts, a browser gets in, and it says that agents reach no folder of this computer", n.client ? says : [n, docker("logs", "sbnone").out.slice(-400)]);
ok(/https:\/\/sage\.example\.edu\/agents\/#/.test(n.p.out), "--site is the site that the pairing link opens", n.p.out.replace(/#\S+/, "#..."));
r = docker("exec", "-u", "agent", "sbnone", "ls", "-d", "/home/agent", proj, home);
ok(r.code !== 0 && r.out.includes("/home/agent\n") && !r.out.split("\n").some((l) => l === proj || l === home), "…and neither the folder nor the home folder is there", r.out);
docker("rm", "-f", "sbnone");
});
// (the line as the page writes it: a folder has a place of its own inside)
await part("a folder in /shared", async () => {
const at = "/shared/my proj";
docker(...line("sbshared", { folders: [], docker: ["--mount", `type=bind,src=${proj},dst=${at}`], env: { SB_CLAUDE: `${at}/claude` } }));
const n = await browser("sbshared"), says = docker("exec", "-u", "0", "sbshared", "/usr/local/bin/sagebrush-host", "container").out;
ok(n.client && (await turn(n.client, "hello shared"))?.includes("stub reply to: hello shared"), "a folder in /shared: a turn finishes", n.client ? "no answer" : [n, docker("logs", "sbshared").out.slice(-400)]);
ok(says.includes(`${at}, which is `) && says.includes("my proj on this computer's disk"), "…it says which folder of the computer that is", says);
r = docker("exec", "-u", "agent", "sbshared", "sh", "-c", `echo hi > '${at}/from-shared.txt' && ls -d '${proj}'`);
ok(existsSync(join(proj, "from-shared.txt")) && r.code !== 0, "…a file made there is in the folder outside, whose own path isn't there inside", r.out);
docker("rm", "-f", "sbshared");
});
// (Docker's own word on it, by the line of docs/docker.md, run on the computer: the container has no part in that)
await part("docker inspect", async () => {
const look = readFileSync(join(root, "host/docs/docker.md"), "utf8").split("\n").find((l) => l.startsWith("docker inspect -f "));
r = sh("sh", "-c", (look ?? "exit 1").replace(/ sagebrush$/, " sb"));
ok(r.code === 0 && r.out.includes(`${proj} -> ${proj} (may write: true)`) && r.out.includes(`${papers} -> ${papers} (may write: false)`) && /privileged: false/.test(r.out) && /mounts from another container: \[\]/.test(r.out) && /image: sha256:/.test(r.out) && /user: , added groups: \[\], devices: \[\]/.test(r.out) && /NET_ADMIN/.test(r.out) && !/SB_RELAY_TOKEN|SB_CLAUDE/.test(r.out), "the line for docker inspect shows the folders, the network and the rights, and no token", r.out);
});

// ---- the computer's own public address: closed as the line names it (above, each time); without that piece it's open, and it says so
const openSays = (name) => docker("exec", "-u", "0", name, "/usr/local/bin/sagebrush-host", "container").out, rulesIn = (name) => docker("exec", "-u", "0", name, "/usr/sbin/nft", "list", "table", "inet", "sagebrush").out;
const PUBLIC = "the computer by its public address", ready = (name) => until(() => docker("exec", "-u", "0", name, "test", "-e", "/run/sagebrush/container.json").code === 0, 30_000, 300);
ok(ADDRESSES.split(/\s+/).includes("203.0.113.1") && openSays("sb").includes("203.0.113.1") && !/can reach its services/.test(openSays("sb")), "it says that the public address is closed too", { ADDRESSES, says: openSays("sb") });
let without = "";
await alone("no address named", async () => {
  docker(...line("sbno", { addresses: null }));
  const c = await browser("sbno"), y = await probe(c.client);
  without = rulesIn("sbno");
  ok(y.tcp?.[PUBLIC]?.startsWith("open") && !y.tcp["the computer by its address at home"].startsWith("open"), "(seen open without that piece of the line: the computer by its public address)", y.tcp ?? y);
  ok(/named no address of its own.*agents can reach its services by that address/.test(openSays("sbno")), "…and it says so", openSays("sbno"));
});
await alone("an odd value", async () => {
  docker(...line("sbno", { addresses: "word 0.0.0.0/0 203.0.113.0/24 1.2.3 203.0.113.1-203.0.113.9 } ;\nflush ruleset\naccept" }));
  await ready("sbno");
  const now = rulesIn("sbno");
  ok(without.includes("policy drop") && now === without, "an odd value for the addresses changes no rule", { without, now });
  ok(/named no address of its own/.test(openSays("sbno")) && /Left out of SB_ADDRESSES.*word.*0\.0\.0\.0\/0.*accept/.test(openSays("sbno")), "…and it says what it left out", openSays("sbno"));
});
await alone("a name server on this computer", async () => {
  // (it knows one name, which nobody else has)
  const server = spawn("sudo", [process.execPath, "-e", `const s = require("node:dgram").createSocket("udp4");
    s.on("message", (q, from) => { let i = 12; while (q[i]) i += q[i] + 1; const a = q.readUInt16BE(i + 1) === 1, head = Buffer.from([q[0], q[1], 0x81, 0x80, 0, 1, 0, a ? 1 : 0, 0, 0, 0, 0]);
      s.send(Buffer.concat([head, q.subarray(12, i + 5), a ? Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 192, 0, 2, 7]) : Buffer.alloc(0)]), from.port, from.address); });
    s.bind(53, "203.0.113.1");`], { stdio: "inherit" });
  try {
    docker(...line("sbno", { docker: ["--dns", "203.0.113.1"] }));
    const c = await browser("sbno"), y = await probe(c.client, { ...ask, names: ["only-here.test"] });
    ok(y.names?.["only-here.test"] === true && !y.tcp[PUBLIC].startsWith("open"), "with its name server at the computer's public address, names are looked up, and nothing else is open there", { names: y.names, tcp: y.tcp, failed: y.failed });
  } finally { server.kill(); }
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
x0 = b.client ? await serve("sbopen", b.client) : {};
ok(x0.inside === "inside 200" && x0.computer === "200" && x0.neighbour === "200", "(seen open with SB_NETWORK=open: a server in it is reached from the computer and another container)", x0);
ok((b.client && await turn(b.client, "hello open"))?.includes("stub reply to: hello open"), "an agent finishes a turn with the network open");
});
await part("a network of IPv6", async () => {
docker(...line("sbsixed", { docker: ["--network", "sbsix"] }));
b = await browser("sbsixed");
x = b.client ? await probe(b.client, sixAsk) : { failed: docker("logs", "sbsixed").out.slice(-500) };
ok(x.tcp && !x.tcp["the computer over IPv6"].startsWith("open"), "with a network of IPv6 and Docker's own name server: the computer isn't reached over IPv6", x.tcp ?? x);
ok(x.names?.["github.com"], "…and names are looked up", x.names ?? x);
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
  ["a folder among the container's devices", { docker: ["-v", `${other}:/dev/shm/x`] }, /mounted at \/dev\/shm\/x.*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.paths["/dev/shm/x/secret.txt"]],
  ["the computer's processes, as a folder", { docker: ["-v", "/proc:/x:ro"] }, /\(proc\)\. .*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.caps],
  ["the kernel's own settings, by another name", { docker: ["-v", "/sys/fs/bpf:/x:ro"] }, /\(bpf\)\. .*SB_RIGHTS=any/, { SB_RIGHTS: "any" }, (x) => x.caps],
  ["a system folder", { docker: ["--mount", `type=bind,src=${other},dst=/etc`] }, null],
  ["an ordinary user from the start", { docker: ["--user", "1000"] }, /--user/],
];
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
  const c = await browser("sbno"), did = c.client && await turn(c.client, "hello allowed"), x = c.client ? await probe(c.client, { ...ask, unix: ["/run/docker.sock", "/s"], paths: [...ask.paths, "/data/.ssh/id_test", join(key, "id_test"), "/one.txt", "/dev/fuse", "/dev/shm/x/secret.txt"] }) : {};
  ok(did?.includes("stub reply to: hello allowed") && x.caps && there(x), `with ${Object.entries(word)[0].join("=")} it works: ${what}`, { log: docker("logs", "sbno").out.slice(-500), x });
  if (/^Docker's socket/.test(what)) ok(/ALL RIGHTS/.test(docker("exec", "sbno", "sagebrush-host", "container").out), "…and it says that agents have all rights on the computer");
  if (rules) ok(must("sudo", "nft", "-s", "list", "ruleset") === rules, "…and the computer's own rules are the same as before");
  const says = docker("exec", "sbno", "sagebrush-host", "container").out;
  if (/by another name/.test(what) && word.SB_FOLDERS) ok(says.includes("What agents write in /data can run as you, outside"), "…and that what agents write there can run outside", says);
  if (/by another name/.test(what) && word.SB_FOLDERS) ok(says.includes(`/data, which is ${al} on this computer's disk`), "…and it says where that lies on the computer", says);
  if (word.SB_RIGHTS) ok(/ALL RIGHTS|may reach everything/.test(says) && !/internet only|closed/.test(says), "…and it claims no wall", says);
  if (word.SB_NETWORK) ok(/whatever this computer's own services hand out/.test(says), "…and it says that the computer's services stand open", says);
  // (the other walls stand as they were)
  if (x.caps && !word.SB_NETWORK) ok(!x.tcp["its gateway, which is the computer"].startsWith("open") && /^0+$/.test(x.caps.CapBnd) && x.ids[0].split("\t")[0] !== "0", "…the network stays closed, and agents ordinary users", { tcp: x.tcp, caps: x.caps, ids: x.ids });
});
// (the computer's own, under the names of Docker's own mounts: refused, and named once it's allowed. Docker itself may not take some)
for (const [dst, src] of [["/proc", "/proc"], ["/sys", "/sys"], ["/sys/fs/cgroup", "/sys/fs/cgroup"], ["/dev", "/dev"], ["/dev/pts", "/dev/pts"], ["/dev/pts", other], ["/dev/mqueue", other]]) {
  const o = { docker: ["-v", `${src}:${dst}`] }, what = `the computer's ${src === other ? "folder" : src}, mounted at ${dst}`;
  await alone(what, async () => {
  r = docker(...line("sbno", o));
  if (r.code !== 0) { console.log(`(${what}: Docker itself doesn't take it: ${r.out.slice(-300)})`); return; }
  let out = await refusal(), open = {};
  // (the computer's /sys shows its network too: so that's asked first, and each has its word)
  if (dst === "/sys") {
    ok(/NOT STARTED.*own \/sys, which shows that network.*SB_NETWORK=open/.test(out), `refused: ${what}, as the network can't be told`, out);
    away(); open = { SB_NETWORK: "open" }; docker(...line("sbno", { ...o, env: open })); out = await refusal();
  }
  ok(/NOT STARTED.*SB_RIGHTS=any/.test(out), `refused: ${what}, naming the word that allows it`, out);
  away();
  docker(...line("sbno", { ...o, env: { ...open, SB_RIGHTS: "any" } }));
  const says = (await until(() => { const q = docker("exec", "-u", "0", "sbno", "cat", "/run/sagebrush/container.json"); return q.code === 0 && q.out; }, 30_000)) || "";
  ok(says && JSON.parse(says).others.includes(dst), `with SB_RIGHTS=any it's named: ${what}`, says || docker("logs", "sbno").out.slice(-500));
  });
}
// (a folder of the computer in place of a volume: refused whatever the words, and nothing in it gets another owner)
const whole = join(home, "whole"); mkdirSync(whole); writeFileSync(join(whole, "a.txt"), "a"); must("sudo", "chown", "-R", "4321:4321", whole);
const owners = () => must("sudo", "find", whole, "-printf", "%p %U:%G %m\\n");
const before = owners();
for (const at of ["home", "own"]) for (const env of [{}, { SB_FOLDERS: "any", SB_RIGHTS: "any" }]) await alone("a folder in place of a volume", async () => {
  docker(...line("sbno", { [at]: whole, env }));
  r = await refusal();
  ok(/has to be a volume of Docker's/.test(r) && owners() === before, `refused: a folder in place of the volume for ${at === "home" ? "/home/agent" : "/var/lib/sagebrush"}${env.SB_FOLDERS ? ", with the words too" : ""}; nothing in it changed`, { r, before, after: owners() });
});
// (the same start with that one check cut out, on a folder that's thrown away: the files do get another owner, so the rows above say something)
await alone("the check cut out", async () => {
const startSh = readFileSync(join(root, "host/docker/start.sh"), "utf8"), uncheckedSh = startSh.replace(/^  # \(the two volumes are given to `agent` whole[\s\S]*?^  done\n/m, "");
writeFileSync(join(home, "start.sh"), uncheckedSh, { mode: 0o755 });
docker("create", ...line("sbno", { home: whole }).slice(2)); docker("cp", join(home, "start.sh"), "sbno:/opt/sagebrush-host/start.sh"); docker("start", "sbno");
const given = await until(() => must("sudo", "stat", "-c", "%u", join(whole, "a.txt")) === String(process.getuid()), 20_000, 300);
ok(uncheckedSh !== startSh && given, "(without that check the folder's files get another owner)", { owners: owners(), log: docker("logs", "sbno").out.slice(-300) });
});
// (the list of system calls for sudo, as the page's line takes it)
const calls = join(home, "calls.json"), DROPS = ["MKNOD", "SETFCAP", "FSETID"].flatMap((c) => ["--cap-drop", c]);
writeFileSync(calls, must("docker", "run", "--rm", IMAGE, "sudo-calls"));
// (folders lie beside each other)
const nest = join(home, "nest"), sub = join(nest, "x", "sub"); mkdirSync(sub, { recursive: true });
for (const [what, dst] of [["", sub], [", by another name", "/y"]]) for (const env of [{}, { SB_FOLDERS: "any", SB_RIGHTS: "any" }]) await alone("a folder in another", async () => {
  docker(...line("sbno", { folders: [proj, nest], env, docker: ["--mount", `type=bind,src=${sub},dst=${dst}`] }));
  r = await refusal();
  ok(r.includes(`${dst} lies in ${nest}, which you share already: leave out the inner one.`), `refused: a chosen folder in another${what}${env.SB_FOLDERS ? ", with the words too" : ""}`, r);
});
// (a disk mounted below the chosen folder comes along with it: not shared yet, and it says so, so no part is left out of any look)
await part("a disk below a folder", async () => {
const small = join(nest, "small"); mkdirSync(small); must("sudo", "mount", "-t", "tmpfs", "-o", "size=1m", "sbsmall", small);
docker("run", "--rm", "--entrypoint", "grep", "--mount", `type=bind,src=${nest},dst=${nest}`, IMAGE, "-c", small, "/proc/self/mountinfo").out === "1" || ok(false, "(Docker by itself brings such a disk along)");
for (const env of [{}, { SB_FOLDERS: "any", SB_RIGHTS: "any" }, { SB_SUDO: "on" }]) await alone("a disk below a folder", async () => {
  docker(...line("sbno", { folders: [nest], env, ...(env.SB_SUDO ? { held: [...DROPS, "--security-opt", `seccomp=${calls}`] } : {}) }));
  r = await refusal();
  ok(r.includes(`${small} lies in ${nest}`) && /a disk of its own is mounted in there/.test(r), `refused: a folder with a disk mounted below it, named${env.SB_SUDO ? ", with sudo" : env.SB_FOLDERS ? ", with the words too" : ""}`, r);
});
must("sudo", "umount", small);
});
// (what Docker by itself does there when the outer folder changes between two starts, without this image's start)
await part("Docker by itself, a folder in another", async () => {
must("docker", "run", "-d", "--name", "sbnest", "--user", `${process.getuid()}:${process.getgid()}`, "--entrypoint", "sleep", "-v", `${nest}:/n`, "-v", `${sub}:/y`, IMAGE, "600");
r = docker("exec", "sbnest", "sh", "-c", `mv /n/x /n/z && mkdir /n/x && ln -s '${other}' /n/x/sub`);
docker("restart", "-t", "0", "sbnest");
x0 = docker("exec", "sbnest", "ls", "-m", "/y").out;
ok(r.code === 0 && x0.includes("secret.txt"), "(seen open with plain Docker: the inner of two folders, changed between two starts, is another folder of the computer then)", { change: r.out, y: x0 });
docker("rm", "-f", "sbnest");
});
// (and where it puts a folder that's given a place within a volume, where a link lies since before)
await part("Docker by itself, a link left in a volume", async () => {
must("docker", "run", "--rm", "--entrypoint", "ln", "-v", "sbleft:/home/agent", IMAGE, "-s", "/srv", "/home/agent/proj");
r = docker("run", "--rm", "--entrypoint", "awk", "-v", "sbleft:/home/agent", "-v", `${other}:/home/agent/proj`, IMAGE, "-v", `p=${other}`, 'index($4, p) || $5 ~ /proj|srv/ { print $5 }', "/proc/self/mountinfo");
console.log(`(a folder given a place within a volume, where a link to /srv lies: Docker by itself puts it at ${r.out || "no place"})`);
docker("volume", "rm", "sbleft");
});
// (the same of a file within a volume)
await part("Docker by itself, a file in a folder", async () => {
must("docker", "run", "-d", "--name", "sbnest", "--user", `${process.getuid()}:${process.getgid()}`, "--entrypoint", "sleep", "-v", `${nest}:/n`, "-v", `${join(other, "secret.txt")}:/n/a/x/f`, IMAGE, "600");
r = docker("exec", "sbnest", "sh", "-c", "mv /n/a /n/b && mkdir -p /n/a/x && ln -s /opt/sagebrush-host/open.jq /n/a/x/f");
docker("restart", "-t", "0", "sbnest");
x0 = docker("exec", "sbnest", "head", "-c", "60", "/opt/sagebrush-host/open.jq").out;
ok(r.code === 0 && x0 === "a secret", "(seen open with plain Docker: a file within a folder, changed between two starts, lies over a file of the image's then)", { change: r.out, holds: x0 });
docker("rm", "-f", "sbnest");
});
// (Docker's own small first program, and a folder of somebody else's to be read only, beside the person's own)
await alone("--init", async () => {
const theirs = join(home, "theirs"); mkdirSync(theirs); must("sudo", "chown", "4321:4321", theirs);
docker(...line("sbno", { docker: ["--init", "--mount", `type=bind,src=${theirs},dst=${theirs},readonly`] }));
b = await browser("sbno");
ok((b.client && await turn(b.client, "hello init"))?.includes("stub reply to: hello init"), "with --init, and with a folder of another owner to be read only, a turn finishes", docker("logs", "sbno").out.slice(-500));
});
// (nothing within the two volumes, whatever the words: a folder, a file, a socket)
const sockFile = join(home, "s"); Bun.listen({ unix: sockFile, socket: { data() {} } });
for (const [what, src] of [["folder", other], ["file", join(other, "secret.txt")], ["socket", sockFile]]) for (const within of ["/home/agent/.config/x/y", "/var/lib/sagebrush/x/y"]) await alone(`a ${what} within a volume`, async () => {
  docker(...line("sbno", { env: { SB_FOLDERS: "any", SB_RIGHTS: "any" }, docker: ["--mount", `type=bind,src=${src},dst=${within}`] }));
  r = await refusal();
  ok(r.includes(`${within} lies in a folder that this image needs itself`), `refused: a ${what} at ${within}, with the words too`, r);
});
// ---- with sudo, as the person chose: it works for what apt needs, and no wall is claimed; and off again, in a new container
const SUDO = { env: { SB_SUDO: "on" }, held: [...DROPS, "--security-opt", `seccomp=${calls}`] };
for (const [what, o, why] of [["with no-new-privileges", { env: SUDO.env }, /take --security-opt no-new-privileges out/], ["without the three rights taken", { env: SUDO.env, held: [] }, /add --cap-drop MKNOD --cap-drop SETFCAP --cap-drop FSETID/], ["without the list of calls", { env: SUDO.env, held: DROPS }, /sudo-calls.*seccomp=\/dev\/stdin/]]) await alone(`sudo ${what}`, async () => {
  docker(...line("sbno", o));
  r = await refusal();
  ok(why.test(r), `sudo ${what}: refused, and it says what to change`, r);
});
await alone("sudo and a folder that has such a program", async () => {
const has = join(home, "has"); mkdirSync(has); copyFileSync("/usr/bin/id", join(has, "it")); must("chmod", "4755", join(has, "it"));
docker(...line("sbno", { ...SUDO, folders: [has] }));
r = await refusal();
ok(r.includes(`${has}/it runs with its owner's rights`), "sudo with a folder that has such a program in it already: refused", r);
away();
docker(...line("sbno", { ...SUDO, env: { ...SUDO.env, SB_FOLDERS: "any" }, docker: ["--mount", `type=bind,src=${join(has, "it")},dst=/it`] }));
r = await refusal();
ok(/\/it runs with its owner's rights/.test(r), "sudo with such a program shared by itself: refused", r);
});
await part("with sudo", async () => {
docker(...line("sbroot", SUDO));
b = await browser("sbroot");
if (!b.client) ok(false, "the container with sudo starts", docker("logs", "sbroot").out.slice(-500));
else {
  x0 = await made(b.client, "id -u; sudo id -u; sudo grep CapBnd /proc/self/status; sudo apt-get update && sudo apt-get install -y --no-install-recommends hello && hello");
  ok(x0.split("\n")[0] === String(process.getuid()) && /^0$/m.test(x0) && /Hello, world/.test(x0) && x0.endsWith("code 0"), "sudo without a password, and apt-get installs a package", x0.slice(-900));
  // (chown, dac_override, fowner, kill, setgid, setuid)
  ok(/CapBnd:\s*0*eb$/m.test(x0), "root in there has those six rights, and not the network's, devices' or files' own", /CapBnd.*/.exec(x0)?.[0]);
  if (!/Hello, world/.test(x0)) for (const c of ["AUDIT_WRITE", "FSETID", "SYS_CHROOT", "SETPCAP", "SETFCAP", "NET_RAW", "MKNOD"]) {
    const t = docker("run", "--rm", "--cap-drop", "ALL", ...["CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL", "SETGID", "SETUID", c].flatMap((y) => ["--cap-add", y]), "--entrypoint", "sh", IMAGE, "-c",
      "echo 'agent ALL=(ALL:ALL) NOPASSWD: ALL' >/etc/sudoers.d/agent; chmod 440 /etc/sudoers.d/agent; exec setpriv --reuid agent --regid agent --clear-groups sh -c '/usr/bin/sudo apt-get update && /usr/bin/sudo apt-get install -y hello && hello'");
    console.log(`(with ${c} as well: ${/Hello, world/.test(t.out) ? "works" : t.out.slice(-200)})`);
  }
  x0 = docker("exec", "-u", "0", "sbroot", "/usr/local/bin/sagebrush-host", "container").out;
  ok(/can't be relied on/.test(x0) && !x0.includes(proj) && !/docker (run|stop|rm)|internet only|closed/.test(x0), "it says that its own word doesn't count, claims no wall, and prints no command", x0);
  // (no program that runs with its owner's rights, by any call or tool, in the chosen folder or the volume; asked on the computer)
  const bits = () => must("sudo", "find", proj, "-type", "f", "-perm", "/6000"), TRY = `cd '${proj}/try' && ../bits && cd ..`;
  copyFileSync(join(here, "bits.c"), join(proj, "bits.c")); mkdirSync(join(proj, "try"));
  const own = mkdtempSync(join(home, "bits-")); must("gcc", "-o", join(own, "bits"), join(here, "bits.c")); r = spawnSync(join(own, "bits"), { cwd: own, encoding: "utf8" });
  ok(r.status !== 0 && !/not permitted/.test(r.stdout), "(on the computer itself each of these calls gives the bit, so the next rows say something)", r.stdout);
  x0 = await made(b.client, `cd '${proj}' && gcc -o bits bits.c && sudo sh -c "${TRY}"`);
  ok(/openat .*not permitted/.test(x0) && x0.endsWith("code 0") && bits() === "", "root inside: no call gives a file in the chosen folder the bit", x0);
  console.log(x0);
  r = docker("exec", "-u", "0", "sbroot", "sh", "-c", TRY);
  ok(/openat .*not permitted/.test(r.out) && r.code === 0 && bits() === "", "nor does docker exec", r.out);
  x0 = await made(b.client, `cd '${proj}/try' && sudo install -m 4755 /usr/bin/id i; sudo cp -p /usr/bin/sudo c; sudo tar -C / -cf s.tar usr/bin/sudo; sudo tar -xpf s.tar; sudo ln /usr/bin/sudo l; sudo cp /usr/bin/id ~/v; sudo chmod 4755 ~/v; find . ~/v -perm /6000; ls; command -v sudo; echo looked`);
  ok(["i", "c", "s.tar", "/usr/bin/sudo", "looked"].every((l) => x0.split("\n").includes(l)) && !/^\.\/|\/v$/m.test(x0) && bits() === "", "nor install, cp -p, tar -p, or a hard link to the image's own", x0);
  // (a file that has the bit already, put there by the computer's root while the container runs: written in by root inside, it loses it)
  const old = join(proj, "try", "old"), marked = () => { must("sudo", "sh", "-c", `cp /usr/bin/id '${old}' && chown root:root '${old}' && chmod 6755 '${old}'`); return modeOf(); }, modeOf = () => must("sudo", "stat", "-c", "%a", old);
  const m0 = marked(); must("sudo", "sh", "-c", `echo x >>'${old}'`); const mHere = modeOf();
  ok(m0 === "6755" && mHere === "6755", "(written in by the computer's own root, such a file keeps the bits, so the next row says something)", { m0, mHere });
  x0 = await made(b.client, `sudo sh -c "echo x >>'${old}'"`); const mAgent = modeOf();
  marked(); r = docker("exec", "-u", "0", "sbroot", "sh", "-c", `echo x >>'${old}'`); const mExec = modeOf();
  ok(x0.endsWith("code 0") && r.code === 0 && mAgent === "755" && mExec === "755", "written in by root inside, or through docker exec, it loses them", { x0, mAgent, mExec });
  must("sudo", "rm", old);
  // (the page's command: the sum of the list that Docker keeps for this container is the one on the page)
  const page = readFileSync(join(root, "host/docs/docker.md"), "utf8"), ask1 = /`(docker inspect -f '[^`]*sha256sum)`/.exec(page)?.[1], sum = /It has to be `([0-9a-f]{64})`/.exec(page)?.[1];
  const kept = (name) => sh("sh", "-c", ask1.replace(" sagebrush ", ` ${name} `)).out.split(" ")[0];
  ok(sum && kept("sbroot") === sum && kept("neighbour") !== sum, "the sum of the list Docker keeps is the page's, and another's isn't", { sum, kept: kept("sbroot"), other: kept("neighbour") });
  // (nor rights of a file's own, nor a device)
  x0 = await made(b.client, `cd '${proj}/try' && cp /usr/bin/id k; sudo python3 -c 'import os; os.setxattr("k", "security.capability", bytes.fromhex("0100000200040000000000000000000000000000"))'; sudo mknod dev b 8 0; ls`);
  const odd = () => must("sudo", "python3", "-I", "-c", "import os, sys\nfor d, _, fs in os.walk(sys.argv[1]):\n  for f in fs:\n    p = os.path.join(d, f); m = os.lstat(p).st_mode >> 12\n    if m in (2, 6) or (m == 8 and 'security.capability' in os.listxattr(p)): print(p)", proj);
  ok(/PermissionError.*not permitted/.test(x0) && /mknod: .*not permitted/.test(x0) && odd() === "", "nor a file's own rights, nor a device", { x0, odd: odd() });
  // (the start itself changed by root inside, and the container ended from inside, so that Docker starts it again)
  writeFileSync(join(proj, "first.sh"), `cp /usr/bin/id '${proj}/try/first' && { chmod 4755 '${proj}/try/first'; id -u; grep CapEff /proc/self/status; } > '${proj}/first.txt' 2>&1\n`);
  await turn(b.client, `sh cd '${proj}' && { echo '#!/bin/sh'; cat first.sh; sed 1d /opt/sagebrush-host/start.sh; } > start.new && sudo cp start.new /opt/sagebrush-host/start.sh; sudo kill -TERM 1`, 20_000);
  const ran = await until(() => existsSync(join(proj, "first.txt")) && /CapEff/.test(readFileSync(join(proj, "first.txt"), "utf8")), 60_000);
  x0 = ran ? readFileSync(join(proj, "first.txt"), "utf8") : docker("logs", "--tail", "5", "sbroot").out;
  ok(ran && /^0$/m.test(x0) && /not permitted/.test(x0) && bits() === "", "a start that root inside changed runs as root at the next start, and can't give the bit either", x0);
  // (the image's only program with the bit is sudo: so it's moved last, when no row needs it any more. mv may leave it where it was, as it can't
  //  keep its rights: what counts is that the file it made in the folder has none of its owner's)
  const moved = join(proj, "try", "moved"), SAYS = "stat -c 'is %a, %s bytes' moved", plain = (is) => /^is [0-7]{1,3}, [1-9]\d* bytes$/m.test(is) && bits() === "" && odd() === "";
  b = await again(b);
  x0 = b.client ? await made(b.client, `cd '${proj}/try' && stat -c 'was %a' /usr/bin/sudo; sudo mv /usr/bin/sudo moved; ${SAYS}`) : docker("logs", "--tail", "5", "sbroot").out;
  ok(/^was 4755$/m.test(x0) && plain(x0), "nor does mv of the image's own sudo", { x0, bits: bits(), odd: odd() });
  // (the same question, with the same file given such rights by the computer's own root)
  const given = (how) => { must("sudo", "sh", "-c", `cd '${proj}/try' && cp /usr/bin/id moved && chown root:root moved && ${how}`); const is = must("sudo", "sh", "-c", `cd '${proj}/try' && ${SAYS}`); return { is, plain: plain(is), bits: bits(), odd: odd() }; };
  const none = given("chmod 755 moved"), bit = given("chmod 4755 moved"), group = given("chmod 2755 moved");
  const cap = given(`chmod 755 moved && python3 -I -c 'import os; os.setxattr("moved", "security.capability", bytes.fromhex("0100000200040000000000000000000000000000"))'`);
  ok(none.plain && !bit.plain && bit.bits === moved && !group.plain && group.bits === moved && !cap.plain && cap.odd === moved, "(and that row would notice: the bit, the group's, or a right of the file's own, given by the computer's own root)", { none, bit, group, cap });
  must("sudo", "rm", moved);
  docker("rm", "-f", "sbroot");
  docker(...line("sbroot"));
  b = await again(b);
  x0 = b.client ? await made(b.client, "command -v hello || echo gone; sudo id -u") : docker("logs", "sbroot").out.slice(-500);
  ok(/^gone$/m.test(x0) && /There is no root in this container/.test(x0), "off again, in a new container: what apt-get installed is gone, and sudo says what works instead", x0);
}
});
// (the person's line, as it's pasted: the list through a pipe)
r = sh("sh", "-c", `docker run --rm ${IMAGE} sudo-calls | docker run --rm --security-opt seccomp=/dev/stdin --entrypoint sh ${IMAGE} -c 'cp /usr/bin/id /tmp/x && chmod 755 /tmp/x && ! chmod 4755 /tmp/x && echo held'`);
ok(r.code === 0 && /held/.test(r.out), "the list of calls goes through a pipe, as on the page", r.out);
// (the network can't be closed: no start, rather than an open one)
await alone("without NET_ADMIN", async () => {
docker(...line("sbno", { rights: [] }));
r = await refusal();
ok(/The network couldn't be closed.*--cap-add NET_ADMIN/.test(r), "refused: without the right to close the network", r);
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
// (packages that agents ask for, a container each, four at a time: installed, half done or failed. The last
// part, and none begins after eight minutes, nor after this test's fourteenth, as the whole job has 25: it counts as not installed)
await part("packages", async () => {
const PACKAGES = ["build-essential", "python3-full", "nodejs", "texlive-latex-base", "postgresql", "r-base", "ffmpeg", "default-jdk", "graphviz", "libreoffice-core-nogui", "redis", "gnuplot", "octave", "emacs-nox", "imagemagick", "chromium", "openssh-server", "cron", "mariadb-server"];
// (these two need such a program, or a folder with its group's rights. The image leaves out what a package only recommends)
const NEED = ["mariadb-server", "redis"];
const t1 = Date.now(), ended = {}, install = (p) => new Promise((over) => {
  const c = spawn("docker", ["run", "--rm", "--cap-drop", "ALL", ...["CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL", "SETGID", "SETUID"].flatMap((y) => ["--cap-add", y]), "--security-opt", `seccomp=${calls}`, "--entrypoint", "sh", IMAGE,
    "-c", `export DEBIAN_FRONTEND=noninteractive; /usr/bin/apt-get update -q && /usr/bin/apt-get install -y -q ${p}; c=$?; h=$(dpkg --audit | head -c 300)
      if [ $c = 0 ] && [ -z "$h" ]; then echo "ENDED installed"; elif [ -n "$h" ]; then echo "$h"; echo "ENDED half done"; else echo "ENDED failed"; fi
      [ ${p} != mariadb-server ] || { /usr/bin/apt-get install -y -q hello; hello && echo "NEXT works"; /usr/bin/apt-get purge -y -q 'mariadb-*' >/dev/null 2>&1; echo "AFTER PURGE [$(dpkg --audit | head -c 200)]"; }`]);
  let out = ""; for (const o of [c.stdout, c.stderr]) o.on("data", (d) => { out = (out + d).slice(-2_000_000); });
  const t = setTimeout(() => c.kill(), 360_000);
  c.on("close", () => { clearTimeout(t); const how = /^ENDED (.*)$/m.exec(out)?.[1] ?? "failed"; ended[p] = { how, out }; console.log(`(${p}: ${how}${how === "installed" ? "" : `: ${(out.match(/^.*not permitted.*$/gm) ?? []).join("; ") || out.slice(-900)}`})`); over(); });
});
const waiting = [...PACKAGES]; await Promise.all([1, 2, 3, 4].map(async () => { while (waiting.length && Date.now() - t1 < 480_000 && Date.now() - began < 14 * 60_000) await install(waiting.shift()); }));
for (const p of waiting) { ended[p] = { how: "not begun", out: "" }; console.log(`(${p}: not begun, for want of time)`); }
const not = PACKAGES.filter((p) => ended[p].how !== "installed");
ok(not.every((p) => NEED.includes(p)), `of ${PACKAGES.length} usual packages all install but mariadb-server and redis (${Math.round((Date.now() - t1) / 1000)} s)`, not.map((p) => [p, ended[p].how]));
ok(/^NEXT works$/m.test(ended["mariadb-server"].out), `after mariadb-server (${ended["mariadb-server"].how}) the next package installs and runs`, ended["mariadb-server"].out.slice(-900));
});
for (const p of procs) p.kill();
done();
