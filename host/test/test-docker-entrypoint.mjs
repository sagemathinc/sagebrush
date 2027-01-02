// The container's supervisor (host/docker/entrypoint.sh): the image's executable adopted when it's newer, the host run
// with SB_HOST_SERVICE=1, run again after exit 75 (an upgrade's restart), and any other exit passed on.
//   bun host/test/test-docker-entrypoint.mjs
// ci: checks.1 order=68 runner=bun
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  const yes = ["/home/al/proj", "/home/al/my proj/x", "/Users/al/proj", "/srv/data", "/mnt/d", "/tmp/x", "/home/al/configure", "/var/home/al/proj", "/mnt/c/Users/al/proj", "/home/al/Library"].filter((f) => may(f) !== "");
  ok(!yes.length, "folders that are shared as they are", yes.map((f) => [f, may(f)]));
  const no = ["/", "/home", "/Users", "/home/al", "/Users/al", "/root", "/etc", "/usr/local", "/var/run", "/home/al/.ssh", "/home/al/.config", "/home/al/.config/gh", "/home/al/.claude", "/Users/al/.SSH", "/Users/al/Library", "/home/al/.azure", "/home/al/.sagebrush-host", "/Users/al/.codex", "/home/agent/a/x", "/home/al/.local/bin", "/home/al/bin", "/home/agent", "/opt", "/var/home/al", "/mnt/c", "/mnt/c/Users", "/mnt/c/Users/al"].filter((f) => may(f) === "");
  ok(!no.length, "a whole home folder, the system's, and those of keys and programs aren't", no);
  mkdirSync(join(h, ".ssh"));
  ok(/whole home folder.*SB_FOLDERS=any/.test(may(h)) && /whole home folder/.test(may("/data", "/home/al")) && may(h, "", "", { SB_FOLDERS: "any" }) === "", "nor a home folder under another name, without the word for it", may(h));
  ok(/another name|needs its own/.test(may("/run/media/al/DISK/proj")) && may("/data", "/proj", "ext4") === "", "a disk's folder is shared under another name");
  const sock = [["/tmp"], ["/private/tmp"], ["/dev/shm"], ["/run/user/1000"], ["/x", "/tmp"], ["/x", "/", "tmpfs"], ["/x", "/tmp/tmux-1000"]];
  const open = sock.filter((a) => !/sockets.*SB_RIGHTS=any/.test(may(...a, ...Array(3 - a.length).fill(""), { SB_FOLDERS: "any" })));
  ok(!open.length && may("/x", "/tmp", "", { SB_RIGHTS: "any" }) === "", "nor one where programs of the computer keep their sockets: that's SB_RIGHTS=any's alone", open);
}
// (the image that the setup page names: none, or one by its version and its sum)
{
  const { version, image, ...more } = JSON.parse(readFileSync(new URL("../docker/image.json", import.meta.url), "utf8"));
  ok(!Object.keys(more).length && (version === null && image === null || /^\d+\.\d+\.\d+-[1-9]\d*$/.test(version) && image.startsWith(`ghcr.io/sagemathinc/sagebrush-host:${version}@sha256:`) && /@sha256:[0-9a-f]{64}$/.test(image)), "docker/image.json names no image, or one by version and sum", { version, image });
}
// (what isn't a disk, but the kernel's own view of the computer: by its name, and one that has no name there by its size. /proc plays that one)
{
  const start = new URL("../docker/start.sh", import.meta.url).pathname;
  const kernels = (kind, f) => Bun.spawnSync(["sh", start, "check-kind", kind, f], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim() === "the kernel's";
  const open = ["proc", "sysfs", "efivarfs", "bpf", "pstore", "binfmt_misc", "fusectl", "hugetlbfs"].filter((k) => !kernels(k, "/")), disks = ["ext4", "xfs", "btrfs", "nfs4", "tmpfs", "fuse.sshfs", "virtiofs"].filter((k) => kernels(k, "/"));
  ok(!open.length && !disks.length && kernels("one-to-come", "/proc") && !kernels("fuse.other", "/proc"), "the kernel's own kinds are told from disks, also one that isn't named", { open, disks });
}
// (what may be mounted, whatever the words, by the kernel's record: docker/start.sh check-mounts)
{
  const start = new URL("../docker/start.sh", import.meta.url).pathname, h = tempHome("sbdock-"), file = join(h, "record"), id = "0123456789abcdef".repeat(4);
  const DOCKERS = `20 1 0:50 / / rw - overlay overlay rw
21 20 0:51 / /proc rw - proc proc rw
22 20 0:52 / /dev rw - tmpfs tmpfs rw
23 22 0:53 / /dev/pts rw - devpts devpts rw,gid=5,mode=620,ptmxmode=666
24 20 0:54 / /sys ro - sysfs sysfs ro
25 24 0:29 / /sys/fs/cgroup ro - cgroup2 cgroup rw
26 22 0:55 / /dev/mqueue rw - mqueue mqueue rw
27 22 0:56 / /dev/shm rw - tmpfs shm rw
28 20 8:1 /var/lib/docker/containers/${id}/resolv.conf /etc/resolv.conf rw - ext4 /dev/sda1 rw
29 20 8:1 /var/lib/docker/containers/${id}/hosts /etc/hosts rw - ext4 /dev/sda1 rw
30 20 8:1 /var/lib/docker/volumes/h/_data /home/agent rw - ext4 /dev/sda1 rw
31 20 8:1 /var/lib/docker/volumes/o/_data /var/lib/sagebrush rw - ext4 /dev/sda1 rw
32 20 0:20 /docker-init /usr/sbin/docker-init ro - tmpfs tmpfs rw
33 21 0:51 /bus /proc/bus ro - proc proc rw
34 21 0:52 /null /proc/kcore rw - tmpfs tmpfs rw
35 24 0:57 / /sys/firmware ro - tmpfs tmpfs ro
`;
  const may = (...more) => { writeFileSync(file, DOCKERS + more.map(([name, place, disk = "8:1"], i) => `${40 + i} 20 ${disk} ${place ?? name} ${name} rw - ext4 /dev/sda1 rw\n`).join("")); return Bun.spawnSync(["sh", start, "check-mounts", file], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim(); };
  const fine = [may(), may(["/home/al/a"], ["/home/al/ab"]), may(["/p", "/home/al/a"], ["/home/al/my\\040x"])];
  ok(fine.every((w) => w === ""), "Docker's own mounts, the two volumes, and folders beside each other may be", fine);
  const own = [["/home/agent/x"], ["/home/agent/a/one.txt", "/home/al/one.txt"], ["/home/agent/a/my\\040sock", "/home/al/s"], ["/var/lib/sagebrush/host/x", "/home/al/x"]].map((m) => may(m));
  ok(own.every((w) => /lies in a folder that this image needs itself/.test(w)) && own[2].startsWith("/home/agent/a/my sock "), "nothing may be mounted within the two volumes", own);
  ok(/has to be a volume of Docker's/.test(may(["/home/agent", "/home/al"])), "nor a folder of the computer in place of one");
  const inner = [may(["/home/al/a"], ["/home/al/a/x/sub"]), may(["/one", "/home/al/A"], ["/y", "/home/al/a/x/sub"]), may(["/home/al/a"], ["/etc/hosts", "/home/al/a/hosts"])];
  ok(inner.every((w) => /lies in .*, which you share already: leave out the inner one\./.test(w)), "nor one chosen folder or file in another, by its name or its place", inner);
  // (Docker's own are told by kind too: the computer's under the same names are listed, for SB_RIGHTS=any to allow and name)
  const listed = (record, own = "1") => { writeFileSync(file, record); return Bun.spawnSync(["sh", start, "check-listed", file, own], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim().split("\n").join(" "); };
  const swap = (name, line) => { const all = DOCKERS.split("\n"), at = all.findIndex((l) => l.split(" ")[4] === name); all[at] = line; return all.join("\n"); };
  const tty = `${DOCKERS}36 22 0:53 /0 /dev/console rw - devpts devpts rw,gid=5,mode=620,ptmxmode=666\n`, old = `${swap("/sys/fs/cgroup", "25 24 0:58 / /sys/fs/cgroup ro - tmpfs tmpfs rw,mode=755")}37 25 0:30 /docker/x /sys/fs/cgroup/memory ro - cgroup cgroup rw,memory\n`;
  ok(listed(DOCKERS) === "" && listed(tty) === "" && listed(old) === "", "Docker's own are known as such, with a terminal and with the older control groups too", [listed(DOCKERS), listed(tty), listed(old)]);
  const theirs = [
    ["/proc", DOCKERS, ""],
    ["/proc/sys", `${DOCKERS}38 21 0:22 /sys /proc/sys ro - proc proc rw\n`],
    ["/sys", swap("/sys", "24 20 0:21 / /sys rw - sysfs sysfs rw")],
    ["/sys/fs/cgroup", swap("/sys/fs/cgroup", "25 24 0:29 / /sys/fs/cgroup rw - cgroup2 cgroup2 rw")],
    ["/dev", swap("/dev", "22 20 0:5 / /dev rw - devtmpfs udev rw,mode=755")],
    ["/dev/pts", swap("/dev/pts", "23 22 8:1 /home/al/a /dev/pts rw - ext4 /dev/sda1 rw")],
    ["/dev/pts", swap("/dev/pts", "23 22 0:24 / /dev/pts rw - devpts devpts rw,gid=5,mode=620,ptmxmode=000")],
    ["/dev/mqueue", swap("/dev/mqueue", "26 22 8:1 /home/al/a /dev/mqueue rw - ext4 /dev/sda1 rw")],
    ["/dev/console", `${DOCKERS}36 22 0:5 /console /dev/console rw - devtmpfs udev rw\n`],
    ["/dev/shm", swap("/dev/shm", "27 22 0:25 / /dev/shm rw - tmpfs tmpfs rw")],
    ["/sys/firmware", swap("/sys/firmware", "35 24 0:26 /user /sys/firmware ro - tmpfs tmpfs rw")],
  ].map(([name, record, own]) => [name, listed(record, own), (writeFileSync(file, record), Bun.spawnSync(["sh", start, "check-mounts", file], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString())]);
  ok(theirs.every(([name, got, never]) => got === name && never === ""), "the computer's own /proc, /sys, /dev and what lies in them aren't taken for Docker's, by their kind", theirs);
  // (Docker's -v brings along what's mounted below: with the computer's /proc, /sys or /dev that's refused, or named, once, for the outer one.
  //  And with the computer's /dev, what Docker lays over parts of /proc is that one's null)
  const along = [
    ["/x", `${DOCKERS}50 20 0:24 / /x ro - proc proc rw\n51 50 0:34 / /x/sys/fs/binfmt_misc ro - autofs systemd-1 rw\n`],
    ["/x", `${DOCKERS}50 20 0:21 / /x rw - sysfs sysfs rw\n51 50 0:22 / /x/fs/cgroup rw - cgroup2 cgroup2 rw\n52 50 8:1 /home/al/a /x/a rw - ext4 /dev/sda1 rw\n`],
    ["/dev", DOCKERS.replace("22 20 0:52 / /dev rw - tmpfs tmpfs rw", "22 20 0:7 / /dev rw - devtmpfs devtmpfs rw").replace("34 21 0:52 /null /proc/kcore rw - tmpfs tmpfs rw", "34 21 0:7 /null /proc/kcore rw - devtmpfs devtmpfs rw")],
  ].map(([name, record]) => [name, listed(record), Bun.spawnSync(["sh", start, "check-mounts", file], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString()]);
  ok(along.every(([name, got, never]) => got === name && never === ""), "what comes along with the computer's /proc, /sys or /dev isn't taken for a folder in another", along);
  // (but a name that looks alike is one of its own, and a folder within a folder stays refused beside them)
  const beside = `${DOCKERS}50 20 0:24 / /x ro - proc proc rw\n51 20 8:1 /home/al/a /xy rw - ext4 /dev/sda1 rw\n`;
  const both = `${beside}52 51 8:1 /home/al/b /xy/b rw - ext4 /dev/sda1 rw\n`;
  ok(listed(beside) === "/x /xy" && /^\/xy\/b lies in \/xy,/.test((writeFileSync(file, both), Bun.spawnSync(["sh", start, "check-mounts", file], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString())), "…and other folders beside them are looked at as ever", listed(beside));
  // (with sudo on: a program that has its owner's rights, in a folder or by itself; and a folder that can't be looked through)
  const d = join(h, "has"), by = (f) => Bun.spawnSync(["sh", start, "check-bits", f, join(h, "errors")], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
  mkdirSync(join(d, "in"), { recursive: true }); writeFileSync(join(d, "it"), ""); writeFileSync(join(d, "plain"), "");
  const none = [by(d), by(join(d, "plain"))]; chmodSync(join(d, "it"), 0o4755);
  const has = [by(d), by(join(d, "it"))]; chmodSync(join(d, "it"), 0o644); chmodSync(join(d, "in"), 0);
  const shut = by(d); chmodSync(join(d, "in"), 0o755);
  ok(none.every((w) => w === "") && has.every((w) => w.startsWith(`${join(d, "it")} runs with its owner's rights`)), "a program with its owner's rights is found in a folder, and by itself", { none, has });
  ok(process.getuid() === 0 || /^Couldn't look through all of .*\/in.*read only/.test(shut), "a folder that can't be looked through isn't taken for one without", shut);
}
// (this computer's own addresses, as the line names them: docker/start.sh check-addresses. Data: whole IPv4 addresses, and nothing else)
{
  const start = new URL("../docker/start.sh", import.meta.url).pathname;
  const taken = (v) => { const l = Bun.spawnSync(["sh", start, "check-addresses", v], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stdout.toString().split("\n"), of = (w) => l.filter((x) => x.startsWith(`${w} `)).map((x) => x.slice(w.length + 1)); return { is: of("is"), not: of("not"), public: of("public") }; };
  const usual = taken("203.0.113.7 10.0.0.4 172.17.0.1 2001:db8::1 \n");
  ok(usual.is.join() === "203.0.113.7,10.0.0.4,172.17.0.1" && usual.public.join() === "203.0.113.7" && !usual.not.length, "what hostname -I prints is taken; the public one is known as such", usual);
  const odd = ["word", "0.0.0.0/0", "1.2.3", "203.0.113.1-203.0.113.9", "}", ";flush", "ruleset", "256.1.1.1", "01.2.3.4", "1.2.3.4,5.6.7.8", "$(id)", "`id`", "::1;accept", "203x0x113x1", "1.2.3.4.5"], none = taken(odd.join(" ")), mixed = taken("203.0.113.7\naccept\t10.0.0.4\r\n\x1b[2J");
  ok(!none.is.length && none.not.join() === odd.join(), "nothing else is taken of it: no word, range, part or sign", none);
  ok(mixed.is.join() === "203.0.113.7,10.0.0.4" && mixed.not.join() === "accept,?[2J", "a line's end only parts one from the next, and no odd character is printed", mixed);
  ok(!Object.values(taken("")).flat().length, "an empty one names none");
}
// (what it says is open: docker/open.jq. Where a right may lead round a wall, no wall is claimed)
if (Bun.which("jq")) {
  const jq = new URL("../docker/open.jq", import.meta.url).pathname;
  const said = (o) => Bun.spawnSync(["jq", "-r", "-f", jq], { stdin: Buffer.from(JSON.stringify({ network: "closed", any_rights: false, all_rights: false, sudo: false, folders: ["/p", "/q r"], read_only: ["/q r"], others: [], ...o })), stdout: "pipe", stderr: "pipe" }).stdout.toString();
  const first = said({}), rights = said({ any_rights: true }), root = said({ sudo: true }), open = said({ network: "open" }), none = said({ folders: [], read_only: [] }), only = said({ folders: [], read_only: [], network: "open" }), yours = said({ yours: ["/p"] });
  ok(/these folders of this computer: \/p; \/q r \(read only\)\.\n/.test(first) && /internet only.*closed/.test(first) && /no folder of this computer\.\n/.test(none), "it says which folders are open, which of them to be read only, and what's closed", first + none);
  const other = said({ places: { "/q r": "/home/al/x y" } });
  ok(/\/p; \/q r, which is \/home\/al\/x y on this computer's disk \(read only\)\./.test(other), "where a folder's place outside isn't its name inside, it says both", other);
  ok(/given no folder of this computer, but they reach whatever its own services hand out/.test(only) && /What agents write in \/p can run as you, outside/.test(yours), "no folder but the open network; and a folder that the person's own programs read", only + yours);
  ok(/may reach everything on this computer/.test(rights) && !/internet only|closed|Agents reach/.test(rights) && /Agents are root in this container/.test(root) && !/internet only|closed|Agents reach/.test(root), "with SB_RIGHTS=any, or SB_SUDO=on, it claims no wall", rights + root);
  ok(/\/q r \(read only\), and whatever this computer's own services hand out/.test(open) && !/closed|only\./.test(open), "with the network open, the computer's services stand beside the folders", open);
  const pub = said({ addresses: ["203.0.113.7", "10.0.0.4"], public: ["203.0.113.7"] }), priv = said({ addresses: ["10.0.0.4"], public: [] }), odd = said({ not_taken: ["word", "0.0.0.0/0"] });
  ok(/public: 203\.0\.113\.7\)\.\n/.test(pub) && /none of them is public/.test(priv) && !/can reach its services/.test(pub + priv), "it names the public address that's closed too, or says that none was named", pub + priv);
  ok(/named no address of its own.*agents can reach its services by that address/.test(first) && /named no address/.test(odd) && /Left out of SB_ADDRESSES.*: word; 0\.0\.0\.0\/0\n/.test(odd) && !/named no address|public/.test(open), "with no address named it says what may be open, and what it left out", first + odd);
}
done();
