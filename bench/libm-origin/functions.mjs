// What is fetched, how it is built, and which of our functions is compared with which published one.

const ARM = "4be260a5117480382690c6d8c300bc784e927d76"; // the commit of release v26.07
const arm = (file, sha256) => ({
  dir: "arm/" + (file.includes("/") ? "include" : ""), name: file.split("/").pop(), sha256,
  url: `https://raw.githubusercontent.com/ARM-software/optimized-routines/${ARM}/math/${file}`,
});
const bsd = (name, repo, commit, path, sha256) => ({
  dir: "bsd", name, sha256, url: `https://raw.githubusercontent.com/${repo}/${commit}/${path}`,
});
const sun = (name, sha256) => ({ dir: "sun", name, sha256, url: `https://www.netlib.org/fdlibm/${name}` }); // fdlibm 5.3
export const SOURCES = [
  arm("exp.c", "219b5f666c84864e80ef5ef33bc5453b4702ea74fc5cbf997c3dfacdcf5738cf"),
  arm("log.c", "10e3774a72279c75d3842bc651a9d81e8fe31f9717caac736a603170ed509530"),
  arm("pow.c", "4497df6d64e0043c04df2cb308ae2918922b0f53e10f133006fba4e9eb5e8fb7"),
  arm("pow_common.h", "367906e9face47b4ad4b3c08cae7d3d5b6737d9462881ce1a5fdbebd1f0e9325"),
  arm("exp2.c", "b0089576c20b38ca2b239e7987bf392eee3da6b48d9cd67d828bbbd32af1d750"),
  arm("powf.c", "5d782f7fa226131c2ad95a23544aedd7a9050608f917c03dcd4180904f560473"),
  arm("powf_common.h", "c0b3e084635220e2aeb015851da0e2b28d164411acad810f8f7d5120292245fb"),
  arm("expf.c", "bf34b67b817ad7382179afd8d52c2afc076965ee9aa01c9b6606a0f9b51a4996"),
  arm("exp_data.c", "a5e84677e7693c7d22195f86faac5fdc6f92bff7ea2e54c0e7888203a78ffc24"),
  arm("log_data.c", "327cf1819870930486eecb5491c68d5887a712b954e5ec82f3f70bfd9e46fdd3"),
  arm("pow_log_data.c", "d28818bd95355e6854766a3818a6ec0866f7afcef592fe1e836d05d3f465392e"),
  arm("powf_log2_data.c", "004528bbf2d4f6c6953d526b8c8274014bf96b4d4a71bcbfe74d56b360014a2c"),
  arm("exp2f_data.c", "b8974df5886979f7bdd0fd83b0b7453786b9f715d36e593174ab94f0f9438d71"),
  arm("math_err.c", "202a5f0b4983da16567bf707b8da02f9c1aa84bfaf1e9e2931009153b4a86676"),
  arm("math_errf.c", "2c5d68148296649b10743b2fec80bf4234fbb14e8d00a05a2dc0ba25930fedb8"),
  arm("math_config.h", "9a3ee029ba2b58444fafb51427bf0dc390d117f26115cd5a7033a5cc03042881"),
  arm("include/test_defs.h", "006c4acb9cb4dd604cd00c6a94004a52552d056a4bfca7f568566cbb9e83ad4d"),
  arm("include/test_sig.h", "48813d3c0d556a0c7993bd0682413eb4acb086ed6518b8a45e5450b03dfe62ca"),
  bsd("netbsd.c", "NetBSD/src", "9d35c7cce09481a0aaf91d2ebac74fd20d07e97e", "lib/libm/src/s_log1pf.c",
    "b24d3b020f8ce52f3ddd8416d4768f1d1128d43c6e010f78f79429a8ebda359b"),
  bsd("openbsd.c", "openbsd/src", "2f2c00629eff6a304ebffb255fc56f4fa7a1833b", "lib/libm/src/s_log1pf.c",
    "8f390399c189a14c4c24ad34e4ecec1c4160b06ea4193fa1566e3ea42fd9b463"),
  bsd("newlib.c", "cygwin/cygwin", "7a526cdc28a3c4acce98e8a99b06562452c90d07", "newlib/libm/common/sf_log1p.c",
    "342944ed2b4296bfa5e7f8dccf24333b898059708cd685050caf925d8be52868"),
  sun("s_log1p.c", "f72f255a022fad06c3fe222ad90f961ac5624958373a4fbdae9df3f344135373"),
  sun("s_expm1.c", "7b1daee13811866caee47e2f9b9b2deccdde3debd646d14db54b11a7938c9dc7"),
  sun("e_sinh.c", "9f6a04f80045a5c0a6d134fdb56d89e65e2a862cdc03fef40505194504ab10e8"),
  sun("e_cosh.c", "381b01b9244180a726bc6282125a31c049a9c12b553eaf758df7c674e7b6b816"),
  sun("s_tanh.c", "fcf39a7e30393ac4cae5c631c60b4fb4273f4461f3fce3af03713a2b1469f286"),
  sun("e_log10.c", "0d636f23e0e70430344cfb003aebce3317260e28c716bbfb8c0839117e533efc"),
  sun("fdlibm.h", "64113c472c2676499288bc35a821b0867916552930bc52c7445d2c50dddf0e71"),
];

// Every symbol of a build gets the build's name in front, so that the builds can stand in one program.
export const ARM_FILES = ["exp", "log", "pow", "exp2", "powf", "expf", "exp_data", "log_data", "pow_log_data",
  "powf_log2_data", "exp2f_data", "math_err", "math_errf"];
export const ARM_BUILDS = {
  fused: ["-O2", "-mfma"],
  plain: ["-O2"],
  nocontract: ["-O2", "-mfma", "-ffp-contract=off"],
};
// Sun's files, built the same three ways. They write to half a double through an int pointer, hence the first option, and
// their header doesn't know x86-64, hence the second. Their calls to exp and log go to Arm's of the same build.
export const SUN_FILES = ["s_log1p", "s_expm1", "e_sinh", "e_cosh", "s_tanh", "e_log10"];
export const SUN_FLAGS = ["-fno-strict-aliasing", "-D__LITTLE_ENDIAN", "-w"];
export const BSD_FLAGS = ["-O2"];

// The rows of the table.
//   ours  the name in ours.mjs      fn  the published function (check.c)
//   same  the build whose bits ours must have
//   mode  which arguments: "mix" (the default), "whole", "ends", "ties" or "edges" (see check.c)
//   ranges  for a function of one float32: the ranges [first bits, how many] that ours is written for
//   rust  needs the Rust compiler
const EXPF = [[0x00000000, 0x42b00000], [0x80000000, 0x42b00000]]; // |x| < 88
const LOG1PF = [[0x00000000, 1], [0x80000000, 0x3f800000]]; // -1 < x <= 0
export const ROWS = [
  { id: "exp", label: "`glibcExp`", file: "exp.c", fn: "exp", ours: "exp", same: "fused" },
  { id: "exp-kernel", label: "exp, kernels", file: "exp.c", fn: "exp", ours: "kernel-exp", same: "fused", rust: true },
  { id: "exp-relaxed", label: "exp, kernels with relaxed SIMD", file: "exp.c", fn: "exp", ours: "relaxed-exp", same: "fused", rust: true },
  { id: "exp-ties", label: "`glibcExp`, midway between two table entries", file: "exp.c", fn: "exp", ours: "exp", same: "fused", mode: "ties" },
  { id: "exp-kernel-ties", label: "exp, kernels, midway between two table entries", file: "exp.c", fn: "exp", ours: "kernel-exp", same: "fused", mode: "ties", rust: true },
  { id: "exp-relaxed-ties", label: "exp, kernels with relaxed SIMD, midway between two table entries", file: "exp.c", fn: "exp", ours: "relaxed-exp", same: "fused", mode: "ties", rust: true },
  { id: "log", label: "`glibcLog`", file: "log.c", fn: "log", ours: "log", same: "fused" },
  { id: "log-plain", label: "`glibcLog(x, false)`", file: "log.c", fn: "log", ours: "logplain", same: "plain" },
  { id: "log-kernel", label: "log, kernels", file: "log.c", fn: "log", ours: "kernel-log", same: "fused", rust: true },
  { id: "log-relaxed", label: "log, kernels with relaxed SIMD", file: "log.c", fn: "log", ours: "relaxed-log", same: "fused", rust: true },
  { id: "log-engine", label: "log, engine", file: "log.c", fn: "log", ours: "engine-log", same: "fused", rust: true },
  { id: "pow", label: "`glibcPow`", file: "pow.c", fn: "pow", ours: "pow", same: "fused" },
  { id: "pow-whole", label: "`glibcPow`, whole y from 2 to 16", file: "pow.c", fn: "pow", ours: "pow", same: "fused", mode: "whole" },
  { id: "pow-ends", label: "`glibcPow`, results near the ends of the range", file: "pow.c", fn: "pow", ours: "pow", same: "fused", mode: "ends" },
  { id: "pow-ties", label: "`glibcPow`, y log(x) midway between two entries of exp's table", file: "pow.c", fn: "pow", ours: "pow", same: "fused", mode: "ties" },
  { id: "pow-engine", label: "pow, engine", file: "pow.c", fn: "pow", ours: "engine-pow", same: "fused", rust: true },
  { id: "pow-engine-ends", label: "pow, engine, results near the ends of the range", file: "pow.c", fn: "pow", ours: "engine-pow", same: "fused", mode: "ends", rust: true },
  { id: "pow-engine-ties", label: "pow, engine, y log(x) midway between two entries of exp's table", file: "pow.c", fn: "pow", ours: "engine-pow", same: "fused", mode: "ties", rust: true },
  { id: "exp2", label: "`glibcExp2`", file: "exp2.c", fn: "exp2", ours: "exp2", same: "plain" },
  { id: "powf", label: "`glibcPowf`", file: "powf.c", fn: "powf", ours: "powf", same: "fused" },
  { id: "powf-edges", label: "`glibcPowf`, next to where a step takes another table entry or branch", file: "powf.c", fn: "powf", ours: "powf", same: "fused", mode: "edges" },
  { id: "expf", label: "`glibcExpf`, abs(x) < 88", file: "expf.c", fn: "expf", ours: "expf", same: "plain", ranges: EXPF, listed: [0x4202422f, 0xc27c65d9] },
  { id: "log1pf-netbsd", label: "`glibcLog1pf`, -1 < x <= 0", file: "NetBSD", fn: "netbsd_log1pf", ours: "log1pf", same: "plain", ranges: LOG1PF },
  { id: "log1pf-openbsd", label: "`glibcLog1pf`, -1 < x <= 0", file: "OpenBSD", fn: "openbsd_log1pf", ours: "log1pf", same: "plain", ranges: LOG1PF },
  { id: "log1pf-newlib", label: "`glibcLog1pf`, -1 < x <= 0", file: "newlib", fn: "newlib_log1pf", ours: "log1pf", same: "plain", ranges: LOG1PF },
  { id: "log1p", label: "`log1p`", file: "s_log1p.c", fn: "log1p", ours: "log1p", same: "fused" },
  { id: "log1p-kernel", label: "log1p, kernels", file: "s_log1p.c", fn: "log1p", ours: "kernel-log1p", same: "fused", rust: true },
  { id: "log1p-relaxed", label: "log1p, kernels with relaxed SIMD", file: "s_log1p.c", fn: "log1p", ours: "relaxed-log1p", same: "fused", rust: true },
  { id: "expm1", label: "`expm1`", file: "s_expm1.c", fn: "expm1", ours: "expm1", same: "fused" },
  { id: "sinh", label: "`sinh`", file: "e_sinh.c", fn: "sinh", ours: "sinh", same: "fused" },
  { id: "sinh-ties", label: "`sinh`, at the arguments of the exp row \"midway\"", file: "e_sinh.c", fn: "sinh", ours: "sinh", same: "fused", mode: "ties" },
  { id: "cosh", label: "`cosh`", file: "e_cosh.c", fn: "cosh", ours: "cosh", same: "fused" },
  { id: "cosh-ties", label: "`cosh`, at the arguments of the exp row \"midway\"", file: "e_cosh.c", fn: "cosh", ours: "cosh", same: "fused", mode: "ties" },
  { id: "tanh", label: "`tanh`", file: "s_tanh.c", fn: "tanh", ours: "tanh", same: "fused" },
  { id: "log10", label: "`log10`", file: "e_log10.c", fn: "log10", ours: "log10", same: "fused" },
];
