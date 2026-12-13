import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Conversion to ascii/repr/str happens before the nested spec is evaluated.
test("format conversions escape ASCII and precede nested specification evaluation", () => {
  const code = String.raw`
print("{!a}".format("é\u200b\U0001f600\ud800"))
print("{x!a}".format_map({"x": "é"}))
flag = False
class Value:
    def __repr__(self): return "after" if flag else "before"
    def __str__(self): return "AFTER" if flag else "BEFORE"
class Spec:
    def __format__(self, fmt):
        global flag
        flag = True
        return ""
def spec():
    global flag
    flag = True
    return ""
for conv in "rsa":
    flag = False
    print(("{0!" + conv + ":{1}}").format(Value(), Spec()))
    flag = False
    print(("{v!" + conv + ":{s}}").format_map({"v": Value(), "s": Spec()}))
flag = False
print(f"{Value()!a:{spec()}}")
flag = False
print(f"{Value()!r:{spec()}}")
flag = False
print(f"{Value()!s:{spec()}}")
class Bad:
    def __repr__(self): raise ValueError("convert first")
flag = False
try: print("{0!a:{1}}".format(Bad(), Spec()))
except ValueError as e: print(str(e), flag)
flag = False
try: print(f"{Bad()!a:{spec()}}")
except ValueError as e: print(str(e), flag)
`;
  const want = execFileSync("python3", ["-c", code], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
  assert.equal(got, want);
});
