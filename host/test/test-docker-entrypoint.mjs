// The container's supervisor (host/docker/entrypoint.sh): the image's executable adopted when it's newer, the host run
// with SB_HOST_SERVICE=1, run again after exit 75 (an upgrade's restart), and any other exit passed on.
//   bun host/test/test-docker-entrypoint.mjs
// ci: checks.1 order=68 runner=bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, tempHome } from "./kit.mjs";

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
done();
