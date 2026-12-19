// ci: web-runner order=50 test chrome
// Deferred runtime checks: run on an authorized VM/CI, not the shared project.
import test from 'node:test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript-api';
import worker, { route, ghPolicy, MIME, DEFAULT_CACHE_CONTROL as WORKER_DEFAULT } from './worker.mjs';
import * as deployEntry from './entry.mjs';
import { mockEnabled } from './mock.js';
import { checkNoticeBrowser } from './browser-notice.mjs';
import { prepare, matchesRule, MAX_OBJECTS, MAX_BYTES, MAX_FILE_BYTES, MAX_HTML_BYTES, DEFAULT_CACHE_CONTROL, NO_STORE } from '../../scripts/preview/prepare.mjs';
import { R2, MAX_PREVIOUS_OBJECTS, MAX_PREVIOUS_RELEASES, ATTEMPTS } from '../../scripts/preview/r2.mjs';
import { upload, UPLOAD_CONCURRENCY, RELEASE_TARBALL } from '../../scripts/preview/upload.mjs';
import { readReleases, agentsReleases, RETIRED_RELEASES } from '../../scripts/preview/releases.mjs';
import { readCredentials, parseCredentials, SECRET_PATH } from '../../scripts/preview/credentials.mjs';
import { chmodSync } from 'node:fs';

// The R2 binding -> bucket pairs, sorted, of wrangler.jsonc (parsed as JSONC), of cloudflare.config.ts (parsed by
// TypeScript: what the config evaluates to, whatever its comments, quotes or line breaks; a bindings.r2 call it can't
// read, or that isn't in defineConfig's worker.env, is listed as such, so it fails the comparison) and of the deploy
// guide's binding summary (its `A` -> `B` code-span pairs).
function wranglerBuckets(text) {
  const { config, error } = ts.parseConfigFileTextToJson('wrangler.jsonc', text);
  assert.equal(error, undefined, 'wrangler.jsonc parses');
  return (config.r2_buckets ?? []).map(b => `${b.binding} -> ${b.bucket_name}`).sort();
}
function configBuckets(text) {
  const found = [];
  const literal = n => n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isIdentifier(n)) ? n.text : null;
  // (the object literal o is the value of `key:` in an object literal, returned; else null)
  const valueOf = (o, key) => ts.isObjectLiteralExpression(o) && ts.isPropertyAssignment(o.parent) && o.parent.initializer === o && literal(o.parent.name) === key ? o.parent.parent : null;
  // (only defineConfig({ worker: { env: { ... } } }) is deployed: a binding anywhere else, or spread into env, isn't wired)
  const isEnv = o => { const w = valueOf(o, 'env') && valueOf(valueOf(o, 'env'), 'worker'); return !!w && ts.isCallExpression(w.parent) && w.parent.expression.getText() === 'defineConfig' && w.parent.arguments[0] === w; };
  const visit = n => {
    if (ts.isSpreadAssignment(n) && isEnv(n.parent)) found.push(`unreadable: ${n.getText()}`);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.expression.getText() === 'bindings' && n.expression.name.text === 'r2') {
      const [arg, ...rest] = n.arguments;
      const props = arg && ts.isObjectLiteralExpression(arg) ? arg.properties : [];
      const name = props.length === 1 && ts.isPropertyAssignment(props[0]) && literal(props[0].name) === 'name' && !ts.isIdentifier(props[0].initializer) ? literal(props[0].initializer) : null;
      const binding = ts.isPropertyAssignment(n.parent) && n.parent.initializer === n && isEnv(n.parent.parent) ? literal(n.parent.name) : null;
      found.push(binding && name && !rest.length ? `${binding} -> ${name}` : `unreadable: ${n.parent.getText()}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile('cloudflare.config.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
  return found.sort();
}
function guideBuckets(text) {
  const summary = /two native bucket bindings[\s\S]*?It has no secret bindings/.exec(text);
  assert.ok(summary, "the guide's binding summary");
  // (two code spans joined by any arrow-like connector are a pair; one not written `A` -> `B` is listed as is, so it fails)
  return [...summary[0].matchAll(/`([^`]+)`(\s*[^\w\s`,.;:()]+\s*)`([^`]+)`/g)].map(m => m[2] === ' -> ' ? `${m[1]} -> ${m[3]}` : m[0]).sort();
}
function bucket(entries) {
  const calls = [];
  return { calls, async get(key) {
    calls.push(key);
    const value = entries[key];
    if (value === undefined) return null;
    const bytes = Buffer.from(typeof value === 'string' ? value : JSON.stringify(value));
    return { body: new Response(bytes).body, size: bytes.length, httpEtag: '"fixture"', json: async () => JSON.parse(bytes) };
  } };
}
test("the agents host serves a release tarball from sagebrush-releases first, the preview copy only if it isn't there", async () => {
  const { readFileSync } = await import('node:fs');
  const tgz = 'sagebrush-agent-0.8.18.tgz';
  const releases = bucket({ [`agent/${tgz}`]: 'durable bytes' });
  const previews = bucket({ [`agents/agents/${tgz}`]: 'preview bytes', 'agents/agents/sagebrush-agent-0.8.17.tgz': 'preview 0.8.17', 'latex/agents/sagebrush-agent-0.8.18.tgz': 'latex copy', 'agents/agents/index.html': 'page' });
  const get = (url, env) => worker.fetch(new Request(url), env);
  {
    const r = await get(`https://agents.sagebrush.cloud/agents/${tgz}`, { PREVIEWS: previews, RELEASES: releases });
    assert.equal(r.status, 200); assert.equal(await r.text(), 'durable bytes');
    assert.equal(r.headers.get('Content-Type'), 'application/octet-stream');
    assert.deepEqual(releases.calls, [`agent/${tgz}`]); assert.ok(!previews.calls.includes(`agents/agents/${tgz}`), 'the preview copy is not read');
  }
  // (not in sagebrush-releases: the preview copy)
  releases.calls.length = 0; previews.calls.length = 0;
  {
    const r = await get('https://agents.sagebrush.cloud/agents/sagebrush-agent-0.8.17.tgz', { PREVIEWS: previews, RELEASES: releases });
    assert.equal(await r.text(), 'preview 0.8.17'); assert.deepEqual(releases.calls, ['agent/sagebrush-agent-0.8.17.tgz']);
  }
  // (another host, another path, a look-alike name, or no RELEASES binding: sagebrush-releases is never read)
  releases.calls.length = 0;
  for (const [url, env] of [
    [`https://latex.sagebrush.cloud/agents/${tgz}`, { PREVIEWS: previews, RELEASES: releases }],
    ['https://agents.sagebrush.cloud/agents/index.html', { PREVIEWS: previews, RELEASES: releases }],
    [`https://agents.sagebrush.cloud/${tgz}`, { PREVIEWS: previews, RELEASES: releases }],
    ['https://agents.sagebrush.cloud/agents/sagebrush-agent-0.8.tgz', { PREVIEWS: previews, RELEASES: releases }],
    ['https://agents.sagebrush.cloud/agents/x/sagebrush-agent-0.8.18.tgz', { PREVIEWS: previews, RELEASES: releases }],
    [`https://agents.sagebrush.cloud/x/agents/${tgz}`, { PREVIEWS: previews, RELEASES: releases }],
    [`https://agents.sagebrush.cloud/agents/${tgz}.bak`, { PREVIEWS: previews, RELEASES: releases }],
    [`https://agents.sagebrush.cloud/agents/${tgz}`, { PREVIEWS: previews }],
  ]) await get(url, env);
  assert.deepEqual(releases.calls, [], 'only the agents host, only agents/sagebrush-agent-X.Y.Z.tgz');
  assert.equal((await get(`https://agents.sagebrush.cloud/agents/${tgz}.bak`, { PREVIEWS: previews, RELEASES: releases })).status, 404, 'a name past the release (.tgz.bak) is not the release');
  // (the deploy guide and the config name both bindings, for the security review that gates the deploy)
  // (every binding -> bucket pair of both deploy configs, and only those, in the guide's binding summary)
  const deployed = wranglerBuckets(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(deployed, ['PREVIEWS -> sagebrush-preview', 'RELEASES -> sagebrush-releases']);
  assert.deepEqual(configBuckets(readFileSync(new URL('./cloudflare.config.ts', import.meta.url), 'utf8')), deployed, 'cloudflare.config.ts binds what wrangler.jsonc binds');
  assert.deepEqual(guideBuckets(readFileSync(new URL('./README.md', import.meta.url), 'utf8')), deployed, "the guide's binding summary names each deployed binding and its bucket");
  assert.equal(await (await get(`https://latex.sagebrush.cloud/agents/${tgz}`, { PREVIEWS: previews, RELEASES: releases })).text(), 'latex copy');
  assert.equal(await (await get(`https://agents.sagebrush.cloud/agents/${tgz}`, { PREVIEWS: previews })).text(), 'preview bytes');
});

test('host and path validation cannot cross preview prefixes', () => {
  for (const host of ['sagebrush.cloud', 'a.b.sagebrush.cloud', '-a.sagebrush.cloud', 'a_b.sagebrush.cloud', 'a.sagebrush.cloud.evil.test']) {
    assert.equal(route(`https://${host}/`), null);
  }
  for (const path of ['/a%2fb', '/a%5cb', '/a%00b', '/%252e%252e/secret', '/.preview/headers/index.html.json', '/_headers', '/%ff', '//bad']) {
    assert.equal(route(`https://latex.sagebrush.cloud${path}`), null);
  }
  assert.deepEqual(route('https://latex.sagebrush.cloud/?tex=id'), { name: 'latex', path: 'index.html' });
  assert.deepEqual(route('https://latex.sagebrush.cloud/runner/'), { name: 'latex', path: 'runner/index.html' });
  // (a GitHub notebook or folder: always the shared-collection page, whatever its path holds, never a key from it)
  for (const gh of ['/gh/o/r/blob/main/a%20b.ipynb', '/gh/o/r/tree/main/', '/gh/https://github.com/o/r/blob/main/x.ipynb', '/gh/o/r/blob/main/a%2fb%00'])
    assert.deepEqual(route(`https://ui-3.sagebrush.cloud${gh}`), { name: 'ui-3', path: 's/index.html', gh: true });
  assert.equal(route('https://ui-3.sagebrush.cloud/ghost/x').path, 'ghost/x');
  assert.equal(route('https://ui-3.sagebrush.cloud/s/').gh, undefined);
});
test("a GitHub page's policy: the published /s/ page's, its connect-src GitHub's three hosts exactly; /s/ itself unchanged", async () => {
  // (the /s/ page's policy as the publisher writes it, connect-src without https:, scripts/preview/prepare.mjs)
  const published = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob: https: http:; connect-src 'self' data: blob: ws://127.0.0.1:* ws://localhost:*; frame-ancestors 'self'";
  const store = bucket({ 'gh/s/index.html': '<html></html>', 'gh/.preview/headers/s/index.html.json': { csp: published } });
  const gh = await worker.fetch(new Request('https://gh.sagebrush.cloud/gh/o/r/tree/main/notebooks'), { PREVIEWS: store });
  assert.equal(gh.status, 200);
  const policy = gh.headers.get('content-security-policy');
  assert.equal(/connect-src [^;]+/.exec(policy)[0], "connect-src 'self' data: blob: ws://127.0.0.1:* ws://localhost:* https://api.github.com https://raw.githubusercontent.com https://data.jsdelivr.com");
  assert.equal(policy.replace(/connect-src [^;]+/, ''), published.replace(/connect-src [^;]+/, ''), 'every other directive as published');
  assert.equal(gh.headers.get('x-frame-options'), 'SAMEORIGIN');
  for (const path of ['/s/', '/s/index.html']) {
    const s = await worker.fetch(new Request(`https://gh.sagebrush.cloud${path}`), { PREVIEWS: store });
    assert.equal(s.headers.get('content-security-policy'), published, `${path}: as published`);
  }
  // (production's /s/ policy, connect-src https: and http:: neither stays; a policy without connect-src gets none)
  assert.equal(/connect-src [^;]+/.exec(ghPolicy("default-src 'self'; connect-src 'self' data: blob: https: http: ws://127.0.0.1:*; frame-ancestors 'self'"))[0],
    "connect-src 'self' data: blob: ws://127.0.0.1:* https://api.github.com https://raw.githubusercontent.com https://data.jsdelivr.com");
  assert.equal(ghPolicy("default-src 'none'; frame-ancestors 'self'"), "default-src 'none'; frame-ancestors 'self'");
  // (the Worker's twin of web/csp-policy.mts ghPolicy: the same answer for every shape)
  const { ghPolicy: site } = await import('../csp-policy.mts');
  for (const p of [published, "default-src 'self'; connect-src https: http:", "connect-src 'none'", "default-src 'none'", "a;  connect-src  'self'   https: ; b;", "xconnect-src https:; connect-src 'self'"]) assert.equal(ghPolicy(p), site(p), p);
});
test('Worker headers, policy, HEAD and no cookie/metadata reflection', async () => {
  const store = bucket({ 'latex/index.html': '<html></html>', 'latex/.preview/headers/index.html.json': { csp: "default-src 'self'; script-src 'self'" } });
  const response = await worker.fetch(new Request('https://latex.sagebrush.cloud/'), { PREVIEWS: store });
  assert.equal(response.status, 200);
  for (const [name, value] of Object.entries({ 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'content-type': MIME.html })) assert.equal(response.headers.get(name), value);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('content-security-policy'), "default-src 'self'; script-src 'self'");
  assert.equal(await response.text(), '<html></html>');
  const head = await worker.fetch(new Request('https://latex.sagebrush.cloud/', { method: 'HEAD' }), { PREVIEWS: store });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
test("a page's X-Frame-Options is its policy's frame-ancestors (security audit G-1): DENY, SAMEORIGIN, none for *", async () => {
  const page = (csp) => ({ 'agents/x/index.html': '<html></html>', 'agents/.preview/headers/x/index.html.json': { csp } });
  for (const [fa, want] of [["'none'", 'DENY'], ["'self'", 'SAMEORIGIN'], ['*', null]]) {
    const csp = `default-src 'self'; script-src 'self'; frame-ancestors ${fa}`;
    const r = await worker.fetch(new Request('https://agents.sagebrush.cloud/x/'), { PREVIEWS: bucket(page(csp)) });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-security-policy'), csp);
    assert.equal(r.headers.get('x-frame-options'), want, `frame-ancestors ${fa}`);
  }
  // (a policy without frame-ancestors gets none either: _headers, test-frame-ancestors.mjs, is where that is refused)
  const r = await worker.fetch(new Request('https://agents.sagebrush.cloud/x/'), { PREVIEWS: bucket(page("default-src 'self'")) });
  assert.equal(r.headers.get('x-frame-options'), null);
  // (the Worker's twin of web/csp-policy.mts frameOptions: the same answer for every shape)
  const { frameOptions: site } = await import('../csp-policy.mts');
  const { frameOptions: twin } = await import('./worker.mjs');
  for (const p of ["frame-ancestors 'none'", "a; frame-ancestors 'self'", "a; frame-ancestors 'self'; b", "frame-ancestors *", "frame-ancestors 'self' https://x.example", "a", "a; frame-ancestors  'none' ", "xframe-ancestors 'none'"]) assert.equal(twin(p), site(p), p);
});

test("the publisher's page policies keep web/csp.ts's framing, and the Worker serves them so (G-1)", async () => {
  // (the agents host's HTML policy is what prepare writes, from the build's _headers: through both, as published)
  // (web/csp.ts is TypeScript that node runs as CommonJS: bun writes its _headers, as web/build.ts does)
  const headersFor = d => execFileSync('bun', ['-e', `process.stdout.write((await import(${JSON.stringify(join(import.meta.dirname, '..', 'csp.ts'))})).headersFor(${JSON.stringify(d)}))`], { encoding: 'utf8' });
  const dir = mkdtempSync(join(tmpdir(), 'preview-frame-'));
  try {
    for (const p of ['index.html', 'agents/index.html', 'frame/board/index.html']) {
      mkdirSync(join(dir, p, '..'), { recursive: true });
      writeFileSync(join(dir, p), '<!doctype html><html><head><title>t</title></head><body><p>x</p></body></html>');
    }
    writeFileSync(join(dir, '_headers'), headersFor(dir));
    const output = prepare(dir, 'agents.sagebrush.cloud', []);
    const entries = {};
    for (const [p, f] of output.files) entries[`agents/${p}`] = f.bytes.toString('utf8');
    for (const [path, fa, xfo] of [['/', "'self'", 'SAMEORIGIN'], ['/agents/', "'none'", 'DENY'], ['/frame/board/', '*', null]]) {
      const r = await worker.fetch(new Request('https://agents.sagebrush.cloud' + path), { PREVIEWS: bucket(entries) });
      assert.equal(r.status, 200, path);
      const fas = r.headers.get('content-security-policy').split(';').map(d => d.trim()).filter(d => d.startsWith('frame-ancestors'));
      assert.deepEqual(fas, [`frame-ancestors ${fa}`], path);
      assert.equal(r.headers.get('x-frame-options'), xfo, path);
    }
    // (and the publisher refuses a page whose policy doesn't say: the control)
    writeFileSync(join(dir, '_headers'), headersFor(dir).replace(/; frame-ancestors 'none'/, ''));
    assert.throws(() => prepare(dir, 'agents.sagebrush.cloud', []), /lacks frame-ancestors/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('missing policy fails closed; invalid host/method has no R2 calls', async () => {
  const store = bucket({ 'latex/index.html': '<html></html>' });
  assert.equal((await worker.fetch(new Request('https://latex.sagebrush.cloud/'), { PREVIEWS: store })).status, 503);
  store.calls.length = 0;
  for (const req of [new Request('https://sagebrush.cloud/'), new Request('https://latex.sagebrush.cloud/', { method: 'POST' })]) {
    assert.ok((await worker.fetch(req, { PREVIEWS: store })).status >= 400);
  }
  assert.deepEqual(store.calls, []);
});
test('engine bytes are served exactly and missing APIs are never app fallbacks', async () => {
  const store = bucket({ 'latex/engine/id/test.wasm': 'wasm bytes', 'latex/index.html': '<html></html>' });
  const response = await worker.fetch(new Request('https://latex.sagebrush.cloud/engine/id/test.wasm'), { PREVIEWS: store });
  assert.equal(await response.text(), 'wasm bytes');
  assert.equal(response.headers.get('content-type'), 'application/wasm');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal((await worker.fetch(new Request('https://latex.sagebrush.cloud/api/auth'), { PREVIEWS: store })).status, 404);
  assert.ok(store.calls.every(k => k.startsWith('latex/')));
});
test('prepare preserves hashed engine HTML, injects banner/config and disables SW caching', () => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-fixture-'));
  try {
    mkdirSync(join(dir, 'engine', 'id', 'runner'), { recursive: true });
    const page = '<html><head><script>example()</script></head><body>page</body></html>';
    writeFileSync(join(dir, 'index.html'), page);
    writeFileSync(join(dir, 'engine/id/runner/index.html'), page);
    writeFileSync(join(dir, '_headers'), "/index.html\n  Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-fixture'; connect-src 'self' https:; frame-ancestors 'self'\n/engine/*\n  Content-Security-Policy: default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'; frame-ancestors 'self'\n");
    const output = prepare(dir, 'latex.sagebrush.cloud', ['sagetex']);
    const bytes = p => output.files.get(p).bytes.toString();
    assert.match(bytes('index.html'), /id="sb-preview-notice"/);
    assert.match(bytes('preview-config.js'), /PREVIEW, not production/);
    assert.match(bytes('preview-config.js'), /Hide for this session/);
    assert.match(bytes('index.html'), /preview-config\.js/);
    assert.match(bytes('index.html'), /<script>example\(\)<\/script>/);
    assert.equal(bytes('engine/id/runner/index.html'), page);
    assert.match(bytes('sw.js'), /unregister/);
    assert.doesNotMatch(bytes('sw.js'), /fetch|caches/);
    assert.doesNotMatch(bytes('.preview/headers/index.html.json'), /https:/);
    // (exactly: the page's origin, data: and blob:, and the agent pairing's loopback socket; no other ws: or wss:)
    assert.equal(/connect-src [^;"]+/.exec(JSON.parse(bytes('.preview/headers/index.html.json')).csp)[0], "connect-src 'self' data: blob: ws://127.0.0.1:* ws://localhost:*");
    symlinkSync(join(dir, 'index.html'), join(dir, 'leak.txt'));
    assert.throws(() => prepare(dir, 'latex.sagebrush.cloud', []), /symlink/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('mock switches require a preview host; explicit query overrides build defaults', () => {
  const before = { location: globalThis.location, config: globalThis.__SAGEBRUSH_PREVIEW__ };
  try {
    globalThis.__SAGEBRUSH_PREVIEW__ = { host: 'latex.sagebrush.cloud', mocks: ['sagetex'] };
    globalThis.location = new URL('https://latex.sagebrush.cloud/');
    assert.equal(mockEnabled('sagetex'), true);
    globalThis.location = new URL('https://latex.sagebrush.cloud/?mock=remote-kernel');
    assert.equal(mockEnabled('sagetex'), false);
    assert.equal(mockEnabled('remote-kernel'), true);
    globalThis.location = new URL('https://sagebrush.space/?mock=sagetex');
    assert.equal(mockEnabled('sagetex'), false);
  } finally {
    if (before.location === undefined) delete globalThis.location; else globalThis.location = before.location;
    if (before.config === undefined) delete globalThis.__SAGEBRUSH_PREVIEW__; else globalThis.__SAGEBRUSH_PREVIEW__ = before.config;
  }
});
test('R2 client refuses prefix traversal before network and never follows redirects', async () => {
  const client = new R2({ accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) }, 'latex');
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return new Response('', { status: 200 }); };
  try {
    for (const key of ['', 'other/index.html', 'latex/../other/index.html', 'latex/./x', 'latex/\\x', 'latex//x']) await assert.rejects(client.delete(key), /unsafe|outside|empty/);
    assert.equal(calls.length, 0);
    await client.put('latex/index.html', Buffer.from('hello'), MIME.html);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://${'0'.repeat(32)}.r2.cloudflarestorage.com/sagebrush-preview/latex/index.html`);
    assert.equal(calls[0].options.redirect, 'error');
    assert.match(calls[0].options.headers.authorization, /^AWS4-HMAC-SHA256 /);
  } finally { globalThis.fetch = original; }
});
test('S3 listing validates every returned key before yielding a stale-delete set', async () => {
  const client = new R2({ accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) }, 'latex');
  const original = globalThis.fetch;
  try {
    const listing = key => `<ListBucketResult><EncodingType>url</EncodingType><Contents><Key>${encodeURIComponent(key)}</Key></Contents><IsTruncated>false</IsTruncated></ListBucketResult>`;
    globalThis.fetch = async () => new Response(listing('latex/index.html'));
    assert.deepEqual(await client.list(), ['latex/index.html']);
    globalThis.fetch = async () => new Response(listing('other/index.html'));
    await assert.rejects(client.list(), /outside|unsafe/);
    globalThis.fetch = async () => new Response(listing('latex/../other/index.html'));
    await assert.rejects(client.list(), /outside|unsafe/);
    globalThis.fetch = async () => new Response('secret response body fixture', { status: 403 });
    await assert.rejects(client.delete('latex/index.html'), error => /HTTP 403/.test(error.message) && !error.message.includes('secret'));
  } finally { globalThis.fetch = original; }
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'preview-caps-'));
  const page = '<html><head></head><body>page</body></html>';
  writeFileSync(join(dir, 'index.html'), page);
  writeFileSync(join(dir, '_headers'), "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; frame-ancestors 'self'\n");
  return { dir, page, build: () => prepare(dir, 'latex.sagebrush.cloud', []) };
}
test('final buffers survive changed/deleted sources and their exact sizes/hashes are recorded', () => {
  const f = fixture();
  try {
    const output = f.build();
    const before = Buffer.from(output.files.get('index.html').bytes);
    writeFileSync(join(f.dir, 'index.html'), 'changed after preparation');
    rmSync(join(f.dir, '_headers'));
    assert.deepEqual(output.files.get('index.html').bytes, before);
    assert.equal(output.totalBytes, [...output.files.values()].reduce((n, x) => n + x.bytes.length, 0));
    assert.equal(output.files.size, 4); // HTML, its policy, injected config, replacement SW.
    for (const file of output.files.values()) {
      assert.equal(file.sha256, createHash('sha256').update(file.bytes).digest('hex'));
    }
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
test('final object cap counts every policy and synthetic object at 3000 and 3001', () => {
  const f = fixture();
  try {
    // 1499 HTML files + 1499 policies + config + SW = 3000.
    for (let i = 1; i < 1499; i++) writeFileSync(join(f.dir, `p${i}.html`), f.page);
    assert.equal(f.build().files.size, MAX_OBJECTS);
    writeFileSync(join(f.dir, 'extra.txt'), '');
    assert.throws(f.build, /final manifest exceeds 3000/);
    assert.equal(MAX_PREVIOUS_OBJECTS, 2 * MAX_OBJECTS);
    assert.equal(MAX_OBJECTS + MAX_OBJECTS, 6000); // Successful generation plus interrupted successor.
    assert.equal(MAX_PREVIOUS_OBJECTS + MAX_OBJECTS, 9000); // Recovery publish's peak.
    assert.ok(MAX_PREVIOUS_OBJECTS + MAX_OBJECTS < 50000);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
test('8 MiB cap applies after HTML injection, not just to its source', () => {
  const f = fixture();
  try {
    const overhead = f.build().files.get('index.html').bytes.length - Buffer.byteLength(f.page);
    const padding = MAX_HTML_BYTES - overhead - Buffer.byteLength(f.page);
    writeFileSync(join(f.dir, 'index.html'), f.page + ' '.repeat(padding));
    assert.equal(f.build().files.get('index.html').bytes.length, MAX_HTML_BYTES);
    writeFileSync(join(f.dir, 'index.html'), f.page + ' '.repeat(padding + 1));
    assert.throws(f.build, /final HTML exceeds 8 MiB/);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
test('200 MiB total includes transformed HTML, policy/config/SW and binary bodies', () => {
  const f = fixture();
  try {
    const base = f.build().totalBytes;
    const block = Buffer.alloc(MAX_FILE_BYTES);
    let remaining = MAX_BYTES - base;
    let i = 0;
    while (remaining > 0) {
      const size = Math.min(remaining, block.length);
      writeFileSync(join(f.dir, `block${i++}.bin`), block.subarray(0, size));
      remaining -= size;
    }
    assert.equal(f.build().totalBytes, MAX_BYTES);
    writeFileSync(join(f.dir, 'extra.bin'), 'x');
    assert.throws(f.build, /200 MiB/);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
test('_headers refuses 201 rules including non-CSP slash records, and 64 KiB plus one', () => {
  const f = fixture();
  try {
    const policy = "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; frame-ancestors 'self'\n";
    const rules = Array.from({ length: 199 }, (_, i) => `/unused${i}\n`).join('');
    writeFileSync(join(f.dir, '_headers'), policy + rules);
    assert.equal(f.build().files.size, 4);
    writeFileSync(join(f.dir, '_headers'), policy + rules + '/one-too-many\n');
    assert.throws(f.build, /200 rules/);
    writeFileSync(join(f.dir, '_headers'), policy + '#' + ' '.repeat(64 * 1024 - policy.length - 1));
    assert.equal(f.build().files.size, 4);
    writeFileSync(join(f.dir, '_headers'), policy + '#' + ' '.repeat(64 * 1024 - policy.length));
    assert.throws(f.build, /65536 bytes/);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
test('previous listing admits 6000 and refuses 6001 before any writes', async () => {
  const original = globalThis.fetch;
  const credentials = { accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) };
  const pages = truncated => {
    let page = 0;
    return async (_url, options) => {
      assert.equal(options.method, 'GET');
      const keys = Array.from({ length: 1000 }, (_, i) => `<Contents><Key>latex%2Ffile${page * 1000 + i}</Key></Contents>`).join('');
      page++;
      return new Response(`<ListBucketResult><EncodingType>url</EncodingType>${keys}<IsTruncated>${page < 6 || truncated}</IsTruncated><NextContinuationToken>page${page}</NextContinuationToken></ListBucketResult>`);
    };
  };
  try {
    globalThis.fetch = pages(false);
    assert.equal((await new R2(credentials, 'latex').list()).length, MAX_PREVIOUS_OBJECTS);
    globalThis.fetch = pages(true);
    await assert.rejects(new R2(credentials, 'latex').list(), /exceeds 6000 objects/);
  } finally { globalThis.fetch = original; }
});
test('remote-phase abort cancels an active request instead of granting another 30 seconds', async () => {
  const original = globalThis.fetch;
  const controller = new AbortController();
  const client = new R2({ accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) }, 'latex', controller.signal);
  globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    controller.abort(new Error('test remote deadline'));
    assert.equal(options.signal.aborted, true);
  });
  try {
    await assert.rejects(client.put('latex/index.html', Buffer.from('html'), MIME.html), /timed out/);
    await assert.rejects(client.delete('latex/index.html'), /test remote deadline/);
  } finally { globalThis.fetch = original; }
});

test('a hanging R2 endpoint: idempotent requests are tried at most 3 times with a pause, a DELETE never; retries log kind and key only', async () => {
  const credentials = { accountId: '0'.repeat(32), accessKeyId: 'AKIDTESTONLY' + '1'.repeat(20), secretAccessKey: 'SECRETTESTONLY' + '2'.repeat(50) };
  const timing = { attemptMs: 40, backoffMs: [5, 5] };
  const original = globalThis.fetch, originalError = console.error;
  const logs = [], all = [];
  console.error = (...a) => { logs.push(a.join(' ')); all.push(a.join(' ')); };
  // (a fake endpoint: each call takes the next behaviour; 'hang' never answers until the attempt's signal aborts)
  let calls = [];
  const endpoint = (...plan) => { calls = []; let i = 0; globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options.method, body: options.body === undefined ? undefined : Buffer.from(options.body).toString() });
    const step = plan[Math.min(i++, plan.length - 1)];
    if (step === 'hang') return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
    return step(options);
  }; };
  try {
    assert.equal(ATTEMPTS, 3);
    const client = new R2(credentials, 'latex', new AbortController().signal, timing);
    const file = { sha256: 'a'.repeat(64), bytes: Buffer.from('x'), type: MIME.html, cacheControl: undefined };
    // a HEAD that hangs twice, then answers: one check, three requests, two retry lines
    endpoint('hang', 'hang', () => new Response(null, { status: 200, headers: { 'x-amz-meta-preview-sha256': 'a'.repeat(64), 'content-length': '1', 'content-type': MIME.html } }));
    assert.equal(await client.matches('latex/index.html', file), true);
    assert.deepEqual(calls.map(c => c.method), ['HEAD', 'HEAD', 'HEAD']);
    assert.deepEqual(logs, [
      'R2 retry 2 of 3: HEAD latex/index.html (R2 request failed or timed out)',
      'R2 retry 3 of 3: HEAD latex/index.html (R2 request failed or timed out)',
    ]);
    // a PUT that always hangs: three attempts, then the error says so
    logs.length = 0;
    endpoint('hang');
    await assert.rejects(client.put('latex/index.html', Buffer.from('html'), MIME.html), /^Error: R2 request failed or timed out \(after 3 attempts\)$/);
    assert.equal(calls.length, 3);
    assert.equal(logs.length, 2);
    // (every attempt of a retried PUT: the same key and the same bytes)
    assert.ok(calls.every(c => c.method === 'PUT' && c.url === calls[0].url && c.body === 'html'), JSON.stringify(calls));
    // HTTP 429 is tried again too
    endpoint(() => new Response('', { status: 429 }), () => new Response('', { status: 200 }));
    await client.put('latex/index.html', Buffer.from('html'), MIME.html);
    assert.equal(calls.length, 2);
    // an unsafe key is refused before any request; a listing over 8 MiB is refused at once, not tried again
    endpoint('hang');
    await assert.rejects(client.put('latex/../x', Buffer.from('html'), MIME.html), /unsafe|outside/);
    assert.equal(calls.length, 0);
    endpoint(() => new Response(Buffer.alloc(8 * 1024 * 1024 + 1, 60)));
    await assert.rejects(client.list(), /exceeds 8 MiB/);
    assert.equal(calls.length, 1);
    // the upload pool's check, failing after the first attempt (a peer failed): no further attempt
    endpoint('hang');
    await assert.rejects(client.put('latex/index.html', Buffer.from('html'), MIME.html, undefined, () => { throw new Error('peer failed'); }), /peer failed/);
    assert.equal(calls.length, 1);
    // a DELETE that hangs: one attempt only, never tried again, nothing logged
    logs.length = 0;
    endpoint('hang');
    await assert.rejects(client.delete('latex/index.html'), /no automatic retry/);
    assert.equal(calls.length, 1);
    assert.equal(logs.length, 0);
    // HTTP 503 then 200 on a listing: tried again; HTTP 403: a refusal, not tried again
    endpoint(() => new Response('', { status: 503 }), () => new Response('<ListBucketResult><EncodingType>url</EncodingType><Contents><Key>latex%2Fa</Key></Contents><IsTruncated>false</IsTruncated></ListBucketResult>'));
    assert.deepEqual(await client.list(), ['latex/a']);
    assert.equal(calls.length, 2);
    endpoint(() => new Response('secret response body fixture', { status: 403 }));
    await assert.rejects(client.matches('latex/index.html', file), error => /HTTP 403/.test(error.message) && !error.message.includes('secret'));
    assert.equal(calls.length, 1);
    // a listing whose body stalls past the attempt: the page is fetched and read again
    // (as a real fetch's body does, it fails when the attempt's signal aborts)
    endpoint((() => { let first = true; return (options) => {
      if (!first) return new Response('<ListBucketResult><EncodingType>url</EncodingType><IsTruncated>false</IsTruncated></ListBucketResult>');
      first = false;
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(new TextEncoder().encode('<ListBucketResult>'));
        options.signal.addEventListener('abort', () => c.error(options.signal.reason), { once: true });
      } }));
    }; })());
    assert.deepEqual(await client.list(), []);
    assert.equal(calls.length, 2);
    // no retry line ever carries a header, a signature or a credential
    assert.ok(all.length >= 6);
    for (const line of all) assert.ok(!/AWS4|Credential|Signature|AKIDTESTONLY|SECRETTESTONLY|authorization/i.test(line), line);
    // the remote deadline during a pause ends the request at once, with no further attempt
    const controller = new AbortController();
    const slow = new R2(credentials, 'latex', controller.signal, { attemptMs: 40, backoffMs: [60000] });
    endpoint('hang');
    const pending = assert.rejects(slow.put('latex/index.html', Buffer.from('html'), MIME.html), /deadline/);
    const started = Date.now();
    setTimeout(() => controller.abort(new Error('test remote deadline')), 100);
    await pending;
    assert.equal(calls.length, 1);
    assert.ok(Date.now() - started < 5000, 'the pause ended with the deadline, not after its 60 s');
  } finally { globalThis.fetch = original; console.error = originalError; }
});

test('deploy entry exports only the default Worker, keeping helper objects out of the runtime API', () => {
  assert.deepEqual(Object.keys(deployEntry), ['default']);
  assert.equal(deployEntry.default, worker);
});

test('non-HTML files admit 16 MiB exactly and refuse one byte more', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.dir, 'compiled.json'), Buffer.alloc(MAX_FILE_BYTES));
    assert.equal(f.build().files.get('compiled.json').bytes.length, MAX_FILE_BYTES);
    writeFileSync(join(f.dir, 'compiled.json'), Buffer.alloc(MAX_FILE_BYTES + 1));
    assert.throws(f.build, /16777216 bytes/);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('upload pool caps eight active operations, skips hashes, and retains phase barriers', async () => {
  let active = 0, peak = 0;
  const completed = [], files = new Map();
  for (let i = 0; i < 24; i++) files.set(`asset${i}.js`, { bytes: Buffer.from('x'), type: MIME.js, sha256: 'a'.repeat(64) });
  files.set('index.html', { bytes: Buffer.from('html'), type: MIME.html, sha256: 'b'.repeat(64) });
  const work = async name => {
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 2));
    active--; completed.push(name);
  };
  const client = {
    async list() { return ['latex/asset0.js', 'latex/asset1.js', 'latex/stale.js']; },
    async matches(key) { await work('head:' + key); return key === 'latex/asset0.js'; },
    async put(key) {
      if (key.endsWith('.html')) assert.equal(completed.filter(x => x.startsWith('put:latex/asset')).length, 23);
      await work('put:' + key);
    },
    async delete(key) { assert.ok(completed.includes('put:latex/index.html')); await work('delete:' + key); },
  };
  assert.deepEqual(await upload(client, 'latex', { files }, new AbortController().signal), { uploaded: 24, skipped: 1 });
  assert.equal(UPLOAD_CONCURRENCY, 8); assert.equal(peak, 8); assert.equal(active, 0);
  assert.ok(!completed.includes('put:latex/asset0.js'));
  assert.equal(completed.at(-1), 'delete:latex/stale.js');
});

test('failed pool drains in-flight work, admits no HTML or stale deletions, and honors abort', async () => {
  const files = new Map(Array.from({ length: 30 }, (_, i) => [`asset${i}.js`, { bytes: Buffer.from('x'), type: MIME.js }]));
  files.set('index.html', { bytes: Buffer.from('html'), type: MIME.html });
  let started = 0, active = 0, deleted = false;
  const client = {
    async list() { return ['latex/stale.js']; },
    async put(key) {
      assert.ok(!key.endsWith('.html')); started++; active++;
      try { if (key.endsWith('asset0.js')) throw new Error('controlled failure'); await new Promise(resolve => setTimeout(resolve, 5)); }
      finally { active--; }
    },
    async delete() { deleted = true; },
  };
  await assert.rejects(upload(client, 'latex', { files }, new AbortController().signal), /controlled failure/);
  assert.equal(started, 8); assert.equal(active, 0); assert.equal(deleted, false);
  started = 0;
  const controller = new AbortController(); controller.abort(new Error('deadline'));
  await assert.rejects(upload(client, 'latex', { files }, controller.signal), /deadline/);
  assert.equal(started, 0);
});

test('skip compares current signed object metadata, size and type; missing/legacy objects reupload', async () => {
  const original = globalThis.fetch;
  const client = new R2({ accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) }, 'latex');
  const bytes = Buffer.from('same'), sha256 = createHash('sha256').update(bytes).digest('hex');
  const file = { bytes, sha256, type: MIME.js };
  let headers = { 'x-amz-meta-preview-sha256': sha256, 'content-length': '4', 'content-type': MIME.js }, status = 200;
  globalThis.fetch = async (_url, options) => {
    if (options.method === 'PUT') {
      assert.equal(options.headers['x-amz-meta-preview-sha256'], sha256);
      assert.match(options.headers.authorization, /SignedHeaders=[^,]*x-amz-meta-preview-sha256/);
    } else assert.equal(options.method, 'HEAD');
    return new Response(null, { headers, status });
  };
  try {
    assert.equal(await client.matches('latex/a.js', file), true);
    for (const field of Object.keys(headers)) {
      const saved = headers[field]; headers[field] = 'different';
      assert.equal(await client.matches('latex/a.js', file), false); headers[field] = saved;
    }
    headers = {}; assert.equal(await client.matches('latex/a.js', file), false);
    status = 404; assert.equal(await client.matches('latex/a.js', file), false);
    status = 200; await client.put('latex/a.js', bytes, MIME.js);
  } finally { globalThis.fetch = original; }
});

// The agents host's sagebrush-agent tarballs (Dec 7 2026: a publish whose tree lacked the older ones deleted every
// release before 0.8.17, the desktop app's pinned 0.8.16 among them, and the app's build failed): never deleted, and a
// publish of agents refuses unless every reviewed release not retired is in the build or on the host, with its bytes.
const tgz = (v) => `agents/sagebrush-agent-${v}.tgz`;
const releaseFile = (text) => ({ bytes: Buffer.from(text), type: 'application/gzip', sha256: createHash('sha256').update(text).digest('hex') });
const fakeHost = (keys, stored = {}, content = {}) => {
  const ops = [];
  return {
    ops,
    async list() { return keys; },
    async matches() { return false; },
    async storedSha256(key) { ops.push('head:' + key); return stored[key] ?? null; },
    async contentSha256(key) { ops.push('get:' + key); return key in content ? content[key] : 'f'.repeat(64); },
    async put(key) { ops.push('put:' + key); },
    async delete(key) { ops.push('delete:' + key); },
  };
};

test('a stale release tarball is kept on the agents host only; elsewhere, and any other stale object, deleted as before', async () => {
  const files = new Map([['index.html', { bytes: Buffer.from('h'), type: MIME.html, sha256: 'b'.repeat(64) }]]);
  const listed = (name) => [`${name}/stale.js`, `${name}/${tgz('0.8.16')}`, `${name}/${tgz('0.7.1')}`, `${name}/agents/other.tgz`, `${name}/agents/sagebrush-agent-0.8.16.tgz.bak`, `${name}/x/agents/sagebrush-agent-0.8.16.tgz`];
  // (the agents host, its releases check given: 0.8.16 on it with its digest, 0.7.1 retired)
  const host = fakeHost(listed('agents'), { [`agents/${tgz('0.8.16')}`]: 'c'.repeat(64) });
  await upload(host, 'agents', { files }, new AbortController().signal, { sha256: new Map([['0.7.1', 'a'.repeat(64)], ['0.8.16', 'c'.repeat(64)]]), retired: new Set(['0.7.1']) });
  assert.deepEqual(host.ops.filter((o) => o.startsWith('delete:')).sort(), ['delete:agents/agents/other.tgz', 'delete:agents/agents/sagebrush-agent-0.8.16.tgz.bak', 'delete:agents/stale.js', 'delete:agents/x/agents/sagebrush-agent-0.8.16.tgz']);
  // (any other preview: its stale tarballs deleted as on master, so they never pile up toward its listing limit)
  const other = fakeHost(listed('latex'));
  await upload(other, 'latex', { files }, new AbortController().signal);
  assert.deepEqual(other.ops.filter((o) => o.startsWith('delete:')).length, 6);
  // (and the deploy guide says so: the retention and its listing room are the agents preview's only, #6160)
  const readme = readFileSync(new URL('./README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.match(readme, /On the `agents` preview only, a sagebrush-agent release tarball \(`agents\/sagebrush-agent-X\.Y\.Z\.tgz`\) is never in the stale deletion/);
  assert.match(readme, /On any other preview such a tarball is an ordinary object: it counts toward the 6,000-object listing limit and is deleted as stale/);
  assert.match(readme, /\| Previous listing \| At most 6,000 objects \(the `agents` preview: plus 1,000 kept release tarballs\)/);
  assert.doesNotMatch(readme, /once on a host it stays/);
  assert.ok(RELEASE_TARBALL.test(tgz('10.20.30')) && !RELEASE_TARBALL.test('agents/sagebrush-agent-0.8.tgz') && !RELEASE_TARBALL.test('agents/sagebrush-agent-0.8.16.tgz/x') && !RELEASE_TARBALL.test('/agents/sagebrush-agent-0.8.16.tgz'));
});

test("the agents publish: every reviewed release in the build or on the host with its reviewed bytes, else nothing written", async () => {
  const [a, b, c] = ['A', 'B', 'C'].map(releaseFile);
  const releases = { sha256: new Map([['0.1.0', a.sha256], ['0.2.0', b.sha256], ['0.3.0', c.sha256]]), retired: new Set(['0.1.0']) };
  const page = ['index.html', { bytes: Buffer.from('h'), type: MIME.html, sha256: 'b'.repeat(64) }];
  const run = (files, host) => upload(host, 'agents', { files: new Map(files) }, new AbortController().signal, releases);
  // (0.2.0 on the host with its bytes, 0.3.0 in the build: published; the retired 0.1.0 needn't be anywhere)
  {
    const host = fakeHost([`agents/${tgz('0.2.0')}`], { [`agents/${tgz('0.2.0')}`]: b.sha256 });
    await run([page, [tgz('0.3.0'), c]], host);
    assert.ok(host.ops.includes(`put:agents/${tgz('0.3.0')}`) && host.ops.includes('put:agents/index.html') && host.ops.includes(`head:agents/${tgz('0.2.0')}`) && !host.ops.some((o) => o.startsWith('delete:')));
  }
  // (refused before any write: 0.2.0 nowhere; 0.2.0 on the host with other bytes or none; 0.3.0 in the build with
  //  other bytes; an unreviewed release in the build)
  for (const [what, files, keys, stored, re] of [
    ['a reviewed release nowhere', [page, [tgz('0.3.0'), c]], [], {}, /neither in this build nor on the host[^:]*: 0\.2\.0 /],
    ['a reviewed release on the host with other bytes', [page, [tgz('0.3.0'), c]], [`agents/${tgz('0.2.0')}`], { [`agents/${tgz('0.2.0')}`]: a.sha256 }, /: 0\.2\.0 /],
    ['a reviewed release on the host without its signed digest', [page, [tgz('0.3.0'), c]], [`agents/${tgz('0.2.0')}`], {}, /: 0\.2\.0 /],
    ['two missing, named in RELEASE_SHA256 order', [page], [], {}, /: 0\.2\.0, 0\.3\.0 /],
    ['a reviewed release in the build with other bytes', [page, [tgz('0.2.0'), b], [tgz('0.3.0'), a]], [], {}, /not the reviewed sagebrush-agent release[^:]*: agents\/sagebrush-agent-0\.3\.0\.tgz$/],
    ['two in the build with other bytes, both named', [page, [tgz('0.2.0'), a], [tgz('0.3.0'), a]], [], {}, /: agents\/sagebrush-agent-0\.2\.0\.tgz, agents\/sagebrush-agent-0\.3\.0\.tgz$/],
    ['an unreviewed release in the build', [page, [tgz('0.2.0'), b], [tgz('0.3.0'), c], [tgz('0.4.0'), c]], [], {}, /: agents\/sagebrush-agent-0\.4\.0\.tgz$/],
    ['a retired release in the build with other bytes', [page, [tgz('0.1.0'), b], [tgz('0.2.0'), b], [tgz('0.3.0'), c]], [], {}, /: agents\/sagebrush-agent-0\.1\.0\.tgz$/],
  ]) {
    const host = fakeHost(keys, stored);
    await assert.rejects(run(files, host), re, what);
    assert.ok(!host.ops.some((o) => o.startsWith('put:') || o.startsWith('delete:')), `${what}: nothing written (${host.ops})`);
  }
  // (a release put on the host by hand, with no signed digest: its bytes read and hashed; the reviewed bytes pass, other
  //  bytes refuse; a signed digest that differs refuses without reading the bytes)
  {
    const key = `agents/${tgz('0.2.0')}`;
    const host = fakeHost([key], {}, { [key]: b.sha256 });
    await run([page, [tgz('0.3.0'), c]], host);
    assert.ok(host.ops.includes('get:' + key) && host.ops.includes('put:agents/index.html'), `unsigned, reviewed bytes: published (${host.ops})`);
    // (gone between the listing and the read, or stored encoded: absent, and named)
    for (const content of [{ [key]: null }, { [key]: a.sha256 }]) {
      const h = fakeHost([key], {}, content);
      await assert.rejects(run([page, [tgz('0.3.0'), c]], h), /: 0\.2\.0 /);
      assert.ok(!h.ops.some((o) => o.startsWith('put:')), 'nothing written');
    }
    const other = fakeHost([key], {}, { [key]: a.sha256 });
    await assert.rejects(run([page, [tgz('0.3.0'), c]], other), /: 0\.2\.0 /);
    assert.ok(!other.ops.some((o) => o.startsWith('put:')), 'unsigned, other bytes: nothing written');
    const signed = fakeHost([key], { [key]: a.sha256 }, { [key]: b.sha256 });
    await assert.rejects(run([page, [tgz('0.3.0'), c]], signed), /: 0\.2\.0 /);
    assert.ok(!signed.ops.some((o) => o.startsWith('get:') || o.startsWith('put:')), `a signed digest that differs: refused, its bytes never read (${signed.ops})`);
  }
  // (another host's publish has no release check)
  await upload(fakeHost([]), 'latex', { files: new Map([page]) }, new AbortController().signal);
});

// (#6159: the host's listing refuses more than MAX_PREVIOUS_RELEASES kept tarballs, so a publish that would leave more
//  there refuses before it writes; the 1,001st tarball written would have stranded every later publish)
test("the agents publish: refused before any write when the host would keep more release tarballs than its listing allows", async () => {
  const fresh = releaseFile('new');
  const old = Array.from({ length: MAX_PREVIOUS_RELEASES }, (_, i) => `agents/${tgz(`0.0.${i}`)}`);
  const releases = { sha256: new Map([['1.0.0', fresh.sha256]]), retired: new Set() };
  const page = ['index.html', { bytes: Buffer.from('h'), type: MIME.html, sha256: 'b'.repeat(64) }];
  const run = (files, host) => upload(host, 'agents', { files: new Map(files) }, new AbortController().signal, releases);
  // (1,000 kept and one new in the build: refused, nothing read, written or deleted)
  {
    const host = fakeHost([...old, 'agents/index.html']);
    await assert.rejects(run([page, [tgz('1.0.0'), fresh]], host), /^Error: Preview agents: this publish would keep 1001 sagebrush-agent release tarballs on the host, over the 1000 its listing allows; nothing written$/);
    assert.deepEqual(host.ops, []);
  }
  // (exactly 1,000 after it: published; a tarball both kept and in the build counts once)
  {
    const host = fakeHost(old.slice(1));
    await run([page, [tgz('1.0.0'), fresh]], host);
    assert.ok(host.ops.includes(`put:agents/${tgz('1.0.0')}`) && host.ops.includes('put:agents/index.html'));
    const again = fakeHost([...old.slice(1), `agents/${tgz('1.0.0')}`]);
    await run([page, [tgz('1.0.0'), fresh]], again);
    assert.ok(again.ops.includes('put:agents/index.html'));
  }
  // (only release tarballs count: other objects, and a near miss of the name, are not kept, so not counted)
  await run([page, [tgz('1.0.0'), fresh]], fakeHost([...old.slice(1), 'agents/stale.js', 'agents/agents/sagebrush-agent-0.8.tgz']));
  // (another host keeps no tarballs, so its publish has no such limit: its stale ones are deleted)
  const other = fakeHost(old.map((key) => key.replace(/^agents\//, 'latex/')));
  await upload(other, 'latex', { files: new Map([page, [tgz('1.0.0'), fresh]]) }, new AbortController().signal);
  assert.equal(other.ops.filter((o) => o.startsWith('delete:')).length, MAX_PREVIOUS_RELEASES);
});

test("the agents host's releases: web/agents/release-sha256.json read whole, the retired ones named in it", () => {
  const file = new URL('../agents/release-sha256.json', import.meta.url).pathname;
  const r = agentsReleases(file);
  assert.equal(r.sha256.get('0.8.16'), '6a5bf14a119388d7806dcbc63891b6974ef786e1eded429cd65d6d176f727613');
  assert.equal(r.sha256.get('0.8.18'), '4a4b055092df1c3cafb1907473872595dc7d1c324923b0494a19c9afeace3237');
  assert.ok(r.sha256.size >= 23 && [...r.retired].every((v) => r.sha256.has(v)) && r.retired.has('0.7.1') && Object.keys(RETIRED_RELEASES).length === r.retired.size);
  const dir = mkdtempSync(join(tmpdir(), 'releases-'));
  try {
    const A = 'a'.repeat(64), B = 'b'.repeat(64);
    writeFileSync(join(dir, 'ok.json'), `{\n  "0.7.1": "${A}",\n  "0.8.0": "${B}"\n}\n`);
    assert.deepEqual([...readReleases(join(dir, 'ok.json'))], [['0.7.1', A], ['0.8.0', B]]);
    for (const [what, text, re] of [
      ['a comment (as a commented-out older list might be)', `{\n  // "0.9.0": "${A}",\n  "0.7.1": "${A}"\n}\n`, /not JSON/],
      ['a trailing comma', `{ "0.7.1": "${A}", }`, /not JSON/],
      ['a missing comma', `{ "0.7.1": "${A}" "0.8.0": "${B}" }`, /not JSON/],
      ['an array', `[["0.7.1", "${A}"]]`, /not one object/],
      ['a version twice (JSON.parse keeps the last)', `{\n  "0.7.1": "${A}",\n  "0.8.0": "${A}",\n  "0.8.0": "${B}"\n}\n`, /written twice/],
      ['a version twice, once with an escape', `{\n  "0.7.1": "${A}",\n  "0.8.0": "${A}",\n  "0.8.\\u0030": "${B}"\n}\n`, /written twice/],
      ['other spacing', `{ "0.7.1": "${A}" }`, /canonical/],
      ['a key that is not a version', `{ "0.7.1": "${A}", "latest": "${B}" }`, /written twice, or a key|not one version/],
      ['a short digest', `{ "0.7.1": "${'a'.repeat(63)}" }`, /not one version/],
      ['an upper-case digest', `{ "0.7.1": "${'A'.repeat(64)}" }`, /not one version/],
      ['an empty list', `{}`, /empty|retired/],
      ['the retired release not in it', `{ "0.8.0": "${B}" }`, /retired release 0\.7\.1/],
    ]) {
      writeFileSync(join(dir, 'x.json'), text);
      assert.throws(() => readReleases(join(dir, 'x.json')), re, what);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the reviewed release list has one home: the agents site test and the app bundle test read web/agents/release-sha256.json', async () => {
  const { readFileSync } = await import('node:fs');
  const site = readFileSync(new URL('../agents/test-agents-site.mjs', import.meta.url), 'utf8');
  assert.match(site, /const RELEASE_SHA256 = JSON\.parse\(readFileSync\(new URL\("\.\/release-sha256\.json", import\.meta\.url\), "utf8"\)\);/);
  assert.ok(!/"\d+\.\d+\.\d+": "[0-9a-f]{64}"/.test(site), 'no second, inline list');
  assert.match(readFileSync(new URL('../test-app-agent-bundle.mjs', import.meta.url), 'utf8'), /JSON\.parse\(readFileSync\(join\(here, "agents", "release-sha256\.json"\), "utf8"\)\)\[AGENT\.version\]/);
});

test('kept release tarballs have their own room in the listing: 6000 other objects and the releases are admitted', async () => {
  const original = globalThis.fetch;
  const credentials = { accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) };
  // (the review's case: an interrupted publish left 5,996 objects, and 22 release tarballs are kept)
  const listing = (others, releases) => {
    const all = [...Array.from({ length: others }, (_, i) => `agents%2Ff${i}.js`), ...Array.from({ length: releases }, (_, i) => `agents%2Fagents%2Fsagebrush-agent-0.${Math.floor(i / 100)}.${i % 100}.tgz`)];
    let page = 0;
    return async () => {
      const keys = all.slice(page * 1000, (page + 1) * 1000).map((k) => `<Contents><Key>${k}</Key></Contents>`).join('');
      page++;
      return new Response(`<ListBucketResult><EncodingType>url</EncodingType>${keys}<IsTruncated>${page * 1000 < all.length}</IsTruncated><NextContinuationToken>page${page}</NextContinuationToken></ListBucketResult>`);
    };
  };
  try {
    globalThis.fetch = listing(5996, 22);
    assert.equal((await new R2(credentials, 'agents', undefined, undefined, { keepsReleases: true }).list()).length, 6018);
    globalThis.fetch = listing(MAX_PREVIOUS_OBJECTS, MAX_PREVIOUS_RELEASES);
    assert.equal((await new R2(credentials, 'agents', undefined, undefined, { keepsReleases: true }).list()).length, 7000);
    globalThis.fetch = listing(MAX_PREVIOUS_OBJECTS + 1, 0);
    await assert.rejects(new R2(credentials, 'agents', undefined, undefined, { keepsReleases: true }).list(), /exceeds 6000 objects/);
    globalThis.fetch = listing(0, MAX_PREVIOUS_RELEASES + 1);
    await assert.rejects(new R2(credentials, 'agents', undefined, undefined, { keepsReleases: true }).list(), /exceeds 1000 release tarballs/);
  } finally { globalThis.fetch = original; }
});

test('on any other preview a release tarball is an ordinary object: listed under the 6000, then pruned as stale (#5740)', async () => {
  const original = globalThis.fetch;
  const credentials = { accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) };
  const listing = (name, others, releases) => {
    const all = [...Array.from({ length: others }, (_, i) => `${name}%2Ff${i}.js`), ...Array.from({ length: releases }, (_, i) => `${name}%2Fagents%2Fsagebrush-agent-0.${Math.floor(i / 100)}.${i % 100}.tgz`)];
    let page = 0;
    return async () => {
      const keys = all.slice(page * 1000, (page + 1) * 1000).map((k) => `<Contents><Key>${k}</Key></Contents>`).join('');
      page++;
      return new Response(`<ListBucketResult><EncodingType>url</EncodingType>${keys}<IsTruncated>${page * 1000 < all.length}</IsTruncated><NextContinuationToken>page${page}</NextContinuationToken></ListBucketResult>`);
    };
  };
  try {
    // (the review's sequence: builds with 1,000, then 1,001 release tarballs left on a regular preview; the page-only
    //  publish after them lists all 1,001, so it can delete them as stale, as master did)
    globalThis.fetch = listing('latex', 10, MAX_PREVIOUS_RELEASES + 1);
    const keys = await new R2(credentials, 'latex').list();
    assert.equal(keys.length, MAX_PREVIOUS_RELEASES + 11);
    const deleted = [];
    const client = { list: async () => keys, matches: async () => true, put: async () => {}, delete: async (k) => { deleted.push(k); } };
    const files = new Map([['index.html', { bytes: Buffer.from('x'), type: 'text/html', sha256: 'h' }]]);
    await upload(client, 'latex', { files }, new AbortController().signal);
    assert.equal(deleted.filter((k) => /sagebrush-agent-.*\.tgz$/.test(k)).length, MAX_PREVIOUS_RELEASES + 1, 'every stale tarball deleted');
    // (and they count toward the ordinary 6000: 6000 other objects and one tarball is over)
    globalThis.fetch = listing('latex', MAX_PREVIOUS_OBJECTS, 1);
    await assert.rejects(new R2(credentials, 'latex').list(), /exceeds 6000 objects/);
    // (the agents host's room for kept tarballs is unchanged)
    globalThis.fetch = listing('agents', MAX_PREVIOUS_OBJECTS, 1);
    assert.equal((await new R2(credentials, 'agents', undefined, undefined, { keepsReleases: true }).list()).length, MAX_PREVIOUS_OBJECTS + 1);
  } finally { globalThis.fetch = original; }
  const src = readFileSync(new URL('../../scripts/preview/publish.mjs', import.meta.url), 'utf8');
  assert.match(src, /new R2\(readCredentials\(\), name, remoteSignal, undefined, \{ keepsReleases: releases !== undefined \}\)/, 'the publisher gives the room only to the publish that keeps releases (the agents host)');
});

test('the publisher checks the agents host\'s releases, and only that host\'s', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../../scripts/preview/publish.mjs', import.meta.url), 'utf8');
  assert.match(src, /const releases = name === 'agents' \? agentsReleases\(join\(root, 'web\/agents\/release-sha256\.json'\)\) : undefined;/);
  assert.match(src, /await upload\(client, name, output, remoteSignal, releases\);/);
});

test("contentSha256: an object's SHA-256 from its bytes, at most 16 MiB, a refusal never read as a digest", async () => {
  const original = globalThis.fetch;
  const client = new R2({ accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) }, 'agents', undefined, { attemptMs: 2000, backoffMs: [1, 1] });
  let body = Buffer.from('tarball bytes'), status = 200;
  let encoding = null;
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.method, 'GET'); assert.equal(options.headers['accept-encoding'], 'identity');
    return new Response(status === 200 ? body : null, { status, headers: encoding ? { 'content-encoding': encoding } : {} });
  };
  try {
    assert.equal(await client.contentSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), createHash('sha256').update(body).digest('hex'));
    // (stored with a Content-Encoding: a download isn't these bytes, so no digest of it)
    encoding = 'gzip'; assert.equal(await client.contentSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), null);
    encoding = 'identity'; assert.equal(await client.contentSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), createHash('sha256').update(body).digest('hex'));
    encoding = null;
    body = Buffer.alloc(MAX_FILE_BYTES + 1);
    await assert.rejects(client.contentSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), /exceeds 16 MiB/);
    status = 404;
    assert.equal(await client.contentSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), null, 'gone: null, an answer');
    status = 403;
    await assert.rejects(client.contentSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), /HTTP 403/);
    await assert.rejects(client.contentSha256('other/x.tgz'), /outside/);
  } finally { globalThis.fetch = original; }
});

test("storedSha256: the object's signed digest, or null when absent or unsigned", async () => {
  const original = globalThis.fetch;
  const client = new R2({ accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) }, 'agents');
  let headers = { 'x-amz-meta-preview-sha256': 'd'.repeat(64) }, status = 200;
  globalThis.fetch = async (_url, options) => { assert.equal(options.method, 'HEAD'); return new Response(null, { headers, status }); };
  try {
    assert.equal(await client.storedSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), 'd'.repeat(64));
    headers = {}; assert.equal(await client.storedSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), null);
    status = 404; assert.equal(await client.storedSha256('agents/agents/sagebrush-agent-0.8.16.tgz'), null);
    await assert.rejects(client.storedSha256('other/x.tgz'), /outside/);
  } finally { globalThis.fetch = original; }
});

test('peer failure while an item is in HEAD prevents its successor PUT', async () => {
  const files = new Map(['fail.js', 'head.js', 'index.html'].map(path => [path, { bytes: Buffer.from('x'), type: MIME.js }]));
  let releaseHead, releaseFailure, startedHead;
  const headStarted = new Promise(resolve => { startedHead = resolve; });
  const heldHead = new Promise(resolve => { releaseHead = resolve; });
  const failNow = new Promise(resolve => { releaseFailure = resolve; });
  const puts = [];
  const client = {
    async list() { return ['latex/head.js', 'latex/stale.js']; },
    async matches() { startedHead(); await heldHead; return false; },
    async put(key) { puts.push(key); await failNow; throw new Error('peer failed'); },
    async delete() { assert.fail('no stale deletion after failure'); },
  };
  const result = upload(client, 'latex', { files }, new AbortController().signal);
  await headStarted; releaseFailure();
  await new Promise(resolve => setTimeout(resolve, 5)); // Failure reaches pool while HEAD stays held.
  releaseHead();
  await assert.rejects(result, /peer failed/);
  assert.deepEqual(puts, ['latex/fail.js']);
});

test('eight 16 MiB non-HTML buffers bound active transport input to 128 MiB', async () => {
  const files = new Map(Array.from({ length: UPLOAD_CONCURRENCY }, (_, i) => [`large${i}.bin`, { bytes: Buffer.alloc(MAX_FILE_BYTES), type: MIME.bin }]));
  let activeBytes = 0, peakBytes = 0;
  const client = {
    async list() { return []; },
    async put(key, bytes) {
      assert.equal(bytes, files.get(key.slice('latex/'.length)).bytes);
      activeBytes += bytes.length; peakBytes = Math.max(peakBytes, activeBytes);
      await new Promise(resolve => setTimeout(resolve, 5));
      activeBytes -= bytes.length;
    },
  };
  assert.deepEqual(await upload(client, 'latex', { files }, new AbortController().signal), { uploaded: 8, skipped: 0 });
  assert.equal(peakBytes, 128 * 1024 * 1024); assert.equal(activeBytes, 0);
});

test('phone preview notice preserves controls, opens metadata modal and dismisses for this session under CSP', { timeout: 120000 }, async () => {
  const geometry = await checkNoticeBrowser();
  assert.ok(geometry.controlsBottom <= geometry.top);
});
test("the site's page policy: connect-src exactly as stated, the agent pairing's loopback socket included", async () => {
  const { pagePolicy } = await import('../csp-policy.mts');
  assert.equal(/connect-src [^;]+/.exec(pagePolicy())[0], "connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:*");
});

// ---- a preview like production (William, Nov 12): production's caching, its service worker, its examples gallery
function cacheFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'preview-cache-'));
  const page = '<!doctype html><html><head><title>t</title></head><body>page</body></html>';
  for (const [p, body] of Object.entries({ 'index.html': page, 'agents/index.html': page, 'lib/core.pre.0123456789abcdef.json': '{}', 'version.json': '{}',
    'engine/latest.json': '{}', 'katex/katex.min.css': 'x', 'sagebrush-worker.js': 'w' })) {
    mkdirSync(join(dir, p, '..'), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  const csp = "default-src 'self'; script-src 'self'; connect-src 'self' https:; frame-ancestors 'self'";
  writeFileSync(join(dir, '_headers'), `/*\n  Cross-Origin-Opener-Policy: same-origin\n/sw.js\n  Cache-Control: no-cache\n/version.json\n  Cache-Control: no-store\n/lib/*\n  Cache-Control: public, max-age=31536000, immutable\n/engine/*\n  Access-Control-Allow-Origin: *\n/engine/latest.json\n  Cache-Control: max-age=60\n/index.html\n  Content-Security-Policy: ${csp}\n/agents/*\n  Content-Security-Policy: ${csp.replace("frame-ancestors 'self'", "frame-ancestors 'none'")}\n`);
  // (the build's service worker: its digest table as web/build.ts writes it, one line of JSON)
  const digests = { './': { sha256: '0'.repeat(64), size: page.length, headers: { 'Content-Type': MIME.html, 'Content-Security-Policy': csp } },
    'sagebrush-worker.js': { sha256: '1'.repeat(64), size: 1 } };
  writeFileSync(join(dir, 'sw.js'), `const VERSION = "v1";\nconst SHELL = ["./"];\nconst DIGESTS = ${JSON.stringify(digests)};\nself.addEventListener("fetch", () => {});\n`);
  return dir;
}
test("each file's Cache-Control is what the build's _headers gives production: exact rule, longest wildcard, else the default", () => {
  const dir = cacheFixture();
  try {
    const out = prepare(dir, 'ui.sagebrush.cloud', []);
    const cc = p => out.files.get(p).cacheControl;
    assert.equal(cc('sw.js'), 'no-cache');
    assert.equal(cc('version.json'), 'no-store');
    assert.equal(cc('lib/core.pre.0123456789abcdef.json'), 'public, max-age=31536000, immutable');
    assert.equal(cc('engine/latest.json'), 'max-age=60');
    for (const p of ['index.html', 'agents/index.html', 'katex/katex.min.css', 'sagebrush-worker.js', 'preview-config.js', '.preview/headers/index.html.json']) assert.equal(cc(p), DEFAULT_CACHE_CONTROL, p);
    assert.equal(DEFAULT_CACHE_CONTROL, WORKER_DEFAULT);
    // (a value that isn't plain directives is refused, never sent)
    writeFileSync(join(dir, '_headers'), '/x\n  Cache-Control: no-cache; Set-Cookie=a\n');
    assert.throws(() => prepare(dir, 'ui.sagebrush.cloud', []), /Cache-Control/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("the real service worker is published, its digests made true of the published pages; no-store mode is opt-in", () => {
  const dir = cacheFixture();
  try {
    const out = prepare(dir, 'ui.sagebrush.cloud', []);
    const sw = out.files.get('sw.js').bytes.toString();
    assert.match(sw, /self\.addEventListener\("fetch"/);
    assert.doesNotMatch(sw, /unregister/);
    const digests = JSON.parse(/\nconst DIGESTS = (\{.*\});\n/.exec(sw)[1]);
    const page = out.files.get('index.html');
    assert.match(page.bytes.toString(), /sb-preview-notice/);
    assert.equal(digests['./'].sha256, page.sha256);
    assert.equal(digests['./'].size, page.bytes.length);
    assert.equal(digests['./'].headers['Content-Security-Policy'], JSON.parse(out.files.get('.preview/headers/index.html.json').bytes).csp);
    assert.equal(digests['./'].headers['Content-Type'], MIME.html);
    // (an entry in the short form, no headers (web/sw-digests.mjs), is published as it is)
    assert.deepEqual(digests['sagebrush-worker.js'], { sha256: '1'.repeat(64), size: 1 });
    // (the debugging mode: every file no-store, and the worker that removes itself, as previews were before)
    const off = prepare(dir, 'ui.sagebrush.cloud', [], undefined, { noStore: true });
    assert.match(off.files.get('sw.js').bytes.toString(), /unregister/);
    assert.ok([...off.files.values()].every(f => f.cacheControl === NO_STORE));
    // (a build worker without its table is refused, not published half-true)
    writeFileSync(join(dir, 'sw.js'), 'self.addEventListener("fetch", () => {});\n');
    assert.throws(() => prepare(dir, 'ui.sagebrush.cloud', []), /DIGESTS/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("the Worker sends the object's Cache-Control, answers a matching If-None-Match with 304, and a republish with the new bytes", async () => {
  const objects = {};
  const store = { async get(key) {
    const o = objects[key];
    if (!o) return null;
    return { body: new Response(o.bytes).body, size: o.bytes.length, httpEtag: o.etag, customMetadata: o.meta, json: async () => JSON.parse(o.bytes) };
  } };
  const put = (key, text, etag, meta) => { objects[`ui/${key}`] = { bytes: Buffer.from(text), etag, meta }; };
  put('lib/a.json', 'v1', '"e1"', { 'preview-cache-control': 'public, max-age=31536000, immutable' });
  put('sw.js', 'sw1', '"s1"', { 'preview-cache-control': 'no-cache' });
  put('old.js', 'x', '"o"', undefined);
  put('bad.js', 'x', '"b"', { 'preview-cache-control': 'no-cache\r\nSet-Cookie: a=b' });
  const get = (path, headers = {}) => worker.fetch(new Request('https://ui.sagebrush.cloud' + path, { headers }), { PREVIEWS: store });
  let r = await get('/lib/a.json');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(r.headers.get('etag'), '"e1"');
  assert.equal(await r.text(), 'v1');
  assert.equal((await get('/sw.js')).headers.get('cache-control'), 'no-cache');
  assert.equal((await get('/old.js')).headers.get('cache-control'), WORKER_DEFAULT);
  assert.equal((await get('/bad.js')).headers.get('cache-control'), WORKER_DEFAULT);
  // (the browser's copy still current: 304, no body, its validators and policy headers kept)
  for (const tag of ['"s1"', 'W/"s1"', '"x", "s1"', '*']) {
    r = await get('/sw.js', { 'If-None-Match': tag });
    assert.equal(r.status, 304, tag);
    assert.equal(await r.text(), '');
    assert.equal(r.headers.get('etag'), '"s1"');
    assert.equal(r.headers.get('cache-control'), 'no-cache');
    assert.equal(r.headers.get('cross-origin-embedder-policy'), 'require-corp');
  }
  // (republished under the same name: the old ETag no longer matches, so the next revalidation gets the new build)
  put('sw.js', 'sw2', '"s2"', { 'preview-cache-control': 'no-cache' });
  r = await get('/sw.js', { 'If-None-Match': '"s1"' });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'sw2');
  assert.equal(r.headers.get('etag'), '"s2"');
});
test("the uploader signs each object's Cache-Control and re-uploads when it differs", async () => {
  const original = globalThis.fetch;
  const client = new R2({ accountId: '0'.repeat(32), accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) }, 'latex');
  const bytes = Buffer.from('same'), sha256 = createHash('sha256').update(bytes).digest('hex');
  const file = { bytes, sha256, type: MIME.js, cacheControl: 'no-cache' };
  let headers = { 'x-amz-meta-preview-sha256': sha256, 'content-length': '4', 'content-type': MIME.js, 'x-amz-meta-preview-cache-control': 'no-cache' };
  globalThis.fetch = async (_url, options) => {
    if (options.method === 'PUT') {
      assert.equal(options.headers['x-amz-meta-preview-cache-control'], 'no-cache');
      assert.match(options.headers.authorization, /SignedHeaders=[^,]*x-amz-meta-preview-cache-control/);
    }
    return new Response(null, { headers, status: 200 });
  };
  try {
    assert.equal(await client.matches('latex/a.js', file), true);
    headers['x-amz-meta-preview-cache-control'] = 'public, max-age=0, must-revalidate';
    assert.equal(await client.matches('latex/a.js', file), false);
    delete headers['x-amz-meta-preview-cache-control'];
    assert.equal(await client.matches('latex/a.js', file), false);
    await client.put('latex/a.js', bytes, MIME.js, 'no-cache');
  } finally { globalThis.fetch = original; }
});
test("the examples gallery is in a preview: built into the output with the site's policies for it, and publishable", { timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-examples-'));
  try {
    const page = '<!doctype html><html><head><title>t</title></head><body>page</body></html>';
    writeFileSync(join(dir, 'index.html'), page);
    writeFileSync(join(dir, '_headers'), "/index.html\n  Content-Security-Policy: default-src 'self'; frame-ancestors 'self'\n");
    execFileSync('bun', [join(import.meta.dirname, '..', '..', 'scripts', 'preview', 'examples.ts'), dir], { stdio: 'pipe' });
    const catalog = JSON.parse(execFileSync('cat', [join(dir, 'examples', 'index.json')], { encoding: 'utf8' }));
    assert.equal(catalog.format, 'sagebrush-examples');
    assert.ok(catalog.examples.length > 10);
    for (const kind of ['notebook', 'board', 'latex']) assert.ok(catalog.examples.some(e => e.kind === kind), kind);
    const out = prepare(dir, 'ui.sagebrush.cloud', []);
    assert.ok(out.files.has('examples/index.html'));
    assert.ok(out.files.has('.preview/headers/examples/index.html.json'));
    assert.match(JSON.parse(out.files.get('.preview/headers/examples/index.html.json').bytes).csp, /frame-ancestors 'self'/);
    // (production's: every page sandboxed, data only, but a LaTeX document's own, which frames its preview: web/csp.ts examplesRules)
    const cspOf = (f) => JSON.parse(out.files.get(`.preview/headers/${f}.json`).bytes).csp;
    const latex = catalog.examples.find(e => e.kind === 'latex').id, notebook = catalog.examples.find(e => e.kind === 'notebook').id;
    for (const f of ['examples/index.html', `examples/${notebook}/index.html`, `examples/${latex}/preview.html`]) assert.match(cspOf(f), /^sandbox allow-downloads; default-src 'none';/, f);
    assert.match(cspOf(`examples/${latex}/index.html`), /^default-src 'none';.*; frame-src 'self';/);
    assert.ok(Object.keys(Object.fromEntries(out.files)).filter(f => f.startsWith('.preview/headers/examples/')).every(f => !/script-src/.test(JSON.parse(out.files.get(f).bytes).csp)), 'no script-src on any examples page');
    // (every page as built, never given the preview's script, which its policy would refuse: no script but its JSON-LD;
    // each the sandboxed rule, or a LaTeX document's page the document rule)
    const { examplesPolicy, examplesDocumentPolicy, examplesFilePolicy } = await import('../csp-policy.mts');
    const pages = [...out.files.keys()].filter(f => /^examples\/.*\.html$/.test(f));
    assert.ok(pages.length > 20, `${pages.length} pages`);
    for (const f of pages) {
      const html = out.files.get(f).bytes.toString('utf8');
      assert.deepEqual([...html.matchAll(/<script\b[^>]*>/gi)].map(m => m[0]).filter(t => t !== '<script type="application/ld+json">'), [], f);
      assert.equal(html, readFileSync(join(dir, f), 'utf8'), `${f}: published as built`);
      assert.equal(cspOf(f), /^examples\/latex\/[^/]+\/index\.html$/.test(f) ? examplesDocumentPolicy() : examplesPolicy(), f);
    }
    // (its JSON and ZIPs, as the publisher types them and the Worker sends them: their own types, never HTML, nosniff,
    // and each the policy production's _headers gives it, sandboxed: the catalog's and a LaTeX document's exactly
    // examplesFilePolicy, a notebook's or board's its kind's gallery rule)
    const objects = {};
    for (const [f, file] of out.files) objects[`ui/${f}`] = file.bytes;
    const env = { PREVIEWS: { async get(key) { const b = objects[key]; return b ? { body: new Response(b).body, size: b.length, httpEtag: '"x"', json: async () => JSON.parse(b) } : null; } } };
    const built = [];
    for (const line of readFileSync(join(dir, '_headers'), 'utf8').split('\n')) {
      if (/^\//.test(line)) built.push([line.trim(), null]);
      else if (/^\s+Content-Security-Policy: /.test(line) && built.length) built.at(-1)[1] = line.replace(/^\s+Content-Security-Policy: /, '').trim();
    }
    const productionCsp = (f) => built.filter(([p, c]) => c && matchesRule(p, '/' + f)).map(([, c]) => c);
    const dataFiles = [...out.files.keys()].filter(f => /^examples\/.*\.(json|zip)$/.test(f));
    assert.ok(dataFiles.length > 60, `${dataFiles.length} JSON and ZIP files`);
    const sent = {};
    for (const f of dataFiles) {
      const type = f.endsWith('.json') ? 'application/json' : 'application/octet-stream';
      assert.equal(out.files.get(f)?.type, type, f);
      const r = await worker.fetch(new Request(`https://ui.sagebrush.cloud/${f}`), env);
      await r.arrayBuffer();
      assert.equal(r.status, 200, f);
      assert.equal(r.headers.get('content-type'), type, f);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', f);
      const want = productionCsp(f);
      assert.equal(want.length, 1, f);
      assert.equal(r.headers.get('content-security-policy'), want[0], f);
      sent[f] = r.headers.get('content-security-policy');
    }
    const zipName = latex.split('/')[1];
    for (const f of ['examples/index.json', `examples/${latex}/files.json`, `examples/${latex}/${zipName}.zip`]) assert.equal(sent[f], examplesFilePolicy(), f);
    const board = catalog.examples.find(e => e.kind === 'board').id;
    for (const id of [notebook, board]) for (const f of [`examples/${id}/files.json`, `examples/${id}/${id.split('/')[1]}.zip`]) assert.equal(sent[f], examplesPolicy(), f);
    // (and fails closed, as a page does: a gallery file whose policy is missing is never served with another)
    delete objects['ui/.preview/headers/examples/index.json.json'];
    assert.equal((await worker.fetch(new Request('https://ui.sagebrush.cloud/examples/index.json'), env)).status, 503);
    // (twice is refused: one rule for the gallery)
    assert.throws(() => execFileSync('bun', [join(import.meta.dirname, '..', '..', 'scripts', 'preview', 'examples.ts'), dir], { stdio: 'pipe' }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the publisher's R2 credential: the CoCalc project secret sagebrush-preview, a private regular file of this user's, three wanted KEY=value lines", () => {
  assert.equal(SECRET_PATH, '/var/run/secrets/cocalc/sagebrush-preview');
  const dir = mkdtempSync(join(tmpdir(), 'preview-cred-'));
  try {
    const acct = 'a'.repeat(32), key = 'B'.repeat(32), sec = 'c'.repeat(64), token = 'TOKENSECRET' + 'd'.repeat(29);
    const good = { accountId: acct, accessKeyId: key, secretAccessKey: sec };
    const text = (o = {}) => Object.entries({ token, access_key_id: key, secret_access_key: sec, s3_endpoint: `https://${acct}.r2.cloudflarestorage.com`, ...o })
      .filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
    const put = (name, body, mode) => { const p = join(dir, name); writeFileSync(p, body); chmodSync(p, mode); return p; };
    // (the secret's own shape: four lines, the token among them; a project secret's mode, 0400, and 0600)
    assert.deepEqual(readCredentials(put('ro', text(), 0o400)), good);
    assert.deepEqual(readCredentials(put('rw', text(), 0o600)), good);
    // (the token is dropped at parse time: not in the result, whatever else is there)
    assert.ok(!JSON.stringify(readCredentials(put('tok', text(), 0o400))).includes('TOKENSECRET'));
    // (quoted values, comments, blank lines, a trailing slash on the endpoint, no token at all: still the three)
    assert.deepEqual(parseCredentials(`# r2\n\naccess_key_id="${key}"\nsecret_access_key='${sec}'\ns3_endpoint=https://${acct}.r2.cloudflarestorage.com/\n`), good);
    // (readable by others, or by the group: refused, and no value in the message)
    for (const mode of [0o644, 0o440, 0o604]) {
      assert.throws(() => readCredentials(put(`m${mode.toString(8)}`, text(), mode)), (e) => /mode 0400 or 0600/.test(e.message) && !e.message.includes(sec));
    }
    // (a link, even to a good file; missing; a folder; too big)
    symlinkSync(put('target', text(), 0o400), join(dir, 'link'));
    assert.throws(() => readCredentials(join(dir, 'link')), /can't be opened \(ELOOP\)/);
    assert.throws(() => readCredentials(join(dir, 'none')), /can't be opened \(ENOENT\)/);
    mkdirSync(join(dir, 'folder'));
    assert.throws(() => readCredentials(join(dir, 'folder')), /regular file/);
    assert.throws(() => readCredentials(put('big', 'x'.repeat(16385), 0o400)), /at most 16 KiB/);
    // (each refusal names its rule, and never carries a value: not the secret, not the token, not the line)
    const clean = (re) => (e) => re.test(e.message) && !e.message.includes(sec) && !e.message.includes('TOKENSECRET') && !e.message.includes(key);
    for (const [name, body, re] of [
      ['json', JSON.stringify(good), /line 1 is not KEY=value/],
      ['junk', `token=${token}\n${sec}\n`, /line 2 is not KEY=value/],
      ['dup', text() + `access_key_id=${key}\n`, /gives access_key_id twice/],
      ['duptoken', text() + `token=${token}\n`, /gives token twice/],
      ['noid', text({ access_key_id: undefined }), /has no access_key_id/],
      ['nosecret', text({ secret_access_key: undefined }), /has no secret_access_key/],
      ['noendpoint', text({ s3_endpoint: undefined }), /has no s3_endpoint/],
      ['shortid', text({ access_key_id: 'B'.repeat(31) }), /access_key_id must be 32 hex/],
      ['shortsec', text({ secret_access_key: 'c'.repeat(63) }), /secret_access_key must be 64 hex/],
      ['http', text({ s3_endpoint: `http://${acct}.r2.cloudflarestorage.com` }), /s3_endpoint must be/],
      ['otherhost', text({ s3_endpoint: `https://${acct}.r2.cloudflarestorage.com.evil.test` }), /s3_endpoint must be/],
      ['upperacct', text({ s3_endpoint: `https://${'A'.repeat(32)}.r2.cloudflarestorage.com` }), /s3_endpoint must be/],
      ['path', text({ s3_endpoint: `https://${acct}.r2.cloudflarestorage.com/x` }), /s3_endpoint must be/],
    ]) assert.throws(() => readCredentials(put(name, body, 0o400)), clean(re), name);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
