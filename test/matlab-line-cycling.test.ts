import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The axes' LineStyleCyclingMethod (#8913, #12759): how the line styles and colors of LineStyleOrder and ColorOrder
// advance. Expected values are the axes page's rules applied by hand.

const CLI = join(__dirname, "..", "src", "cli.js");

const SHOW = `function show(h)
  s = '';
  for k = 1:numel(h), c = find(ismember([1 0 0; 0 1 0; 0 0 1], h(k).Color, 'rows')); s = [s sprintf('%d%s ', c, h(k).LineStyle)]; end
  disp(['@' strtrim(s)])
end`;

function run(code: string): string[] {
  return execFileSync(process.execPath, [CLI, "--matlab", "-c", `${code}\n${SHOW}`], { encoding: "utf8" })
    .split("\n").filter(l => l.startsWith("@")).map(l => l.slice(1));
}

test("LineStyleCyclingMethod before, after and with the colors, set before or after plotting", () => {
  assert.deepEqual(run(`
ax = axes; ax.ColorOrder = eye(3); disp(['@' ax.LineStyleCyclingMethod]); hold on
h = plot((1:3)', magic(3));
ax.LineStyleOrder = {'-', '--'}; show(h)
ax.LineStyleCyclingMethod = 'beforecolor'; show(h)
ax.LineStyleCyclingMethod = 'withcolor'; show(h)
h = [h; plot((1:3)', magic(3) + 1)]; show(h)
ax.LineStyleCyclingMethod = 'aftercolor'; show(h)
ax.LineStyleCyclingMethod = 'beforecolor'; ax.LineStyleOrder = {'-', '--', ':'}; show(h)
disp(['@' num2str(ax.ColorOrderIndex)])
h = plot(1:3, 1:3, 1:3, 2:4); show(h)`), [
    "aftercolor", "1- 2- 3-", "1- 1-- 2-", "1- 2-- 3-", "1- 2-- 3- 1-- 2- 3--", "1- 2- 3- 1-- 2-- 3--",
    "1- 1-- 1: 2- 2-- 2:", "3", "3- 3--"]);
});

test("a color or style given on a line stays; an unknown method is an error", () => {
  assert.deepEqual(run(`
ax = axes; ax.ColorOrder = eye(3); hold on
h = [plot(1:3, 'b'); plot(1:3, ':')];
ax.LineStyleOrder = {'-', '--'}; ax.LineStyleCyclingMethod = 'beforecolor'; show(h)
try, ax.LineStyleCyclingMethod = 'never'; catch e, disp(['@' e.message]); end`), [
    "3- 1:", "LineStyleCyclingMethod must be 'aftercolor', 'beforecolor' or 'withcolor'."]);
});
