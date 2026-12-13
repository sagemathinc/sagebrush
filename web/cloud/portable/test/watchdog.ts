// Tests only: a test's child server exits when the test that started it is gone (no orphans after a failed test).
export function exitWithParent(): void {
  const parent = process.ppid;
  setInterval(() => {
    if (process.ppid !== parent) process.exit(0);
  }, 500).unref();
}
