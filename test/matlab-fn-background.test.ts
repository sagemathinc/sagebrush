import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// lib/_matlab_fn/system_background.py: backgroundPool, parfeval, futures and data queues. The expected values follow
// from the functions' public pages, or are simple arithmetic; what the pages leave open is in the catalog entries' differs.
const CLI = __dirname + "/../src/cli.js";
const ROOT = join(__dirname, "..", "..");
const run = (code: string) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code + "\n", encoding: "utf8", timeout: 120000 });
  return { out: r.stdout, err: r.stderr, status: r.status };
};
const shows = (code: string, want: string) => {
  const r = run(code);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.out, want);
};
const T = "\nfunction t(f)\ntry, f(); disp('no error'), catch e, disp(e.message), end\nend";

test("background: the catalog's examples", () => {
  const entries = JSON.parse(readFileSync(join(ROOT, "catalog/matlab/background.json"), "utf8"));
  const list = entries.flatMap((e: any) => e.examples.map((x: any) => [e.name, x.code, x.expected]));
  const r = spawnSync(process.execPath, [CLI, "-c", `import json, sys, _matlab_examples as m\nfor n, c, w in json.loads(sys.stdin.read()):\n    g = m.run(c)\n    if g != w: print(n, repr(c), repr(g), repr(w))`],
    { input: JSON.stringify(list), encoding: "utf8", timeout: 120000 });
  assert.equal(r.stdout + r.stderr, "");
});

test("background: outputs, arrays of futures, states", () => {
  shows("f = parfeval(backgroundPool, @max, 2, [4 9 2]); [a, b] = fetchOutputs(f); disp([a b]); disp(f.Read); disp(f.NumOutputArguments); disp(f.InputArguments{1})",
    "     9     2\n   1\n     2\n     4     9     2\n");
  shows("for k = 1:3, F(k) = parfeval(backgroundPool, @(x) [x -x], 1, k); end\ndisp(fetchOutputs(F)); c = fetchOutputs(F, UniformOutput=false); disp(numel(c)); disp(c{2}); disp(class(F)); disp(size([F; F])); F(2) = []; disp(size(F)); disp(F(2) == F); disp(isequal(F, F)); disp(isempty(F(1).Error))",
    "     1    -1\n     2    -2\n     3    -3\n     3\n     2    -2\nparallel.FevalFuture\n     2     3\n     1     2\n   0   1\n   1\n   1\n");
  shows("f = parfeval(backgroundPool, @pause, 0, Inf); g = parfeval(backgroundPool, @pause, 0, 30); s = {f.State, g.State}; disp(s); p = backgroundPool; disp(size(p.FevalQueue.QueuedFutures)); disp(numel(p.FevalQueue.RunningFutures)); G = [f g]; cancel(f); disp({G.State}); disp(p.Busy); wait(g); disp({G.State}); disp(p.Busy); disp(isempty(f.Error)); disp(isempty(g.Error)); disp(size(f.OutputArguments))",
    "    {'running'}    {'queued'}\n     1     1\n     1\n    {'finished'}    {'running'}\n   1\n    {'finished'}    {'finished'}\n   0\n   0\n   1\n     0     0\n");
  shows("f = parfeval(@() deal(int8(5), 'ab'), 2); disp(f.State); [a, b] = fetchOutputs(f); disp(class(a)); disp(b); F(2, 2) = parallel.Future; disp(size(F)); disp(F(1).State); f = parfeval(backgroundPool, @disp, 0, 3); wait(f); disp(strtrim(f.Diary)); disp(class(f.RunningDuration)); disp(class(f.CreateDateTime))",
    "finished\nint8\nab\n     2     2\nunavailable\n3\nduration\ndatetime\n");
});

test("background: empty, NaN, Inf, complex, integer and large values come back as they are", () => {
  shows("v = {[], zeros(0, 3), [NaN Inf -Inf], 1+2i, uint8([1; 2]), single(0.5), 'text', \"s\", {1, 'a'}, struct('x', 1), true};\nok = true(size(v)); for k = 1:numel(v), r = fetchOutputs(parfeval(backgroundPool, @(x) x, 1, v{k})); ok(k) = isequaln(r, v{k}) && strcmp(class(r), class(v{k})); end, disp(all(ok))\nr = fetchOutputs(parfeval(backgroundPool, @(n) 1:n, 1, 200000)); disp(sum(r) == 200000*200001/2)",
    "   1\n   1\n");
});

test("background: errors", () => {
  shows("f = parfeval(backgroundPool, @() error('a:b', 'no %d', 7), 0); wait(f); disp(f.State); disp(f.Error.identifier); disp(f.Error.message); try, fetchOutputs(f), catch e, disp(e.identifier), disp(e.cause{1}.message), end, disp(f.Read); try, fetchNext(f), catch e, disp(class(e)), end\ng = parfeval(backgroundPool, @() error('a:b', 'no %d', 8), 0); try, fetchNext(g), catch e, disp(e.identifier), end, disp(g.Read)",
    "finished\na:b\nno 7\nMATLAB:parallel:future:ExecutionErrors\nno 7\n   1\nMException\na:b\n   1\n");
  const r = run("t(@() parfeval('sin', 1, 2)); t(@() parfeval(@sin)); t(@() parfeval(@sin, -1, 2)); t(@() parfeval(@sin, NaN, 2)); t(@() parfeval(@sin, [1 1], 2)); t(@() fetchOutputs(5)); t(@() fetchOutputs(parallel.Future)); t(@() parfeval(backgroundPool, @numel, 1, containers.Map)); t(@() poll(parallel.pool.DataQueue)); t(@() wait(parfeval(@sin, 1, 2), 'done')); t(@() wait(parfeval(@sin, 1, 2), 'finished', -1)); t(@() parfeval(backgroundPool, @figure, 0)); t(@() wait(parfeval(backgroundPool, @pause, 0, Inf)))" + T);
  assert.equal(r.status, 0, r.err);
  assert.doesNotMatch(r.out, /no error/);
  assert.equal(r.out.trim().split("\n").length, 13);
  shows("f = parfeval(backgroundPool, @sin, 2, 1); wait(f); disp(isempty(f.Error)); g = parfeval(@sin, 1, 1); t(@() two(g))\nfunction two(g)\n[a, b] = fetchOutputs(g);\nend" + T,
    "   0\nfetchOutputs: 2 outputs asked for, but a future has 1 (NumOutputArguments).\n");
});

test("background: fetchNext gives each once, in the order they finish; time limits", () => {
  shows("for k = 1:4, F(k) = parfeval(backgroundPool, @(x) 10*x, 1, k); end\nv = []; for k = 1:4, [i, y] = fetchNext(F); v = [v; i y]; end, disp(v)\nf = parfeval(backgroundPool, @pause, 0, 500); disp(size(fetchNext(f, 20))); disp(wait(f, 'finished', 20)); disp(wait(f, 'running', 0)); disp(wait(f, 'finished', 1000)); disp(fetchNext(f))",
    "     1    10\n     2    20\n     3    30\n     4    40\n     0     0\n   0\n   1\n   1\n     1\n");
});

test("background: data queues", () => {
  // (the callbacks run while the program waits, not before; a cancelled function sends nothing more)
  shows("q = parallel.pool.DataQueue; afterEach(q, @(x) fprintf('got %d\\n', x)); f = parfeval(backgroundPool, @count, 1, q, 3); disp('begun'); disp(fetchOutputs(f)); g = parfeval(backgroundPool, @count, 1, q, 9); pause(150); cancel(g); pause(2000); disp('end'); parfeval(backgroundPool, @count, 1, q, 1); disp('last')\nfunction n = count(q, n)\nfor k = 1:n, send(q, k); pause(100); end\nend",
    "begun\ngot 1\ngot 2\ngot 3\n     3\ngot 1\ngot 2\nend\nlast\ngot 1\n");
  shows("q = parallel.pool.DataQueue; send(q, 4); send(q, 5); disp(q.QueueLength); L = afterEach(q, @(x) disp(-x)); disp(q.QueueLength); M = afterEach(q, @disp); send(q, 6); delete(L); send(q, 7); disp(isvalid(L)); disp(isvalid(M)); delete(M); send(q, 8); disp(q.QueueLength)",
    "     2\n    -4\n    -5\n     0\n    -6\n     6\n     7\n   0\n   1\n     1\n");
  shows("q = parallel.pool.PollableDataQueue; [d, ok] = poll(q); disp(size(d)); disp(ok); f = parfeval(backgroundPool, @make, 0, q); v = []; while true, [d, ok] = poll(q, Inf); if ~ok, break, end, v(end+1) = d; end, disp(v); disp(q.IsClosed); t(@() send(q, 1))\nfunction make(q)\nfor k = [3 1 2], send(q, k); pause(1); end, close(q)\nend" + T,
    "     0     0\n   0\n     3     1     2\n   1\nFailed to send data because the DataQueue has been closed.\n");
  shows("q = parallel.pool.PollableDataQueue(Destination=\"any\"); send(q, 21); disp(fetchOutputs(parfeval(backgroundPool, @(q) 2*poll(q), 1, q))); p = parallel.pool.PollableDataQueue; send(p, 1); f = parfeval(backgroundPool, @poll, 1, p); wait(f); disp(isempty(f.Error)); f = parfeval(backgroundPool, @(p) p.QueueLength, 1, p); disp(fetchOutputs(f)); disp(p.QueueLength)",
    "    42\n   0\n     0\n     1\n");
  const r = run("q = parallel.pool.PollableDataQueue(Destination=\"any\"); f = parfeval(backgroundPool, @wrap, 1, q);\nfunction d = wrap(q)\nd = [];\nwhile isempty(d), try, d = poll(q); catch, end, end\nend");
  assert.equal(r.status, 1);
  assert.match(r.err, /one thing at a time/);
});

test("background: afterEach and afterAll of futures", () => {
  shows("for k = 1:3, F(k) = parfeval(backgroundPool, @(x) x, 1, k); end\nA = afterEach(F, @(x) disp(x), 0); B = afterAll(F, @(v) sum(v), 1); C = afterAll(B, @(s) s + 1, 1); disp(fetchOutputs(C)); disp(A.State); D = afterEach(F(2), @(x) x + 5, 1); disp(fetchOutputs(D)); disp(class(D)); disp(class(B))",
    "     1\n     2\n     3\n     7\nfinished\n     7\nparallel.AfterEachFuture\nparallel.AfterAllFuture\n");
  shows("F = [parfeval(backgroundPool, @() 5, 1), parfeval(backgroundPool, @() error('x:y', 'bad'), 1)];\nA = afterEach(F, @(x) disp(x), 0); wait(A); B = afterAll(F, @(v) disp('never'), 0); wait(B); disp(B.Error.identifier); disp(strcmp(B.Error.message, sprintf('The preceding futures with IDs: %d resulted in an error.', F(2).ID))); disp(B.Error.cause{1}.identifier)\nP = afterEach(F, @(f) disp(isempty(f.Error)), 0, PassFuture=true); wait(P); disp(size(P.Error)); Q = afterAll(F, @(f) numel(f), 1, PassFuture=true); disp(fetchOutputs(Q)); disp(isempty(Q.Error)); E = afterEach(F(2), @disp, 0); wait(E); disp(E.Error{1}.identifier)",
    "     5\nMATLAB:parallel:future:PrecedingExecutionErrors\n   1\nx:y\n   1\n   0\n     0     0\n     2\n   1\nx:y\n");
});

test("background: the worker has its own globals, persistent variables and random numbers", () => {
  shows("global G; G = 5; rng(3); a = rand(1, 2); rng(3); b = rand;\nfor k = 1:2, f = parfeval(backgroundPool, @own, 2); [g, n] = fetchOutputs(f); disp(isempty(g)); disp(n); end\ndisp(G); disp(isequal([b rand], a)); [g, n] = own(); disp([g n])\nfunction [g, n] = own()\npersistent k\nglobal G\ng = G; G = 1; rand;\nif isempty(k), k = 0; end\nk = k + 1; n = k;\nend",
    "   1\n     1\n   0\n     2\n     5\n   1\n     5     1\n");
});

test("background: a nested function that would change its caller's variables is refused", () => {
  shows("outer(true); outer(false); f = parfeval(backgroundPool, @outer, 0, 2); wait(f); disp(isempty(f.Error))\nfunction outer(how)\nz = 1;\ntry\nif isequal(how, true), parfeval(backgroundPool, @add, 0); elseif isequal(how, false), parfeval(backgroundPool, @() add(), 0); else, add(); end\ncatch e, disp(contains(e.message, 'nested function')), end\nif islogical(how), disp(z), end\nfunction add()\nz = z + 1;\nend\nend",
    "   1\n     1\n   1\n     1\n   1\n");
});

test("background: displays, and the queue's as its page has it", () => {
  shows("p = backgroundPool; f = parfeval(p, @pause, 0, Inf); g = parfeval(p, @pause, 0, 1); q = p.FevalQueue\ncancelAll(q); q",
    "\nq = \n\n  FevalQueue with properties:\n\n     QueuedFutures: [1x1 parallel.FevalFuture]\n    RunningFutures: [1x1 parallel.FevalFuture]\n\n\nq = \n\n  FevalQueue with properties:\n\n     QueuedFutures: [0x0 parallel.Future]\n    RunningFutures: [0x0 parallel.Future]\n\n");
  shows("disp(canUseParallelPool); disp(class(canUseParallelPool)); disp(exist('parfeval'))", "   0\nlogical\n     5\n");
});

test("background: a queued function has done nothing yet, and one that is cancelled then never does", () => {
  const q = "q = parallel.pool.PollableDataQueue(Destination=\"any\"); send(q, 42); ";
  shows(q + "f = parfeval(backgroundPool, @pause, 0, Inf); g = parfeval(backgroundPool, @poll, 1, q); cancel(g); cancel(f); [d, ok] = poll(q); disp([d ok])", "    42     1\n");
  shows(q + "f = parfeval(backgroundPool, @pause, 0, Inf); g = parfeval(backgroundPool, @poll, 1, q); cancel([f g]); disp(q.QueueLength); f = parfeval(backgroundPool, @pause, 0, Inf); g = parfeval(backgroundPool, @poll, 1, q); cancelAll(backgroundPool().FevalQueue); disp(poll(q))",
    "     1\n    42\n");
  // (read by the program before the function's turn; the function gets what is there then)
  shows(q + "f = parfeval(backgroundPool, @pause, 0, 30); g = parfeval(backgroundPool, @poll, 1, q); disp(g.State); disp(q.QueueLength); disp(poll(q)); send(q, 43); disp(fetchOutputs(g)); disp(q.QueueLength)",
    "queued\n     1\n    42\n    43\n     0\n");
  // (a folder made by a function in the queue)
  shows("d = tempname; f = parfeval(backgroundPool, @pause, 0, 30); g = parfeval(backgroundPool, @mkdir, 1, d); h = parfeval(backgroundPool, @() 7, 1); disp(isfolder(d)); cancel(g); disp(fetchOutputs(h)); disp(isfolder(d)); disp({f.State g.State h.State})\nf = parfeval(backgroundPool, @pause, 0, 30); g = parfeval(backgroundPool, @mkdir, 1, d); wait(g); disp(isfolder(d)); rmdir(d)",
    "   0\n     7\n   0\n    {'finished'}    {'finished'}    {'finished'}\n   1\n");
  shows("parfeval(backgroundPool, @pause, 0, 20); q = parallel.pool.DataQueue; afterEach(q, @(x) disp(x)); f = parfeval(backgroundPool, @send, 0, q, 'at the end'); disp(f.State)", "queued\nat the end\n");
});

test("background: what a running function takes from a queue later is there until then, and stays if it is cancelled", () => {
  const start = "q = parallel.pool.PollableDataQueue(Destination=\"any\"); send(q, 1); send(q, 2); f = parfeval(backgroundPool, @later, 1, q); ";
  const later = "\nfunction v = later(q)\npause(10); v = poll(q); pause(10);\nend";
  shows(start + "pause(5); disp(q.QueueLength); cancel(f); disp([poll(q) poll(q) q.QueueLength])" + later, "     2\n     1     2     0\n");
  shows(start + "pause(11); disp(q.QueueLength); cancel(f); disp([poll(q) q.QueueLength])" + later, "     1\n     2     0\n");
  shows(start + "try, poll(q), catch e, disp(contains(e.message, 'at a later time')), end, try, poll(q, 3), catch e, disp(contains(e.message, 'at a later time')), end, disp(fetchOutputs(f)); disp(poll(q))" + later,
    "   1\n   1\n     1\n     2\n");
});

test("background: a function refused when its turn comes: the program is told, and its future has the error", () => {
  shows("f = parfeval(backgroundPool, @pause, 0, 10); g = parfeval(backgroundPool, @figure, 0); disp(g.State); t(@() wait(g)); disp(g.State); disp(contains(g.Error.message, 'graphics')); p = backgroundPool; disp(p.Busy); f = parfeval(backgroundPool, @pause, 0, Inf); g = parfeval(backgroundPool, @pause, 0, 1); t(@() wait(g)); t(@() wait(g, 'running')); disp(wait(g, 'running', 5))" + T,
    "queued\nparfeval: graphics in a background function are not supported.\nfinished\n   1\n   0\nwait would wait forever: what it waits for never ends, or never comes.\nwait would wait forever: what it waits for never ends, or never comes.\n   0\n");
});

test("background: a pause that is switched off lets no time pass", () => {
  shows("f = parfeval(backgroundPool, @pause, 0, 90); pause('off'); pause(100); pause; disp(f.State); pause('on'); pause(100); disp(f.State)", "running\nfinished\n");
  // (the function's own setting is its own; the program's is not known to hold for it)
  shows("parfeval(backgroundPool, @() pause('off'), 0); disp(pause('query')); f = parfeval(backgroundPool, @pause, 0, 5); wait(f); disp(seconds(f.RunningDuration) < 4); pause('off'); g = parfeval(backgroundPool, @own, 0); wait(g); disp(seconds(g.RunningDuration) > 4); disp(pause('query'))\nfunction own()\npause('on'); pause(5);\nend",
    "on\n   1\n   1\noff\n");
  shows("pause('off'); t(@() parfeval(backgroundPool, @pause, 0, 5))" + T,
    "parfeval: whether pause('off') in the program holds for a background function's pause too is not documented: call pause('on') or pause('off') in the function itself.\n");
});

test("background: a loop that asks for the time, or for a queued function's file, gives the function its turn", () => {
  // (the loops ask nothing else: without the turn they never end. copyfile fails without the file)
  const start = "d = tempname; mkdir(d); f = fullfile(d, 'a.txt'); parfeval(backgroundPool, @pause, 0, 0.05); parfeval(backgroundPool, @put, 0, f); ";
  const put = "rmdir(d, 's');\nfunction put(f)\nk = fopen(f, 'w'); fprintf(k, '7'); fclose(k);\nend";
  shows(start + "while ~isfile(f), end, disp(fileread(f)); " + put, "7\n");
  shows(start + "while exist(f, 'file') ~= 2, end, disp(fileread(f)); " + put, "7\n");
  shows(start + "while isempty(dir(f)), end, disp(fileread(f)); " + put, "7\n");
  shows(start + "while true, k = fopen(f); if k > 0, break, end, end, disp(fscanf(k, '%d')); fclose(k); " + put, "     7\n");
  shows(start + "while true, try, x = load(f); break, catch, end, end, disp(x); " + put, "     7\n");
  shows("d = tempname; parfeval(backgroundPool, @pause, 0, 0.05); parfeval(backgroundPool, @mkdir, 0, d); while ~isfolder(d), end, rmdir(d); disp('made')", "made\n");
  for (const [a, b] of [["s = tic;", "toc(s) < 0.3"], ["s = now;", "now - s < 0.3/86400"], ["s = datetime('now');", "datetime('now') - s < seconds(0.3)"], ["s = clock;", "etime(clock, s) < 0.3"]])
    shows(start + `${a} while ${b}, end, copyfile(f, [f 'b']); disp('there'); ` + put, "there\n");
});
