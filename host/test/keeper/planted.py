# Does the checker see a fault? Each of these is put into a copy of step.rs or side.ts; the case named must then break,
# with the rule named. One that passes is a hole in the checker.
#   python3 planted.py        (cargo with wasm32-unknown-unknown, bun; ~1 min)
import json, os, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
here = os.path.dirname(os.path.abspath(__file__)); host = os.path.dirname(os.path.dirname(here))
R, T = 'keeper/src/step.rs', 'src/keeper/side.ts'
P = [
  ('output counts before it is on disk', R, 'Event::Got(k) => { self.held += k;', 'Event::Got(k) => { self.held += k; self.size += k;', 'plain'),
  ('a message it has had counts as the next one', R, 'if n <= self.taken { o.add(Act::Skip); o.add(Act::Status); return o; }', 'let n = if n <= self.taken { self.taken + 1 } else { n };', 'host2late'),
  # (an older host that may still write isn't here: there is never one, by the kernel's lock. kill-steps.ts asks the real one)
  ('the ring has no end', R, 'self.held < self.ring && ', '', 'still'),
  ('the limit of what is kept stops a turn for good', R, '(self.writer != NOBODY || self.size - self.first < self.most_kept)', 'self.size - self.first < self.most_kept', 'kept'),
  ('a full disk is never tried again', R, 'pub fn wants_retry(&self) -> bool { self.full }', 'pub fn wants_retry(&self) -> bool { false }', 'full'),
  ('two may claim one folder: a lost claim starts the agent', R, 'if ok { self.phase = Phase::Starting; o.add(Act::Start); } else { self.gone(&mut o); }', 'let _ = ok; self.phase = Phase::Starting; o.add(Act::Start);', 'slow'),
  ('half a message counts as one when its host dies', R, 'if self.part != 0 && !self.naming { self.part = 0; self.part_len = 0; o.add(Act::DropPart); }', '', 'host2late'),
  ('the end is said before the last output is read', R, 'if self.held == 0 { o.add(Act::Drain); }\n', 'self.phase = Phase::Ending; o.add(Act::SaveEnded);\n', 'halves'),
  ('taken as soon as it comes, not when it has its name', R, 'self.part = n;\n', 'self.part = n; self.taken = n;\n', 'full'),
  ('a silent folder is removed and not claimed', T, 'return s.mine && !k.ending && s.tries < looks ? { a: "wait", why: "starting", tries: s.tries++ } : { a: "void", gen };', 'return s.mine && !k.ending && s.tries < looks ? { a: "wait", why: "starting", tries: s.tries++ } : over("void");', 'slow'),
  ('how it ended is asked before whether it listens', T, '    if (s.sore) {', '    if (s.ended === undefined) return { a: "ended", gen };\n    if (s.ended === null) return { a: "endAll", gen };\n    if (s.sore) {', 'host2late'),
  ('after a cut the session is not asked', T, 'const not = (id: string) => !e.seen.includes(id)', 'const not = (id: string) => true', 'both'),
  ('a turn cut off is not told to go on', T, '...(cut ? [goOn(e.gen)] : [])', '...[]', 'both'),
  ('it is written to before the log says so', T, 'if (st.taken < k.sends.length) {', 'if (st.taken < k.sends.length + k.wants.length) { if (st.taken >= k.sends.length) { const n = st.taken + 1; if (s.wrote !== n) { s.wrote = n; s.refusals = st.refusals; return { a: "write", n, id: k.wants[0] }; } }', 'host2late'),
  ('what is left of a dead keeper is not ended', T, 'if (s.ended === null) return { a: "endAll", gen };', '', 'both'),
  ('output is given up while its turn runs', T, 'if (!must && k.from - s.kept >= s.cut) { s.kept = k.from; return { a: "kept", to: k.from }; }', 'if (!must && k.pos - s.kept >= s.cut) { s.kept = k.pos; return { a: "kept", to: k.pos }; }', 'host2late'),
  ('one below `now` is greeted', T, 'if (!s.greeted) { if (must === "now") return null; s.greeted', 'if (!s.greeted) { s.greeted', 'now'),
  ('a dealt with message is given again after a power cut', T, 'lost = k.open.filter(not)', 'lost = k.sends.filter(not)', 'power'),
  ('the person\'s restart hides a floor', T, 'must = below === "now" ? below : k.ending ??', 'must = k.ending ?? (below === "now" ? below : null) ??', 'asked2'),
  ('a line is put in the log twice after a start', T, 's.lines = ev.lines.filter((l) => l.end > s.k.pos);', 's.lines = ev.lines;', 'host2late'),
  ('one that never works is started again and again', T, 'const work = k.wants.length > 0 && k.fails < MOST_FAILS;', 'const work = k.wants.length > 0;', 'never'),
]
W = 'keeper/target/wasm32-unknown-unknown/release/sb_keeper_check.wasm'
def one(p):
    what, file, a, b, case = p
    d = tempfile.mkdtemp(prefix='planted-')
    try:
        for f in ['keeper', 'src/keeper', 'test/keeper']: shutil.copytree(f'{host}/{f}', f'{d}/{f}', ignore=shutil.ignore_patterns('target'))
        s = open(f'{d}/{file}').read()
        if s.count(a) != 1: return what, case, f'the place is there {s.count(a)} times'
        open(f'{d}/{file}', 'w').write(s.replace(a, b))
        if file == R:
            c = subprocess.run(['cargo', 'build', '-q', '--release', '--lib', '--target', 'wasm32-unknown-unknown'], cwd=f'{d}/keeper', capture_output=True, text=True)
            if c.returncode: return what, case, 'does not build: ' + c.stderr[-300:]
            w = f'{d}/{W}'
        else: w = f'{host}/{W}'
        r = subprocess.run(['bun', f'{d}/test/keeper/check.ts', case, w], capture_output=True, text=True, timeout=400)
        l = r.stdout.strip().split('\n')[-1]
        return what, case, ('found: ' + json.loads(l)['broken'][:70] if r.returncode == 1 and 'broken' in l else f'NOT FOUND ({r.returncode}) {l[:120]} {r.stderr[-200:]}')
    except subprocess.TimeoutExpired: return what, case, 'NOT FOUND (time)'
    finally: shutil.rmtree(d, ignore_errors=True)
# (what a fault in side.ts is checked with)
subprocess.run(['cargo', 'build', '-q', '--release', '--lib', '--target', 'wasm32-unknown-unknown'], cwd=f'{host}/keeper', check=True)
def told(p): r = one(p); print(' | '.join(r), flush=True); return r
with ThreadPoolExecutor(int(os.environ.get('AT', '6'))) as e: res = list(e.map(told, P))
bad = [r for r in res if not r[2].startswith('found')]
print(json.dumps({'planted': len(P), 'found': len(P) - len(bad)})); sys.exit(bool(bad))
