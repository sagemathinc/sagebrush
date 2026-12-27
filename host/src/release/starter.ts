// What the service runs (<dir>/bin/start): a few lines of sh that start the host's program, bin/current, and give a new
// version its trial. So a new version that never gets to run a line of its own, or that hangs, is gone back from too.
//   - No pending upgrade (upgrade.ts Pending): bin/current takes this process's place, and nothing else is done.
//   - A pending upgrade to the version bin/current names: this start is counted (a line in <dir>/upgrade-starts) before
//     the program runs. After MAX_ATTEMPTS counted starts, bin/current goes back to the version it came from, which runs
//     at once, and does the rest itself (upgrade.ts startupCheck): the note, the failed versions, its state files. The
//     counts are put aside then (upgrade-starts.back): one from before they were counted here would leave them, and the
//     same version installed again be gone back from before it ran.
//   - Where it can't go back (no new link on a full disk, and bin/previous is another version's), the new version is
//     started as before, counted and looked after, and tries to go back itself.
//   - But a new version that got as far as bringing state files up to its own formats (there are copies of the old ones)
//     gets PUT_BACK_STARTS more, in which it does nothing but put them back and go back itself: the version before may be
//     one that doesn't know of the copies, and couldn't read the files.
//   - A new version still on trial after TRIAL_SECONDS, not counting the time it waits for its port, is hung: it's ended,
//     and the service starts it again, which counts.
// Each step is one append or one rename, so a power cut between any two leaves something the next start goes on from.
// It's written when a host is installed, never by an upgrade: what guards a new version isn't new itself. So the lines of
// upgrade-pending.json it reads ("from", "to", "waits", each on its own) have to stay as they are.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../state-file.ts";

/** Set in the environment of a host this started: "1", its start is counted already; "0", it couldn't be. */
export const STARTER_ENV = "SB_HOST_STARTER";
/** How many starts a new version gets to come up healthy; the next one goes back. */
export const MAX_ATTEMPTS = 2;
/** How many more it gets, if it changed state files, to put them back and go back itself. */
export const PUT_BACK_STARTS = 2;
/** How long one start may take: two minutes to come up, and then to stay up for a while (upgrade.ts SETTLE_MS).
 *  (SB_TRIAL_SECONDS: a test's own) */
export const TRIAL_SECONDS = 150;

export const STARTER = `#!/bin/sh
# sagebrush-host start: runs bin/current, and goes back to the version before when a new one doesn't come up.
bin=\${0%/*} dir=\${0%/*}/..
pending=$dir/upgrade-pending.json starts=$dir/upgrade-starts counted=1
if [ -f "$pending" ]; then
  had=\${PATH+x} was=\${PATH-}
  PATH=/usr/bin:/bin:/usr/sbin:/sbin\${was:+:$was}
  export PATH
  field() { sed -n "s/^ *\\"$1\\": *\\"\\([0-9A-Za-z.-]*\\)\\",*\\$/\\1/p" "$pending" | head -n 1; }
  exe() { echo "$dir/versions/$1/sagebrush-host"; }
  # (an ELF program's processor; nothing for any other file)
  cpu() { od -An -tx1 -N20 "$1" 2>/dev/null | tr -d ' \\n' | sed -n 's/^7f454c46.\\{28\\}\\(....\\)$/\\1/p'; }
  from=$(field from) to=$(field to)
  if [ -n "$to" ] && [ "$(readlink "$bin/current")" = "../versions/$to/sagebrush-host" ]; then
    n=$(grep -cxF -e "$to" "$starts" 2>/dev/null)
    most=${MAX_ATTEMPTS}
    [ -d "$dir/state/before-$from" ] && most=${MAX_ATTEMPTS + PUT_BACK_STARTS}
    # (a link renamed into place; where none can be made, bin/previous, which is that version's: that needs no room)
    back() {
      rm -f "$bin/current.tmp-$$"
      ln -s "../versions/$from/sagebrush-host" "$bin/current.tmp-$$" && mv -f "$bin/current.tmp-$$" "$bin/current" && return
      [ "$(readlink "$bin/previous")" = "../versions/$from/sagebrush-host" ] && mv -f "$bin/previous" "$bin/current"
    }
    if [ "\${n:-0}" -ge "$most" ] && [ -n "$from" ] && [ -x "$(exe "$from")" ] && back; then
      echo "[upgrade] $to didn't come up in $n starts: back to $from" >&2
      mv -f "$starts" "$starts.back"
    else
      # (on a full disk it may not be: the host then counts it, once it runs)
      echo "$to" >> "$starts" || counted=0
      # (never run a program for another processor: sh would take it for a script of its own)
      a=$(cpu "$(exe "$to")") b=$(cpu "$(exe "$from")")
      if [ -n "$a" ] && [ -n "$b" ] && [ "$a" != "$b" ]; then
        echo "[upgrade] $to is a program for another processor" >&2
        exit 1
      fi
      # (what looks after this start: no child of the host's, and gone with it)
      case \${SB_TRIAL_SECONDS-} in "" | *[!0-9]*) most=${TRIAL_SECONDS} ;; *) most=$SB_TRIAL_SECONDS ;; esac
      ( (
        i=0
        while [ "$i" -lt "$most" ]; do
          sleep 1
          kill -0 $$ 2>/dev/null && [ -f "$pending" ] || exit 0
          grep -q "^ *\\"waits\\": *$$,*\$" "$pending" || i=$((i + 1))
        done
        echo "[upgrade] $to isn't up after $i seconds: ended" >&2
        kill -9 $$
      ) </dev/null >/dev/null & )
    fi
  fi
  if [ -n "$had" ]; then PATH=$was; else unset PATH; fi
fi
${STARTER_ENV}=$counted
export ${STARTER_ENV}
exec "$bin/current" "$@"
`;

/** How any version's begins (one half written may have nothing yet). */
export const STARTER_RE = /^(#!\/bin\/sh\n# sagebrush-host start: |$)/;
/** Is <dir>/bin/start something of the person's own? It's never written over then, nor run: the service runs bin/current,
 *  and a new version counts its own starts (upgrade.ts). */
export function startIsTheirs(dir: string): boolean {
  const f = join(dir, "bin", "start");
  try { const s = lstatSync(f); return !s.isFile() || s.size > 1 << 16 || !STARTER_RE.test(readFileSync(f, "utf8")); }
  catch (e) { return (e as NodeJS.ErrnoException).code !== "ENOENT"; }
}
/** <dir>/bin/start, as this version has it (`again`: also over another version's). */
export function placeStarter(dir: string, again: boolean) {
  if (startIsTheirs(dir)) return;
  const f = join(dir, "bin", "start"), had = existsSync(f);
  if (had && (!again || readFileSync(f, "utf8") === STARTER)) return;
  mkdirSync(join(dir, "bin"), { recursive: true, mode: 0o700 });
  const tmp = `${f}.tmp-${randomBytes(4).toString("hex")}`;
  try { writeFileAtomic(tmp, STARTER); chmodSync(tmp, 0o755); renameSync(tmp, f); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}
