// What the host's command line tells the person to do next, in one place, so each command it prints works as printed.
//   - Commands name the host's own executable by its path (<dir>/bin/current): sagebrush-host isn't on the PATH, and the
//     installer adds no link in ~/.local/bin (which is often not on the PATH either, or only after the next login; and one
//     name there couldn't serve two host folders). A folder that isn't the default one is named with --dir.
//     In the Docker image (SB_HOST_CONTAINER, set by its Dockerfile) a command goes through docker exec and the image's
//     sagebrush-host wrapper, and an option is given where the container is run: there's no service there to install.
//   - A command is on a line of its own, indented by two spaces, with nothing else on it, so a line, or a block of them,
//     can be copied whole (only a link, or a line of a log after a |, is indented too).
//   - A pairing link with only a loopback port works in a browser on this machine and nowhere else: said with the link,
//     and, where the person is clearly elsewhere (over ssh, or no display here), what to do instead. So is a relay that
//     refuses this host (no relay token, say) or doesn't answer: the link then works from nowhere else either.
//   - Whether the host outlives the person's login (systemd's lingering), and what to do in a shell systemd --user
//     doesn't work in (after su, say).
// Nothing here changes anything; the texts are pure functions of what they're given, tested on their own.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PairAnswer } from "./ask.ts";
import { isInstalled, layout } from "./upgrade.ts";

/** A word for a shell, quoted when it needs it. */
export const shellWord = (s: string) => (/^[A-Za-z0-9_\/.:,=@%+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
/** That the page of the site this host is for (`other`, options.ts siteNotAllowed) is refused over loopback, and what lets it in. */
export const siteText = (other: string, origins: string[]) => `${other} (--site) isn't one of the pages that may connect over loopback (${origins.join(" ")}): over loopback its page is refused. To allow it, give ${shellWord(`--origin=${other}`)} too`;
export const inContainer = (env: Record<string, string | undefined> = process.env) => !!env.SB_HOST_CONTAINER;
/** This container's id, as docker exec takes it (what the runtime mounts into it is from a folder named for it), else a
 *  word to fill in. */
export function containerId(mounts?: string): string {
  try { mounts ??= readFileSync("/proc/self/mountinfo", "utf8"); } catch { mounts = ""; }
  return /containers\/([0-9a-f]{12})[0-9a-f]{52}\//.exec(mounts)?.[1] ?? "CONTAINER";
}
/** The command line that runs `args` for the host in `dir`, as the person can paste it in any shell of theirs. */
export function command(dir: string, ...args: string[]): string {
  const [cmd, ...rest] = args;
  const plain = dir === join(homedir(), ".sagebrush-host") && !process.env.SB_HOST_DIR;
  const program = inContainer() ? ["docker", "exec", containerId(), "sagebrush-host"] : [isInstalled(dir) ? layout(dir).current : "sagebrush-host"];
  return [...program, cmd, ...(plain ? [] : ["--dir", dir]), ...rest].map(shellWord).join(" ");
}
/** Commands under a line of text, each on its own line. */
export const lines = (...commands: string[]) => commands.map((c) => `\n  ${c}`).join("");
/** Is a process alive (another user's too)? */
export const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === "EPERM"; } };
/** This user's name, from the system (id -un): never $USER first, which su and cron can leave wrong or unset, and which
 *  is all that Bun's userInfo() goes by. */
export function userName(): string {
  try { const r = Bun.spawnSync(["id", "-un"], { stdout: "pipe", stderr: "ignore" }), n = r.stdout.toString().trim(); if (r.exitCode === 0 && n) return n; } catch {}
  return process.env.USER || String(process.getuid?.() ?? "USER");
}

/** Why a browser on this machine may well not be the person's: they're here over ssh, there's no display, or this is a
 *  container (which can't tell). */
export function awayFrom(env: Record<string, string | undefined> = process.env, platform: string = process.platform): "ssh" | "no display" | "container" | null {
  if (inContainer(env)) return "container";
  if (env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY) return "ssh";
  return platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY ? "no display" : null;
}
export type LinkInfo = Pick<PairAnswer, "link" | "relay" | "port" | "off">;
/** What the relay's refusal means, and what to do: a paragraph after the link; without a link, all there is to say. */
export function relayOffText(p: LinkInfo, dir: string): string {
  const { at, why, token, down } = p.off!, here = "a browser on this machine";
  return [
    `The relay at ${at} ${why}.${down ? (p.port ? ` Until it can be, the link works only in ${here}.` : " The link works once it can be.") : p.port ? ` The link works only in ${here}.` : ""}`,
    ...(!token ? [] : inContainer()
      ? ["For a link that works anywhere, run the container again, on the same volume, with your relay token in SB_RELAY_TOKEN (-e SB_RELAY_TOKEN)."]
      : [`For a link that works anywhere, set SB_RELAY_TOKEN to your relay token in this terminal (export SB_RELAY_TOKEN=...), and then run:${lines(command(dir, "install"))}`]),
  ].join("\n");
}
/** A pairing link, and where it works. */
export function linkText(p: LinkInfo, o: { dir: string; away: ReturnType<typeof awayFrom>; user: string }): string {
  const out = ["Open this link in the browser you want to pair (it works once, for 5 minutes; never send it to anyone):", `  ${p.link}`];
  // (Chrome asks before a site may connect to 127.0.0.1, and blocks it until the person says yes)
  const ask = "If the browser asks whether the site may reach apps or services on this device, allow it: that's Sagebrush.";
  if (p.off) return [...out, relayOffText(p, o.dir), ...(p.port ? [ask] : [])].join("\n");
  if (p.relay || !p.port) return out.join("\n");
  if (!o.away) return [...out, "Sagebrush has no relay, so the link works only in a browser on this machine.", ask].join("\n");
  return [
    ...out,
    `The link works only in a browser on THIS computer (Sagebrush has no relay)${{ ssh: ", and you're here over ssh", "no display": ", and this computer has no display", container: "" }[o.away]}. To use a browser on another computer, either:`,
    `- forward Sagebrush's port to it. On that computer, with the address you log in to this one with for ADDRESS${o.away === "container" ? " and your name here for YOU" : ""}, run`,
    `  ssh -L ${p.port}:127.0.0.1:${p.port} ${o.away === "container" ? "YOU" : shellWord(o.user)}@ADDRESS`,
    `and then open the link there. The page reaches Sagebrush only while that ssh stays open;`,
    ...(inContainer()
      ? ["- or give Sagebrush a relay that both computers can reach: run the container again, on the same volume, with --relay and its wss:// address after the image's name."]
      : ["- or give Sagebrush a relay that both computers can reach, with its address for RELAY:", `  ${command(o.dir, "install", "--relay=wss://RELAY")}`]),
    ask,
  ].join("\n");
}

/** Whether systemd keeps `user`'s services while they're logged out: null when it can't be told. */
export function lingering(user: string, run: (cmd: string[]) => { ok: boolean; out: string }, folder = "/var/lib/systemd/linger"): boolean | null {
  const r = run(["loginctl", "show-user", user, "--property=Linger", "--value"]);
  if (r.ok && /^(yes|no)$/.test(r.out)) return r.out === "yes";
  // (loginctl knows only users who are logged in or lingering; systemd's own record is a file per user)
  return existsSync(folder) ? existsSync(join(folder, user)) : null;
}
export function lingerText(user: string, on: boolean | null): string {
  if (on) return `It keeps running while you're logged out, and starts at boot (lingering is on for ${user}).`;
  const cmd = `loginctl enable-linger ${shellWord(user)}`;
  return [
    on === null
      ? `Couldn't tell whether lingering is on for ${user}. If it's off, Sagebrush stops when you log out, and doesn't start at boot. To turn it on:`
      : `Sagebrush will STOP when you log out, and won't start at boot: lingering is off for ${user}. To keep it running:`,
    `  ${cmd}`,
    "If that's refused, from an account with sudo:",
    `  sudo ${cmd}`,
  ].join("\n");
}
/** Is this systemctl --user failing because the shell has no user session (su, sudo -u, a container)? */
export const noUserBus = (out: string) => /Failed to connect to (?:the )?(?:user scope )?bus|No medium found|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS/i.test(out);
/** What makes systemctl --user work in such a shell; `then` is what to run after it. */
export function noBusText(user: string, uid: number, then: string[]): string {
  return [
    `This shell has no systemd session for ${user} (usual after su or sudo -u). Log in as ${user} directly (over ssh, say) and run:`,
    ...then.map((c) => `  ${c}`),
    `Or stay in this shell. Once, from an account with sudo (it also keeps Sagebrush running while ${user} is logged out):`,
    // (the second waits until the user's systemd is up: the next lines, pasted at once, find it)
    `  sudo loginctl enable-linger ${shellWord(user)} && sudo systemctl start user@${uid}.service`,
    "and then here:",
    `  export XDG_RUNTIME_DIR=/run/user/${uid}`,
    ...then.map((c) => `  ${c}`),
  ].join("\n");
}
