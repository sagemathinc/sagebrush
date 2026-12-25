// My files' keys as the page suites use them (my-files.ts MyFilesKeys), as page source: one secret
// for the account, which this browser has or hasn't (`giveKey`, `dropKey`: kept in its localStorage, so in all its tabs and
// after a reload), and the drive's key file under it. With no key here, My files is locked.
// The page has `m` ({ CloudClient, VolumeSync, NeedsKeys, accountHash }) and `core`.
export const TEST_KEYS = `
const KEY_HERE = "test-my-files-key";
window.giveKey = (secret) => { localStorage.setItem(KEY_HERE, secret); return true; };
window.dropKey = () => { localStorage.removeItem(KEY_HERE); return true; };
// (\`before\`: awaited once the key is there, before anything is made)
window.testKeys = (account, core, before) => {
  const client = new m.CloudClient("");
  return {
    async open(own) {
      const secret = localStorage.getItem(KEY_HERE);
      if (secret === null) throw new m.NeedsKeys(own === null ? "setup" : "approve");
      client.account = await m.accountHash(account);
      await before?.();
      if (own === null) own = await client.claimOwnVolume(await m.VolumeSync.create(client, core, secret));
      return { vid: own, repo: await m.VolumeSync.open(client, core, own, secret) };
    },
    close() {},
  };
};`;
