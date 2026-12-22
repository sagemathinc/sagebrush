// One bounded pool, drained before a phase ends or an error is returned.
export const UPLOAD_CONCURRENCY = 8;
async function pool(items, operation, signal) {
  let cursor = 0, failure;
  const check = () => { if (failure) throw failure; signal.throwIfAborted(); };
  await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, items.length) }, async () => {
    while (!failure && cursor < items.length) {
      const item = items[cursor++];
      try { check(); await operation(item, check); }
      catch (error) { failure ??= error; }
    }
  }));
  if (failure) throw failure;
}

// A sagebrush-agent release tarball (web/build.ts copies the ones in web/agents into dist/agents/): once on the agents
// host (the publish given `releases`), kept there for good, never in the stale deletion, so a release something pins
// (the desktop app's) can't vanish because a later publish's tree lacked it. Any other preview deletes stale ones as
// before, so they never pile up there.
export const RELEASE_TARBALL = /^agents\/sagebrush-agent-(\d+\.\d+\.\d+)\.tgz$/;
// (the most a host keeps: its publish's listing, scripts/preview/r2.mjs, refuses more, so a publish that would leave more
//  on the host refuses before it writes, never stranding every later publish)
export const MAX_PREVIOUS_RELEASES = 1000;

// Before anything is written (releases: { sha256: version -> reviewed SHA-256, retired: versions not required }): each
// tarball in the build is a reviewed release with its reviewed bytes, and each reviewed release not retired is in the
// build or already on the host with those bytes: its signed preview-sha256, or, for an object stored without one (put
// there by hand), the SHA-256 of its bytes; a digest that is there and differs is a refusal, never read past.
export async function checkReleases(client, name, files, previous, { sha256, retired }, signal) {
  const wrong = [...files].filter(([path, file]) => { const v = RELEASE_TARBALL.exec(path)?.[1]; return v !== undefined && sha256.get(v) !== file.sha256; }).map(([path]) => path).sort();
  if (wrong.length) throw new Error(`Preview agents: not the reviewed sagebrush-agent release (web/agents/release-sha256.json): ${wrong.join(', ')}`);
  const absent = new Set();
  const wanted = [...sha256].filter(([v]) => !retired.has(v) && !files.has(`agents/sagebrush-agent-${v}.tgz`));
  await pool(wanted, async ([v, want], check) => {
    const key = `${name}/agents/sagebrush-agent-${v}.tgz`;
    if (!previous.has(key)) { absent.add(v); return; }
    const stored = await client.storedSha256(key, check);
    if (stored === want) return;
    if (stored !== null || await client.contentSha256(key, check) !== want) absent.add(v);
  }, signal);
  if (absent.size) throw new Error(`Preview agents: reviewed sagebrush-agent releases neither in this build nor on the host with their reviewed bytes: ${[...sha256.keys()].filter((v) => absent.has(v)).join(', ')} (put their tarballs in web/agents)`);
}

export async function upload(client, name, output, signal, releases) {
  const previous = new Set(await client.list());
  const entries = [...output.files];
  if (releases) {
    const kept = new Set([...previous].filter((key) => RELEASE_TARBALL.test(key.slice(name.length + 1))));
    for (const [path] of entries) if (RELEASE_TARBALL.test(path)) kept.add(`${name}/${path}`);
    if (kept.size > MAX_PREVIOUS_RELEASES) throw new Error(`Preview agents: this publish would keep ${kept.size} sagebrush-agent release tarballs on the host, over the ${MAX_PREVIOUS_RELEASES} its listing allows; nothing written`);
    await checkReleases(client, name, output.files, previous, releases, signal);
  }
  const keep = new Set(entries.map(([path]) => `${name}/${path}`));
  let uploaded = 0, skipped = 0;
  const put = async ([path, file], check) => {
    const key = `${name}/${path}`;
    // Compare the CURRENT object's metadata, not a last-success manifest: an
    // interrupted publish may have replaced this key since that manifest.
    const same = previous.has(key) && await client.matches(key, file, check);
    check(); // A peer can fail during HEAD: never start a successor PUT then.
    if (same) { skipped++; return; }
    await client.put(key, file.bytes, file.type, file.cacheControl, check);
    uploaded++;
  };
  // A full barrier keeps policies/assets ahead of all entry pages.
  await pool(entries.filter(([path]) => !path.endsWith('.html')), put, signal);
  await pool(entries.filter(([path]) => path.endsWith('.html')), put, signal);
  await pool([...previous].filter(key => !keep.has(key) && !(releases && RELEASE_TARBALL.test(key.slice(name.length + 1)))), key => client.delete(key), signal);
  signal.throwIfAborted();
  return { uploaded, skipped };
}
