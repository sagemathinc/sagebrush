// The container's supervisor (host/docker/entrypoint.sh): the image's executable adopted when it's newer, the host run
// with SB_HOST_SERVICE=1, run again after exit 75 (an upgrade's restart), and any other exit passed on.
//   bun host/test/test-docker-entrypoint.mjs
// ci: checks.1 order=68 runner=bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("docker-entrypoint");
const entry = new URL("../docker/entrypoint.sh", import.meta.url).pathname;
// (a stand-in image executable: "adopt" records its arguments and makes bin/start a script that exits with the codes
//  in $CODES, one per start, recording each start's arguments and SB_HOST_SERVICE)
const setup = (codes) => {
  const h = tempHome("sbdock-"), dir = join(h, "host"), img = join(h, "img");
  writeFileSync(img, `#!/bin/sh
echo "$@" >> "${h}/adopt.log"
mkdir -p "$4/bin"
cat > "$4/bin/\${START:-start}" <<'X'
#!/bin/sh
# sagebrush-host start: a stand-in
n=$(cat "$HOME/n" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "$HOME/n"
echo "start $n service=$SB_HOST_SERVICE args=$*" >> "$HOME/starts.log"
set -- ${codes.join(" ")}
shift $((n - 1)); exit "$1"
X
chmod +x "$4/bin/\${START:-start}"
`, { mode: 0o755 });
  return { h, dir, img };
};
const run = ({ h, dir, img }, args = [], env = {}) => Bun.spawnSync(["sh", entry, ...args], { env: { ...env, HOME: h, PATH: process.env.PATH, SB_HOST_DIR: dir, SB_IMAGE_HOST: img }, stdout: "pipe", stderr: "pipe" });
let s = setup([75, 75, 0]);
let r = run(s, ["--relay", "wss://r.example"]);
const starts = readFileSync(join(s.h, "starts.log"), "utf8").trim().split("\n");
ok(r.exitCode === 0 && starts.length === 3, "exit 75 starts the host again; exit 0 ends the container", { code: r.exitCode, starts });
ok(starts.every((l) => /service=1 args=run --dir .*\/host --relay wss:\/\/r\.example$/.test(l)), "each start runs bin/start run --dir <the volume's folder> with the container's arguments, as a service", starts);
ok(readFileSync(join(s.h, "adopt.log"), "utf8").trim() === `adopt --if-newer --dir ${s.dir}`, "the image's executable is adopted only if newer (the host may have upgraded itself in the volume)");
s = setup([75, 3]);
r = run(s);
ok(r.exitCode === 3 && readFileSync(join(s.h, "starts.log"), "utf8").trim().split("\n").length === 2, "any other exit code ends the container with that code");
ok(/restarting \(upgrade\)/.test(r.stderr.toString()), "a restart says why");
s = setup([75, 0]); mkdirSync(join(s.dir, "bin"), { recursive: true });
writeFileSync(join(s.dir, "bin", "start"), `#!/bin/sh\necho mine >> "${s.h}/mine.log"\n`, { mode: 0o755 });
r = run(s, [], { START: "current" });
ok(r.exitCode === 0 && readFileSync(join(s.h, "starts.log"), "utf8").trim().split("\n").length === 2 && !existsSync(join(s.h, "mine.log")), "a bin/start of the person's own isn't run: bin/current is", { code: r.exitCode, err: r.stderr.toString() });
// (docker exec CONTAINER sagebrush-host ...: the image's executable until the folder has one, then the folder's)
{
  const cli = new URL("../docker/cli.sh", import.meta.url).pathname, h = tempHome("sbdock-"), dir = join(h, "host"), img = join(h, "img");
  const say = (f, who) => writeFileSync(f, `#!/bin/sh\necho "${who} $*"\n`, { mode: 0o755 });
  const go = (env) => Bun.spawnSync(["sh", cli, "pair", "--dir", "/a b"], { env: { HOME: h, PATH: process.env.PATH, SB_IMAGE_HOST: img, ...env }, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
  say(img, "image");
  const early = go({ SB_HOST_DIR: dir });
  mkdirSync(join(dir, "bin"), { recursive: true }); mkdirSync(join(h, ".sagebrush-host", "bin"), { recursive: true });
  say(join(dir, "bin", "current"), "folder"); say(join(h, ".sagebrush-host", "bin", "current"), "usual");
  ok(early === "image pair --dir /a b" && go({ SB_HOST_DIR: dir }) === "folder pair --dir /a b" && go({}) === "usual pair --dir /a b", "sagebrush-host in the container: the image's executable before the entrypoint has put one in the folder, then the folder's", early);
  const df = readFileSync(new URL("../docker/Dockerfile", import.meta.url), "utf8");
  ok(/^COPY cli\.sh \/usr\/local\/bin\/sagebrush-host$/m.test(df) && /^RUN chmod 755 .*\/usr\/local\/bin\/sagebrush-host$/m.test(df), "…and the image has it on its PATH, executable");
}
// (docker stop: the host is asked to end, waited for, and not started again)
{
  const h = tempHome("sbdock-"), dir = join(h, "host"), img = join(h, "img"), rel = join(h, "release");
  writeFileSync(img, `#!/bin/sh
mkdir -p "$4/bin"
cat > "$4/bin/start" <<'X'
#!/bin/sh
# sagebrush-host start: a stand-in
echo "$*" >> "$HOME/starts.log"
trap 'sleep 1; echo ended >> "$HOME/starts.log"; exit 75' TERM
while :; do sleep 0.1; done
X
chmod +x "$4/bin/start"
`, { mode: 0o755 });
  writeFileSync(rel, "https://r.example/host/dev\ndev\n");
  const p = Bun.spawn(["sh", entry, "--channel", "stable"], { env: { HOME: h, PATH: process.env.PATH, SB_HOST_DIR: dir, SB_IMAGE_HOST: img, SB_IMAGE_RELEASE: rel }, stdout: "ignore", stderr: "ignore" });
  const log = () => { try { return readFileSync(join(h, "starts.log"), "utf8").trim().split("\n"); } catch { return []; } };
  await until(() => log().length === 1, 15_000);
  // (a stand-in's trap is there a moment after its first line)
  await new Promise((r) => setTimeout(r, 500));
  p.kill("SIGTERM");
  const code = await p.exited;
  ok(code === 0 && log().length === 2 && log()[1] === "ended", "asked to stop, it asks the host, waits for it, and starts no other", { code, log: log() });
  ok(log()[0] === `run --dir ${dir} --update-url https://r.example/host/dev --channel dev --channel stable`, "it updates from the folder its image was made from; the person's own options come after, and win", log()[0]);
}
// (which folders the start takes: docker/start.sh, whose other rows need a real container: test/docker/run.mjs)
{
  const start = new URL("../docker/start.sh", import.meta.url).pathname, h = tempHome("sbdock-");
  const may = (f, place = "", kind = "", env = {}) => Bun.spawnSync(["sh", start, "check-folder", f, place, kind], { env: { PATH: process.env.PATH, ...env }, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
  const yes = ["/home/al/proj", "/home/al/my proj/x", "/Users/al/proj", "/srv/data", "/mnt/d", "/tmp/x", "/home/al/configure", "/var/home/al/proj", "/mnt/c/Users/al/proj"].filter((f) => may(f) !== "");
  ok(!yes.length, "folders that are shared as they are", yes.map((f) => [f, may(f)]));
  const no = ["/", "/home", "/Users", "/home/al", "/Users/al", "/root", "/etc", "/usr/local", "/var/run", "/home/al/.ssh", "/home/al/.config", "/home/al/.config/gh", "/home/al/.claude", "/Users/al/.codex", "/home/agent/a/x", "/home/al/.local/bin", "/home/al/bin", "/home/agent", "/opt", "/var/home/al", "/mnt/c", "/mnt/c/Users", "/mnt/c/Users/al"].filter((f) => may(f) === "");
  ok(!no.length, "a whole home folder, the system's, and those of keys and programs aren't", no);
  mkdirSync(join(h, ".ssh"));
  ok(/whole home folder.*SB_FOLDERS=any/.test(may(h)) && /whole home folder/.test(may("/data", "/home/al")) && may(h, "", "", { SB_FOLDERS: "any" }) === "", "nor a home folder under another name, without the word for it", may(h));
  const sock = [["/tmp"], ["/private/tmp"], ["/dev/shm"], ["/run/user/1000"], ["/x", "/tmp"], ["/x", "/", "tmpfs"], ["/x", "/tmp/tmux-1000"]];
  const open = sock.filter((a) => !/sockets.*SB_RIGHTS=any/.test(may(...a, ...Array(3 - a.length).fill(""), { SB_FOLDERS: "any" })));
  ok(!open.length && may("/x", "/tmp", "", { SB_RIGHTS: "any" }) === "", "nor one where programs of the computer keep their sockets: that's SB_RIGHTS=any's alone", open);
}
// (what it says is open: docker/open.jq. Where a right may lead round a wall, no wall is claimed)
if (Bun.which("jq")) {
  const jq = new URL("../docker/open.jq", import.meta.url).pathname;
  const said = (o) => Bun.spawnSync(["jq", "-r", "-f", jq], { stdin: Buffer.from(JSON.stringify({ network: "closed", any_rights: false, all_rights: false, folders: ["/p", "/q r"], read_only: ["/q r"], others: [], ...o })), stdout: "pipe", stderr: "pipe" }).stdout.toString();
  const first = said({}), rights = said({ any_rights: true }), open = said({ network: "open" }), none = said({ folders: [], read_only: [] });
  ok(/these folders of this computer: \/p, \/q r \(read only\)\.\n/.test(first) && /internet only.*closed/.test(first) && /no folder of this computer\.\n/.test(none), "it says which folders are open, which of them to be read only, and what's closed", first + none);
  ok(/may reach everything on this computer/.test(rights) && !/internet only|closed|Agents reach/.test(rights), "with SB_RIGHTS=any it claims no wall", rights);
  ok(/\/q r \(read only\), and whatever this computer's own services hand out/.test(open) && !/closed|only\./.test(open), "with the network open, the computer's services stand beside the folders", open);
}
done();
