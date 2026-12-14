// ci: checks.3 order=145
// Replay queue payloads against real git histories, including a cumulative head.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testedTransition } from './size-measure.mjs';

const dir = mkdtempSync(join(tmpdir(), 'merge-queue-'));
const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commit = (path, text) => {
  writeFileSync(join(dir, path), text);
  git('add', path); git('commit', '-qm', text);
  return git('rev-parse', 'HEAD');
};
const root = fileURLToPath(new URL('../', import.meta.url));
const event = (base, head) => ({ action: 'checks_requested', merge_group: { base_sha: base, head_sha: head, base_ref: 'refs/heads/master', head_ref: 'refs/heads/gh-readonly-queue/master/pr-1' } });
const resolve = ev => testedTransition({ cwd: dir, name: 'merge_group', ev });
function classify(ev, labels = '') {
  const path = join(dir, 'event.json');
  writeFileSync(path, JSON.stringify(ev));
  return spawnSync(process.execPath, [join(root, 'scripts/ci-paths.mjs')], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, CI_PATHS_FILES: '', CI_PATHS_ROOT: root,
      GITHUB_EVENT_NAME: 'merge_group', GITHUB_EVENT_PATH: path, GITHUB_SHA: git('rev-parse', 'HEAD'),
      GITHUB_REF: ev.merge_group.head_ref, GITHUB_REF_NAME: String(ev.merge_group.head_ref ?? '').replace(/^refs\/heads\//, ''),
      GITHUB_BASE_REF: '', GITHUB_HEAD_REF: '', CI_PR_LABELS: labels },
  });
}
function full(ev, labels = '') {
  const r = classify(ev, labels);
  assert.equal(r.status, 0, r.stderr);
  const o = Object.fromEntries(r.stdout.trim().split('\n').map(line => line.split('=')));
  for (const key of ['full', 'node', 'web', 'modes', 'engine_smoke', 'engine_full', 'wasm_build', 'webkit', 'web_share', 'web_runner'])
    assert.equal(o[key], 'true', key);
  for (const key of ['docs_only', 'app_only', 'long', 'slow_tests']) assert.equal(o[key], 'false', key);
  return o;
}
// Parse the actual workflows, and run their final guards over failed/skipped upstream jobs.
const workflow = name => JSON.parse(execFileSync('bun', ['-e',
  'console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))',
  join(root, '.github/workflows', name + '.yml')], { encoding: 'utf8' }));
const ci = workflow('ci'), app = workflow('app');
// (the retried download, .github/actions/download-artifact-retry: its three downloads pass only its own inputs, so
// they stay in the current run too, and its inputs offer no token, repository or run id)
{
  const retry = JSON.parse(execFileSync('bun', ['-e',
    'console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))',
    join(root, '.github/actions/download-artifact-retry/action.yml')], { encoding: 'utf8' }));
  assert.deepEqual(Object.keys(retry.inputs).sort(), ['merge-multiple', 'name', 'path', 'pattern']);
  const downloads = retry.runs.steps.filter((st) => st.uses?.startsWith('actions/download-artifact@'));
  assert.equal(downloads.length, 3, 'three attempts');
  for (const st of downloads) assert.deepEqual(Object.keys(st.with).sort(), ['merge-multiple', 'name', 'path', 'pattern']);
  assert.equal(downloads.at(-1)['continue-on-error'], undefined, 'the last attempt fails the step');
  // (the retries key on each attempt's outcome: under continue-on-error its conclusion reads success, so a guard on
  // conclusion would never retry; Codex on #3327)
  assert.deepEqual(downloads.map((st) => st['continue-on-error'] ?? null), [true, true, null]);
  assert.deepEqual(downloads.map((st) => st.id ?? null).slice(0, 2), ['first', 'second']);
  assert.deepEqual(downloads.map((st) => st.if ?? null), [null, "steps.first.outcome == 'failure'", "steps.second.outcome == 'failure'"]);
  const waits = retry.runs.steps.filter((st) => st.run);
  assert.deepEqual(waits.map((st) => st.if), ["steps.first.outcome == 'failure'", "steps.second.outcome == 'failure'"]);
}
for (const w of [ci, app]) {
  assert.deepEqual(w.permissions, { contents: 'read' }, 'queue code gets only a read-only repository token');
  for (const [name, job] of Object.entries(w.jobs)) {
    if (job.permissions) {
      // (changes reads the runs of its own commit, to find the merge queue's run of it: scripts/ci-queue-tested.mjs)
      // (and app.yml's wasm-changes, and ci.yml's changes, read a promotion's runs and check runs: scripts/ci-queue-tested.mjs)
      assert.ok(w === ci ? ['changes', 'size-base', 'wasm-publish', 'size-gate', 'records', 'nightly-red'].includes(name) : name === 'wasm-changes', 'no unexpected token override');
      // (size-gate reads only the queued pull request's labels, for the track-pull label: design/size-gate.md; records
      // only the pull request's comments, for its records-accepted: scripts/accepted.mjs; nightly-red, on the schedule
      // only, reads its run's jobs and writes one issue: scripts/nightly-red.mjs)
      assert.deepEqual(job.permissions, name === 'size-gate' || name === 'records' ? { contents: 'read', 'pull-requests': 'read' } : name === 'nightly-red' ? { contents: 'read', actions: 'read', issues: 'write' }
        : name === 'changes' || name === 'wasm-changes' ? { contents: 'read', actions: 'read', checks: 'read' } : { contents: 'read', actions: 'read' });
      if (name === 'nightly-red') assert.match(job.if, /github\.event_name == 'schedule'/, 'nightly-red writes only on the nightly run');
    }
    for (const step of job.steps ?? []) {
      if (step.uses?.startsWith('actions/download-artifact@') || step.uses === './.github/actions/download-artifact-retry') {
        for (const key of ['github-token', 'repository', 'run-id'])
          assert.equal(step.with?.[key], undefined, 'artifact download stays in the current run');
      }
    }
  }
  assert.deepEqual(w.on.merge_group.types, ['checks_requested']);
  assert.equal(w.on.pull_request?.paths, undefined, 'required workflow has no PR path filter');
}
assert.ok(ci.jobs.ci.needs.includes('engine-nd-neon'));
const guard = (step, env) => spawnSync('bash', ['-e', '-c', step.run], { env: { ...process.env, ...env } }).status;
const ciGuard = ci.jobs.ci.steps[0];
assert.equal(guard(ciGuard, { CHANGES: 'success', RESULTS: 'success skipped' }), 0);
for (const env of [{ CHANGES: 'skipped', RESULTS: 'skipped' }, { CHANGES: 'failure', RESULTS: 'skipped' },
  { CHANGES: 'success', RESULTS: 'success failure' }, { CHANGES: 'success', RESULTS: 'success cancelled' }])
  assert.notEqual(guard(ciGuard, env), 0);
const appGuard = app.jobs['app-ci'].steps[0];
// (in the merge queue the page is built and the desktop builds are not: they run on master's push and nightly)
const passingApp = { EVENT: 'merge_group', PAGE: 'success', APP: 'skipped', WASM_CHANGES: 'success', WASM: 'success' };
assert.equal(guard(appGuard, passingApp), 0);
for (const env of [{ PAGE: 'skipped' }, { APP: 'success' }, { APP: 'failure' }, { WASM_CHANGES: 'skipped' }, { WASM: 'failure' }])
  assert.notEqual(guard(appGuard, { ...passingApp, ...env }), 0);
console.log('PASS: required workflow triggers and aggregate failure/skip guards');

// The size gate's excuse (design/size-gate.md, "Track pulls" and "Accepted growth"): the track-pull label, on a pull
// request's labels or, in the queue, on the queued pull request's; or a comment "size-accepted <sha>" by a user with
// write, maintain or admin permission on the repository (the collaborators permission API, stubbed by STUB_PERMS),
// naming exactly the head this run measures (the pull request's head, or the queued pull request's, read with gh), never the
// size-accepted label, which a new push would carry over (#2315).  gh is stubbed: it answers each api call from a
// fixture, through the step's own --jq filter, so the author filter is the step's.  The real step's script runs.
{
  const step = ci.jobs['size-gate'].steps.find(s => s.id === 'track');
  assert.ok(step, "size-gate's \"a track pull?\" step");
  const stub = mkdtempSync(join(tmpdir(), 'gh-stub-'));
  // (gh api [--paginate] PATH --jq FILTER: the fixture for PATH (labels, comments or the pull request), filtered;
  // STUB_FAIL names a PATH ending whose call fails)
  writeFileSync(join(stub, 'gh'), `#!/bin/sh
path=""; jqf="."
while [ $# -gt 0 ]; do case "$1" in api|--paginate) ;; --jq) shift; jqf="$1" ;; *) path="$1" ;; esac; shift; done
[ -n "$STUB_LOG" ] && printf '%s\n' "$path" >> "$STUB_LOG"
case "$path" in *"$STUB_FAIL") [ -n "$STUB_FAIL" ] && exit 1 ;; esac
case "$path" in */commits/*/pulls) data="$STUB_COMMIT_PULLS" ;; */labels) data="$STUB_LABELS" ;; */comments) data="$STUB_COMMENTS" ;; */pulls/*) data="$STUB_PULL" ;; */git/ref/heads/master) data="$STUB_REF" ;;
  */collaborators/*/permission) login=\${path%/permission}; login=\${login##*/}
    data=$(printf '%s' "$STUB_PERMS" | jq -c --arg l "$login" 'if has($l) then {permission: .[$l]} else error("no such user") end') || exit 1 ;;
  *) exit 1 ;; esac
printf '%s' "$data" | jq -rc "$jqf"
`, { mode: 0o755 });
  // (git merge-tree --write-tree BASE HEAD: STUB_MERGED, or fails if unset; git rev-parse SHA^{tree}: STUB_TREE)
  writeFileSync(join(stub, 'git'), `#!/bin/sh
case "$1 $2" in
  "merge-tree --write-tree") [ -n "$STUB_MERGED" ] || exit 1; echo "$STUB_MERGED" ;;
  "rev-parse "*^1) [ -n "$STUB_PARENT" ] || exit 1; echo "$STUB_PARENT" ;;
  "rev-parse "*) [ -n "$STUB_TREE" ] || exit 1; echo "$STUB_TREE" ;;
  "cat-file -e") [ -z "$STUB_NO_COMMIT" ] ;;
  "fetch -q") [ -z "$STUB_NO_FETCH" ] ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  const run = (env) => {
    const out = join(stub, 'out');
    writeFileSync(out, '');
    const r = spawnSync('bash', ['-e', '-c', step.run], { encoding: 'utf8', env: { PATH: `${stub}:${process.env.PATH}`, GITHUB_OUTPUT: out, GITHUB_REPOSITORY: 'sagemathinc/sagebrush', STUB_PERMS: PERMS, ...env } });
    return { status: r.status, out: readFileSync(out, 'utf8').trim(), stderr: r.stderr + r.stdout };
  };
  const pull = (env) => {
    const r = run(env);
    assert.equal(r.status, 0, r.stderr);
    return r.out;
  };
  const HEAD = '0123456789abcdef0123456789abcdef01234567', OLD = 'fedcba9876543210fedcba9876543210fedcba98';
  const QREF = 'refs/heads/gh-readonly-queue/master/pr-1697-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  // (the queued commit is the accepted head merged onto the entry's base: the same tree)
  const TREE = '1111111111111111111111111111111111111111';
  // (and alone in its group: its base is master's head)
  const QUEUED = { QUEUE_BASE: 'a'.repeat(40), QUEUE_TARGET: 'refs/heads/master', STUB_REF: JSON.stringify({ object: { sha: 'a'.repeat(40) } }), GITHUB_SHA: 'b'.repeat(40), STUB_MERGED: TREE, STUB_TREE: TREE };
  const label = (names) => names.map((name) => ({ name }));
  // (the commenters' repository permissions, as the API's permission field reads them: maintain reads as write; a login
  // missing here is a lookup that fails)
  const PERMS = JSON.stringify({ member: 'write', owner: 'admin', maintainer: 'write', 'collab-write': 'write', reader: 'read', triager: 'read',
    'collab-read': 'read', outsider: 'none', 'github-actions[bot]': 'write', null: 'write', '1': 'write', true: 'write' });
  const comments = (...cs) => JSON.stringify(cs.map(([body, login = 'member']) => ({ body, user: { login } })));
  // (both ways at once: a pull request's run, and the queue's run of that pull request)
  const both = (labels, cs, want, what) => {
    assert.equal(pull({ EVENT: 'pull_request', LABELS: JSON.stringify(labels, null, 2), PR_NUMBER: '1697', PR_HEAD: HEAD, STUB_COMMENTS: cs }), `pull=${want}`, `a pull request: ${what}`);
    assert.equal(pull({ EVENT: 'merge_group', QUEUE_REF: QREF, ...QUEUED, STUB_LABELS: JSON.stringify(label(labels)), STUB_PULL: JSON.stringify({ head: { sha: HEAD } }), STUB_COMMENTS: cs }), `pull=${want}`, `the queue: ${what}`);
  };
  // the track-pull label, matched element by element (a name that contains a comma, a space or a newline around it is
  // one other label: a SEC review's hold)
  for (const [labels, want] of [[['track-pull'], true], [['full-ci', 'track-pull'], true], [[], false], [['full-ci'], false], [['track-pulls'], false],
    [['x,track-pull'], false], [['track-pull,x'], false], [['x\ntrack-pull'], false], [[' track-pull'], false], [['Track-Pull'], false]])
    both(labels, '[]', want, `labelled ${JSON.stringify(labels)}`);
  // the size-accepted label alone, the stale case of #2315: enforced
  both(['size-accepted'], '[]', false, 'the size-accepted label, no comment');
  both(['size-accepted'], comments([`size-accepted ${OLD}`]), false, 'the label and an acceptance of an earlier head');
  // a comment naming this head by a user with write, maintain or admin permission: accepted (trailing whitespace
  // allowed, nothing else)
  both([], comments([`size-accepted ${HEAD}`]), true, 'a writer accepted this head');
  both([], comments(['looks fine'], [`size-accepted ${HEAD}\n`]), true, 'one of several comments, with a trailing newline');
  both([], comments([`size-accepted ${HEAD}`, 'owner']), true, 'an admin accepted this head');
  both([], comments([`size-accepted ${HEAD}`, 'maintainer']), true, 'a maintainer accepted this head');
  both([], comments([`size-accepted ${HEAD}`, 'collab-write']), true, 'an outside collaborator with write permission');
  both([], comments([`size-accepted ${HEAD}`, 'reader'], [`size-accepted ${HEAD}`, 'unknown'], [`size-accepted ${HEAD}`]), true, 'a reader, a failed lookup, then a writer');
  // and every near miss is enforced
  for (const [cs, what] of [
    [comments([`size-accepted ${HEAD}`, 'outsider']), 'no permission'], [comments([`size-accepted ${HEAD}`, 'reader']), 'read permission'],
    [comments([`size-accepted ${HEAD}`, 'triager']), 'triage permission'], [comments([`size-accepted ${HEAD}`, 'collab-read']), 'an outside collaborator who reads'],
    [comments([`size-accepted ${HEAD}`, 'unknown']), "a commenter whose permission can't be read"],
    [comments([`size-accepted ${HEAD}`, 'github-actions[bot]']), 'a bot'], [comments([`size-accepted ${HEAD}`, 'a b']), 'a malformed login'],
    [comments([`size-accepted ${HEAD}`, '-member']), 'a login with a leading hyphen'],
    [comments([`size-accepted ${OLD}`]), 'another head'], [comments([`size-accepted ${HEAD.slice(0, 12)}`]), 'a short sha'],
    [comments([`size-accepted ${HEAD.toUpperCase()}`]), 'an upper-case sha'], [comments([`size-accepted ${HEAD} please`]), 'text after it'],
    [comments([`I think size-accepted ${HEAD}`]), 'text before it'], [comments([` size-accepted ${HEAD}`]), 'a leading space'],
    [comments([`size-accepted  ${HEAD}`]), 'two spaces'], [comments([`> size-accepted ${HEAD}`]), 'a quote of it']])
    both([], cs, false, what);
  // a login that isn't one never reaches the API path (a bot's [bot], a space, a leading hyphen); nor does a comment
  // with no user, a null user or a login that isn't a string, though users named null, 1 and true could accept
  {
    const log = join(stub, 'calls');
    for (const [cs, what] of [[JSON.stringify([{ body: `size-accepted ${HEAD}`, user: null }]), 'a null user'],
      [JSON.stringify([{ body: `size-accepted ${HEAD}` }]), 'no user'], [JSON.stringify([{ body: `size-accepted ${HEAD}`, user: {} }]), 'a user with no login'],
      [JSON.stringify([{ body: `size-accepted ${HEAD}`, user: { login: null } }]), 'a null login'],
      [JSON.stringify([{ body: `size-accepted ${HEAD}`, user: { login: 1 } }]), 'a number login'],
      [JSON.stringify([{ body: `size-accepted ${HEAD}`, user: { login: true } }]), 'a boolean login']]) {
      writeFileSync(log, '');
      assert.equal(pull({ EVENT: 'pull_request', LABELS: '[]', PR_NUMBER: '1697', PR_HEAD: HEAD, STUB_LOG: log, STUB_COMMENTS: cs }), 'pull=false', what);
      assert.ok(!readFileSync(log, 'utf8').includes('/collaborators/'), `no permission lookup for ${what}`);
    }
    for (const login of ['github-actions[bot]', 'a b', '-member', 'x/../y']) {
      writeFileSync(log, '');
      assert.equal(pull({ EVENT: 'pull_request', LABELS: '[]', PR_NUMBER: '1697', PR_HEAD: HEAD, STUB_LOG: log, STUB_COMMENTS: comments([`size-accepted ${HEAD}`, login]) }), 'pull=false', `a login ${JSON.stringify(login)}`);
      assert.ok(!readFileSync(log, 'utf8').includes('/collaborators/'), `no permission lookup for ${JSON.stringify(login)}`);
    }
  }
  // a cumulative group: the entry is built on an earlier entry, not on master's head, so its acceptance would cover the
  // earlier entry's growth too: enforced (a size-accepted pull request merges alone)
  {
    const q = { EVENT: 'merge_group', QUEUE_REF: QREF, ...QUEUED, STUB_LABELS: '[]', STUB_PULL: JSON.stringify({ head: { sha: HEAD } }), STUB_COMMENTS: comments([`size-accepted ${HEAD}`]) };
    assert.equal(pull(q), 'pull=true', 'the queue: a single-entry group with a matching acceptance');
    assert.equal(pull({ ...q, STUB_REF: JSON.stringify({ object: { sha: 'c'.repeat(40) } }) }), 'pull=false', 'the queue: the second entry of a two-entry group, accepted, is enforced');
  }
  // fail closed: a comments, labels or pull call that fails, a head that isn't a sha
  for (const [env, what] of [[{ EVENT: 'pull_request', LABELS: '[]', PR_NUMBER: '1697', PR_HEAD: HEAD, STUB_FAIL: '/comments' }, 'the comments call fails'],
    [{ EVENT: 'pull_request', LABELS: '[]', PR_NUMBER: '1697', PR_HEAD: 'not-a-sha', STUB_COMMENTS: '[]' }, "the pull request's head isn't a sha"],
    [{ EVENT: 'pull_request', LABELS: '[]', PR_NUMBER: '1697', PR_HEAD: `${HEAD}\nextra`, STUB_COMMENTS: '[]' }, 'a head with a sha line and another line'],
    [{ EVENT: 'merge_group', QUEUE_REF: QREF, STUB_LABELS: '[]', STUB_PULL: '{}', STUB_COMMENTS: '[]', STUB_FAIL: '/pulls/1697' }, "the queued pull request can't be read"],
    [{ EVENT: 'merge_group', QUEUE_REF: QREF, STUB_LABELS: '[]', STUB_PULL: '{"head":{"sha":null}}', STUB_COMMENTS: '[]' }, 'the queued head is missing'],
    [{ EVENT: 'merge_group', QUEUE_REF: QREF, STUB_FAIL: '/labels' }, "the queue entry's labels can't be read"],
    // (an acceptance of the pull request's current head, which isn't the head the queued commit was built from: its
    // tree is another; or the head doesn't merge onto the base here; or no base, or no tree)
    ...[[{ STUB_TREE: '2'.repeat(40) }, 'the queued commit is another head merged'], [{ STUB_MERGED: '' }, "the head doesn't merge onto the base"],
      [{ QUEUE_BASE: '' }, 'no queue base'], [{ QUEUE_BASE: `${'a'.repeat(40)}\nx` }, 'a base with another line'], [{ STUB_TREE: '' }, "the queued commit's tree can't be read"],
      [{ STUB_NO_COMMIT: '1', STUB_NO_FETCH: '1' }, "the accepted head isn't here and can't be fetched"],
      [{ STUB_REF: '' }, "the target branch's head can't be read"], [{ STUB_FAIL: '/git/ref/heads/master' }, "the target branch's read fails"], [{ QUEUE_TARGET: 'refs/heads/x y' }, "a target that isn't a branch name"]]
      .map(([over, what]) => [{ EVENT: 'merge_group', QUEUE_REF: QREF, ...QUEUED, ...over, STUB_LABELS: '[]', STUB_PULL: JSON.stringify({ head: { sha: HEAD } }), STUB_COMMENTS: comments([`size-accepted ${HEAD}`]) }, what])])
    assert.notEqual(run(env).status, 0, `fails closed: ${what}`);
  // a push to master (the merger merges directly, no queue run): excused by the same rule, for exactly one commit that is
  // exactly one merged pull request's merge commit; every doubt is enforced (the coordinator, Dec 8 2026, #6352 at fdd9cd72)
  {
    const SHA = 'b'.repeat(40), BEFORE = 'a'.repeat(40);
    const pr = (over = {}) => ({ number: 6352, merged_at: '2026-12-08T21:16:00Z', merge_commit_sha: SHA, head: { sha: HEAD }, labels: [], ...over });
    const PUSH = (prs, over = {}) => ({ EVENT: 'push', LABELS: 'null', PUSH_REF: 'refs/heads/master', GITHUB_SHA: SHA, PUSH_BEFORE: BEFORE, STUB_PARENT: BEFORE,
      STUB_COMMIT_PULLS: JSON.stringify(prs), STUB_MERGED: TREE, STUB_TREE: TREE, STUB_COMMENTS: '[]', ...over });
    const label1 = [pr({ labels: [{ name: 'full-ci' }, { name: 'track-pull' }] })];
    assert.equal(pull(PUSH(label1)), 'pull=true', 'a push: the merge of a track pull');
    assert.equal(pull(PUSH([pr()], { STUB_COMMENTS: comments([`size-accepted ${HEAD}`]) })), 'pull=true', "a push: the merge of a pull request a member accepted at its head");
    for (const [env, what] of [
      [PUSH([pr()]), 'a merge with no label and no acceptance'],
      [PUSH([pr()], { STUB_FAIL: '/comments' }), "the comments can't be read (enforced and measured, never stopped: Codex #6527 r1)"],
      [PUSH([pr()], { STUB_COMMENTS: comments([`size-accepted ${HEAD}`, 'unknown']) }), "the acceptor's permission can't be read"],
      [PUSH([pr()], { STUB_COMMENTS: comments([`size-accepted ${OLD}`]) }), 'an acceptance of another head'],
      [PUSH([pr()], { STUB_COMMENTS: comments([`size-accepted ${HEAD}`]), STUB_TREE: '2'.repeat(40) }), "the pushed tree isn't the accepted head merged onto the parent"],
      [PUSH([pr()], { STUB_COMMENTS: comments([`size-accepted ${HEAD}`]), STUB_MERGED: '' }), "the accepted head doesn't merge onto the parent"],
      [PUSH([pr()], { STUB_COMMENTS: comments([`size-accepted ${HEAD}`]), STUB_NO_COMMIT: '1', STUB_NO_FETCH: '1' }), "the accepted head can't be fetched"],
      [PUSH([]), 'no merged pull request has it'],
      [PUSH([...label1, pr({ number: 6353, labels: [{ name: 'track-pull' }] })]), 'two merged pull requests have it'],
      [PUSH([pr({ merged_at: null, labels: [{ name: 'track-pull' }] })]), 'its pull request was never merged'],
      [PUSH([pr({ merge_commit_sha: 'c'.repeat(40), labels: [{ name: 'track-pull' }] })]), "a pull request whose merge commit is another (a commit it only contains)"],
      [PUSH(label1, { STUB_FAIL: `/commits/${SHA}/pulls` }), "the lookup fails"],
      [PUSH(label1, { STUB_PARENT: 'c'.repeat(40) }), 'more than one commit pushed'],
      [PUSH(label1, { STUB_PARENT: '' }), "the commit's parent can't be read"],
      [PUSH(label1, { PUSH_BEFORE: '0'.repeat(39) }), "a before that isn't a sha"],
      [PUSH(label1, { PUSH_REF: 'refs/heads/track/r' }), 'a push to another branch'],
      [PUSH([pr({ number: 'x', labels: [{ name: 'track-pull' }] })]), "a number that isn't one"],
      [PUSH([pr({ head: { sha: null } })], { STUB_COMMENTS: comments([`size-accepted ${HEAD}`]) }), 'no head'],
      [PUSH([pr({ labels: [{ name: 'x,track-pull' }] })]), 'a label that only contains track-pull']])
      assert.equal(pull(env), 'pull=false', `a push, enforced: ${what}`);
  }
  // (a push without its ref and sha, or a queue ref that names no pull request, is never excused)
  assert.equal(pull({ EVENT: 'push', LABELS: 'null' }), 'pull=false');
  assert.equal(pull({ EVENT: 'merge_group', QUEUE_REF: 'refs/heads/other', STUB_LABELS: '["track-pull"]' }), 'pull=false');
  rmSync(stub, { recursive: true, force: true });
  console.log('PASS: the size gate excuses growth only for the track-pull label, or a member\'s acceptance of this exact head (pull request, queue, and a master push of exactly one merge)');
}

// Queue runs never write a cache: a queue ref is unique, so a cache saved there is never read again and only evicts
// master's.  Every cache-capable step of a workflow that runs on merge_group, and of every local action, is guarded;
// a cache action this test doesn't know fails it, so a new writer can't slip through.
{
  const NO_QUEUE = "github.event_name != 'merge_group'";
  const parse = path => JSON.parse(execFileSync('bun', ['-e',
    'console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))', path], { encoding: 'utf8' }));
  const files = [];
  const wfDir = join(root, '.github/workflows'), acDir = join(root, '.github/actions');
  for (const f of readdirSync(wfDir).filter(f => /\.ya?ml$/.test(f))) {
    const wf = parse(join(wfDir, f));
    if (wf.on && typeof wf.on === 'object' && 'merge_group' in wf.on)
      files.push([f, Object.values(wf.jobs).flatMap(j => j.steps ?? [])]);
  }
  for (const d of existsSync(acDir) ? readdirSync(acDir) : []) {
    for (const n of ['action.yml', 'action.yaml']) {
      const f = join(acDir, d, n);
      if (existsSync(f)) files.push([`actions/${d}/${n}`, parse(f).runs?.steps ?? []]);
    }
  }
  assert.ok(files.some(([f]) => f === 'ci.yml') && files.some(([f]) => f === 'app.yml'), 'ci.yml and app.yml run on merge_group');
  let writers = 0;
  for (const [file, steps] of files) for (const step of steps) {
    const uses = String(step.uses ?? ''), action = uses.split('@')[0], w = step.with ?? {};
    const where = `${file}: ${step.name ?? uses}`;
    if (/^actions\/setup-(node|python)$/.test(action)) {
      if ('cache' in w) { writers++; assert.ok(String(w.cache).includes(NO_QUEUE), `${where}: its cache input is set on merge_group`); }
    } else if (action === 'Swatinem/rust-cache') {
      writers++; assert.ok(String(w['save-if'] ?? '').includes(NO_QUEUE), `${where}: rust-cache saves on merge_group`);
    } else if (action === 'actions/cache/restore') {
      // restoring is fine
    } else if (action === 'actions/cache/save' || action === 'actions/cache') {
      writers++; assert.ok(String(step.if ?? '').includes(NO_QUEUE), `${where}: a cache save runs on merge_group`);
    } else {
      assert.ok(!/cache/i.test(action), `${where}: an unknown cache action; guard it here`);
      assert.ok(!('cache' in w), `${where}: an unknown action with a cache input; guard it here`);
    }
  }
  assert.ok(writers >= 40, `every cache writer is checked (${writers})`);
  console.log(`PASS: no cache writer runs on merge_group (${writers} guarded steps)`);
}
try {
  git('init', '-q', '-b', 'master');
  git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  const base = commit('README.md', 'base');
  const first = commit('README.md', 'first queue entry');
  assert.deepEqual(resolve(event(base, first)), { mode: 'transition', merge: first, base, head: first });
  const unlabeled = full(event(base, first));
  assert.equal(unlabeled.files, '1');
  assert.deepEqual(full(event(base, first), 'full-ci'), unlabeled, 'a full-ci label cannot select more than a queue run');
  const second = commit('new-input.txt', 'second queue entry');
  assert.deepEqual(resolve(event(base, second)), { mode: 'transition', merge: second, base, head: second });
  assert.equal(full(event(base, second)).files, '2', 'classify every entry, not just the last commit');
  assert.equal(resolve(event(first, second)).mode, 'transition', 'a base from a prior queue group is valid');
  for (const bad of [event(base, first), event(base, undefined), event(undefined, second), event(second, second)]) {
    assert.throws(() => resolve(bad), /merge_group/);
  }
  assert.notEqual(classify(event(base, first)).status, 0, 'a stale queue payload fails classification');
  git('checkout', '-q', '--orphan', 'unrelated'); git('rm', '-qrf', '.');
  const unrelated = commit('other.txt', 'unrelated');
  git('checkout', '-q', '--detach', second);
  assert.throws(() => resolve(event(unrelated, second)), /ancestor/);
  assert.notEqual(classify(event(unrelated, second)).status, 0, 'a non-ancestor base fails classification');
  console.log('PASS: single and cumulative merge groups, full tier without labels, and invalid payload refusal');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
