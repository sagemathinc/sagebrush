// File → Open file's Notebooks filter on a phone (web/index.html, the dialog plugin's open; the desktop app's own dialog,
// app/src-tauri/src/disk.rs file_open_dialog, lists the same extensions): every extension File → Import accepts but a
// replay bundle, R in both cases. iOS turns each extension into a type of its own, so the list filters there. Android's
// picker filters on MIME types only: the plugin maps each extension through Android's MIME table and drops the ones it
// doesn't know (.ipynb, .sage, .m, .R and .r all), and a provider types most of these files application/octet-stream
// anyway. So on Android no filter: every file, which fromFile (web/notebook/ipynb.js) reads by its name.
export const OPEN_EXTENSIONS = ["ipynb", "sage", "py", "m", "mag", "R", "r"];

export const phoneOpenFilters = (ua: string = globalThis.navigator?.userAgent ?? "") =>
  /android/i.test(ua) ? [] : [{ name: "Notebooks", extensions: OPEN_EXTENSIONS }];
