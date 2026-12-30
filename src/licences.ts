// What `sagebrush --licenses` prints (src/cli.ts), and what the file beside the browser's worker holds (web/build.ts:
// sagebrush-licenses.txt): one text, so that the two can't differ.
export const LICENCES_HEAD = "Sagebrush is licensed under the MIT license or the Apache License 2.0, at your option; it also contains\nthe components below, each under its own license.\n\n";
export const licencesText = (files: [string, string][]): string => LICENCES_HEAD + files.map(([name, text]) => `==== ${name} ====\n\n${text.trim()}\n\n`).join("");
