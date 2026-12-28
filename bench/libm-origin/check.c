// Makes the arguments, and compares our results with the published functions' by their bits.
//   check gen FUNC COUNT SEED MODE > arguments
//   check cmp FUNC ARGUMENTS < our results
//   check sweep FUNC FIRST COUNT STEP < our results     (one float32, by its bits: FIRST, FIRST + STEP, ...)
// cmp and sweep print one line of JSON. NaN against NaN counts as equal, whatever its other bits.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef uint64_t u64;
typedef uint32_t u32;

// ---- the published functions, by build
#define BUILDS 3
static const char *build_names[BUILDS] = {"fused", "plain", "nocontract"};
#define DECLARE(b) \
  double b##_exp(double), b##_log(double), b##_exp2(double), b##_pow(double, double); \
  double b##_log1p(double), b##_expm1(double), b##___ieee754_sinh(double), b##___ieee754_cosh(double), b##_tanh(double), \
    b##___ieee754_log10(double); \
  float b##_expf(float), b##_powf(float, float);
DECLARE(fused) DECLARE(plain) DECLARE(nocontract)
float netbsd_log1pf(float), openbsd_log1pf(float), newlib_log1pf(float);
#define EACH(f) {fused_##f, plain_##f, nocontract_##f}
#define ONLY_PLAIN(f) {0, f, 0}
// exactly one of the four kinds is set
static const struct {
  const char *name;
  double (*d1[BUILDS])(double), (*d2[BUILDS])(double, double);
  float (*f1[BUILDS])(float), (*f2[BUILDS])(float, float);
} functions[] = {
  {"exp", .d1 = EACH(exp)}, {"log", .d1 = EACH(log)}, {"exp2", .d1 = EACH(exp2)}, {"pow", .d2 = EACH(pow)},
  {"log1p", .d1 = EACH(log1p)}, {"expm1", .d1 = EACH(expm1)}, {"tanh", .d1 = EACH(tanh)},
  {"sinh", .d1 = EACH(__ieee754_sinh)}, {"cosh", .d1 = EACH(__ieee754_cosh)}, {"log10", .d1 = EACH(__ieee754_log10)},
  {"expf", .f1 = EACH(expf)}, {"powf", .f2 = EACH(powf)},
  {"netbsd_log1pf", .f1 = ONLY_PLAIN(netbsd_log1pf)}, {"openbsd_log1pf", .f1 = ONLY_PLAIN(openbsd_log1pf)},
  {"newlib_log1pf", .f1 = ONLY_PLAIN(newlib_log1pf)},
};

static double d_of(u64 b) { double d; memcpy(&d, &b, 8); return d; }
static u64 b_of(double d) { u64 b; memcpy(&b, &d, 8); return b; }
static float f_of(u32 b) { float f; memcpy(&f, &b, 4); return f; }
static u32 w_of(float f) { u32 b; memcpy(&b, &f, 4); return b; }
static void fail(const char *why) { fprintf(stderr, "check: %s\n", why); exit(2); }

// ---- the arguments
static u64 s[4];
static u64 rotl(u64 x, int k) { return x << k | x >> (64 - k); }
static u64 rnd(void) { // xoshiro256**
  u64 r = rotl(s[1] * 5, 7) * 9, t = s[1] << 17;
  s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 45);
  return r;
}
static void seed(u64 z) { // splitmix64
  for (int i = 0; i < 4; i++) {
    u64 x = z += 0x9e3779b97f4a7c15ull;
    x = (x ^ x >> 30) * 0xbf58476d1ce4e5b9ull; x = (x ^ x >> 27) * 0x94d049bb133111ebull;
    s[i] = x ^ x >> 31;
  }
}
static double uniform(double a, double b) { return a + (b - a) * ((rnd() >> 11) * 0x1p-53); }
static double sign(void) { return rnd() & 1 ? 1 : -1; }
// 2^e times a random mantissa, a <= e < b
static double scaled(int a, int b) { int e = a + (int)(rnd() % (u64)(b - a)); return d_of((u64)(e + 1023) << 52 | rnd() >> 12); }
static double subnormal(void) { return d_of(rnd() >> (12 + rnd() % 52)); }
static double ldexp2(double x, int e) { return x * d_of((u64)(e + 1023) << 52); }
static double near(double c) { return d_of(b_of(c) + rnd() % 2001 - 1000); } // at most 1000 floats away

// tried first (for two arguments, each with each)
static const double special[] = {
  0, -0.0, 1, -1, 2, -2, 3, -3, 0.5, -0.5, 1.5, -1.5, 1. / 3, -1. / 3, 4, 8, 10, 15, 16, 17, 64, 100, 126, -126, 512, -512,
  928, -928, 1023, 1024, -1022, -1023, -1074, -1075, -1076, 1e10, -1e10, 1e300, -1e300, 1e-300, -1e-300, 0x1p-1022,
  -0x1p-1022, 0x0.fffffffffffffp-1022, 0x1p-1074, -0x1p-1074, 0x1.fffffffffffffp1023, -0x1.fffffffffffffp1023, 0x1p53,
  -0x1p53, 0x1.fffffffffffffp52, 0x1p52, 0x1p63, 0x1p64, 0x1p-54, 0x1p-55, 0x1p-65, 0x1p-66, -0x1p-54, -0x1p-65,
  0x1.62e42fefa39efp9, 0x1.62e42fefa39fp9, -0x1.6232bdd7abcd2p9, -0x1.74910d52d3051p9, -0x1.74910d52d3052p9, 0.9375,
  1.064697265625, 0x1.fffffffffffffp-1, 0x1.0000000000001p0, 0x1p-149, 0x1p-126, 0x1.fffffep127, 0x1p128, 88, -88, -103.97,
  -104, -149, -150, __builtin_inf(), -__builtin_inf(), __builtin_nan(""), -__builtin_nan("")};
#define SPECIAL (sizeof special / 8)
// then these: arguments where a version of ours, or a build without some of the fused multiply-adds, had other bits
static const struct { const char *name; u64 x, y; } listed[] = {
  {"pow", 0x3ff15649f003b498, 0x40b98fc853fd6c9e}, {"pow", 0x3fee706bc776de6d, 0x40cac2d35f684aac},
  {"pow", 0x3fef60f93be77703, 0x40e06c9e0af659b9}, {"pow", 0x3ff2b62ec5a0e5ef, 0xc0b07a459385ac96},
  {"log", 0x400f985ca7b87d7a}, {"log", 0x40011fd116e14eb2}, {"log", 0x40af1c941c720944}, {"log", 0x3ff8ff3c852a42bf},
  {"log", 0x3fe4201f37cecc1e}, {"log", 0x3fe3e09128429955}, {"log", 0x41e6e185a4075a5b},
  {"exp2", 0x408fedc7c5b592ac}, {"exp2", 0x3fecd505ae195090}, {"exp2", 0x4012abde06947900}, {"exp2", 0xbfa9b95fbe45c780},
  {"exp", 0x3ff086b9ae1f0e4e}, {"exp", 0x407f68e4d8479fdc}, {"exp", 0x4071e4a11d18a914}, {"exp", 0xc07ac4edf804925b},
  {"exp", 0xbfec551793b1a000}, {"exp", 0x3fffd7692d08362b}, {"exp", 0x400b5078007da3d8},
  {"powf", 0x3ff06c4ee0000000, 0x40a61b5b60000000}, {"powf", 0x3fef496c20000000, 0x40ac467600000000}, {"powf", 0x3ff07fc6c0000000, 0x4097b94ba0000000}, {"powf", 0x3fef42ef80000000, 0xc09b785520000000}, {"powf", 0x3ff097a3e0000000, 0x40a198fce0000000}, {"powf", 0x3fef5b8ec0000000, 0x40a51ce060000000}};
#define LISTED (sizeof listed / sizeof *listed)

// Where Sun's files branch, and the arguments whose reduction is a near thing: each with NEAR floats on both sides, and
// both signs. Returns whether there is an i-th.
#define NEAR 40
#define LN2 0x1.62e42fefa39efp-1
static int edge(const char *f, u64 i, double *x) {
  static const struct { const char *name; u64 bits; } branches[] = {
    {"log1p", 0x3fda827a00000000}, {"log1p", 0x3ff0000000000000}, {"log1p", 0x3e20000000000000}, {"log1p", 0x3c90000000000000},
    {"log1p", 0x3fd2bec300000000}, {"log1p", 0x3fd2bec400000000}, {"log1p", 0x4340000000000000}, {"log1p", 0x7fefffffffffffd0},
    {"expm1", 0x4043687a00000000}, {"expm1", 0x40862e4200000000}, {"expm1", 0x40862e42fefa39ef}, {"expm1", 0x3fd62e4300000000},
    {"expm1", 0x3ff0a2b200000000}, {"expm1", 0x3c90000000000000}, {"expm1", 0x3fdc5c85fdf473de}, // (ln2 - 0.25)
    {"sinh", 0x4036000000000000}, {"sinh", 0x3e30000000000000}, {"sinh", 0x3ff0000000000000}, {"sinh", 0x40862e4200000000},
    {"sinh", 0x408633ce00000000}, {"sinh", 0x408633ce8fb9f87d}, {"cosh", 0x3fd62e4300000000}, {"cosh", 0x3c80000000000000},
    {"cosh", 0x4036000000000000}, {"cosh", 0x40862e4200000000}, {"cosh", 0x408633ce00000000}, {"cosh", 0x408633ce8fb9f87d},
    {"tanh", 0x4036000000000000}, {"tanh", 0x3c80000000000000}, {"tanh", 0x3ff0000000000000}, {"log10", 0x0010000000000000},
    {"log10", 0x3ff0000000000000}, {"log10", 0x7fefffffffffffd0}, {"", 0x0000000000000030}, {"", 0x0010000000000000}};
  u64 n = sizeof branches / sizeof *branches, step = i % (2 * NEAR + 1), sgn = i / (2 * NEAR + 1) % 2, j = i / (2 * NEAR + 1) / 2;
  double at = 0;
  for (u64 b = 0; b < n; b++) if ((!*branches[b].name || !strcmp(branches[b].name, f)) && j-- == 0) { at = d_of(branches[b].bits); break; }
  if (at == 0) { // (j counts on after the branches)
    if (!strcmp(f, "log10")) { // powers of 2 and of 10
      if (j < 2098) at = j < 52 ? d_of(1ull << j) : d_of((j - 51) << 52);
      else { if ((j -= 2098) > 616) return 0; char t[16]; sprintf(t, "1e%d", (int)j - 308); at = strtod(t, 0); }
    } else if (!strcmp(f, "log1p")) { // 1 + x = 2^k, and 2^k sqrt(2)
      if (j >= 2 * 80) return 0;
      at = d_of((1023 + j / 2) << 52) * (j % 2 ? 0x1.6a09e667f3bcdp0 : 1) - 1;
      if (at == 0) at = 0.5;
    } else { // x/ln2 midway between whole numbers (tanh calls expm1 with 2x)
      if (j >= 1026) return 0;
      at = (j + 0.5) * LN2 / (!strcmp(f, "tanh") ? 2 : 1);
    }
  }
  u64 bits = b_of(at);
  *x = d_of((bits + step < NEAR ? 0 : bits + step - NEAR) | sgn << 63);
  return 1;
}
// arguments of exp midway between two entries of its table, i = 0, 1, ...: the float next to the middle, then its neighbours.
// They go to 745 in size, past the largest result and into the subnormal ones. sinh and cosh call exp with x/2 above 709.78,
// so there theirs are twice such an argument.
#define ENTRIES 137600
static double tie(u64 i, int half) {
  u64 j = i / 2 % ENTRIES;
  int twice = half && j >= 131000;
  double middle = ((double)(twice ? 65500 + j % 110 : j) + 0.5) * (LN2 / 128) * (twice ? 2 : 1);
  int64_t off = i / (2 * ENTRIES); // 0, 1, -1, 2, -2, ...
  return d_of(b_of(i % 2 ? -middle : middle) + (off % 2 ? off / 2 + 1 : -(off / 2)));
}

static double one_argument(const char *f) {
  int c = rnd() % 100;
  if (!strcmp(f, "log")) {
    static const double edges[] = {1, 0.9375, 1.064697265625, 0x1p-1022, 0x1.fffffffffff00p1023, 0.6875};
    if (c < 30) return d_of(rnd() >> 1);
    if (c < 50) return uniform(0.9, 1.1);
    if (c < 65) return uniform(0.25, 4);
    if (c < 75) return scaled(-60, 60);
    if (c < 85) return subnormal();
    if (c < 90) return near(edges[rnd() % 6]);
    if (c < 98) return uniform(0, 1e4);
    return d_of(rnd());
  }
  if (!strcmp(f, "log1p")) {
    if (c < 25) return uniform(-1, 0);
    if (c < 50) return uniform(-0.3, 0.42);
    if (c < 60) return uniform(0.4, 100);
    if (c < 80) return sign() * scaled(-60, 0);
    if (c < 90) return scaled(0, 1023);
    if (c < 95) return ldexp2(1 + sign() * scaled(-52, -19), rnd() % 60) - 1; // 1 + x near a power of 2
    if (c < 96) return sign() * subnormal();
    return d_of(rnd());
  }
  if (!strcmp(f, "log10")) {
    if (c < 30) return d_of(rnd() >> 1);
    if (c < 50) return uniform(0.9, 1.1);
    if (c < 65) return uniform(0, 10);
    if (c < 80) return uniform(0, 1e4);
    if (c < 90) return subnormal();
    if (c < 98) return scaled(-60, 60);
    return d_of(rnd());
  }
  if (!strcmp(f, "expm1") || !strcmp(f, "sinh") || !strcmp(f, "cosh") || !strcmp(f, "tanh")) {
    int m = !strcmp(f, "expm1");
    if (c < 25) return uniform(-1.1, 1.1);
    if (c < 45) return uniform(-23, 23);
    if (c < 60) return uniform(m ? -60 : -711, m ? 710 : 711);
    if (c < 65) return sign() * uniform(709, 711);
    if (c < 80) return sign() * scaled(-60, 10);
    if (c < 95) return uniform(-0.4, 0.4);
    if (c < 96) return sign() * subnormal();
    return d_of(rnd());
  }
  int two = !strcmp(f, "exp2");
  double low = two ? -1075.5 : -745.5, high = two ? 1024.5 : 710, small = two ? -1021 : -707;
  if (c < 35) return uniform(low, high);
  if (c < 55) return uniform(-2, 2);
  if (c < 65) return sign() * scaled(-60, 10);
  if (c < 75) return uniform(high - 3, high); // results near the largest double
  if (c < 90) return uniform(low, small); // subnormal results
  if (c < 95) return near(((int)(rnd() % 200001) - 100000 + 0.5) / 128 * (two ? 1 : 0x1.62e42fefa39efp-1)); // between two table entries
  if (c < 96) return sign() * subnormal();
  return d_of(rnd());
}
// x = 2^a .. 2^b, y so that x^y = e^(from .. to)
static void aim(int a, int b, double from, double to, double *x, double *y) {
  double t;
  do t = fused_log(*x = scaled(a, b)); while (t == 0);
  *y = uniform(from, to) / t;
}
static void two_doubles(double *x, double *y) {
  int c = rnd() % 100;
  if (c < 20) *x = scaled(-20, 20), *y = uniform(-20, 20);
  else if (c < 30) *x = uniform(0.9, 1.1), *y = uniform(-7000, 7000);
  else if (c < 36) *x = near(1), *y = sign() * scaled(45, 64);
  else if (c < 50) *x = sign() * scaled(-60, 60), *y = 2 + rnd() % 15;
  else if (c < 56) *x = sign() * uniform(0, 100), *y = (int)(rnd() % 81) - 40;
  else if (c < 62) *x = scaled(-300, 300), *y = ((int)(rnd() % 41) - 20) * 0.5;
  else if (c < 74) aim(-200, 200, -745.2, -708, x, y); // subnormal results
  else if (c < 82) aim(-200, 200, 706, 709.9, x, y); // near the largest double
  else if (c < 88) *x = subnormal(), *y = uniform(-1.1, 1.1);
  else if (c < 92) *x = scaled(-1022, 1023), *y = uniform(-1, 1);
  else if (c < 94) *x = scaled(-1000, 1000), *y = sign() * scaled(-80, -50);
  else *x = d_of(rnd()), *y = d_of(rnd());
}
static void two_floats(float *x, float *y) {
  int c = rnd() % 100; double a, b;
  if (c < 25) *x = scaled(-20, 20), *y = uniform(-7, 7);
  else if (c < 35) *x = uniform(0.9, 1.1), *y = uniform(-900, 900);
  else if (c < 41) *x = f_of(0x3f800000 + rnd() % 2001 - 1000), *y = sign() * scaled(18, 33);
  else if (c < 53) *x = sign() * uniform(0, 100), *y = (int)(rnd() % 41) - 20;
  else if (c < 68) aim(-60, 60, -104.5, -87, &a, &b), *x = a, *y = b;
  else if (c < 78) aim(-60, 60, 87, 88.8, &a, &b), *x = a, *y = b;
  else if (c < 86) *x = f_of(rnd() >> (41 + rnd() % 22)), *y = uniform(-1.1, 1.1);
  else *x = f_of(rnd()), *y = f_of(rnd());
}
// y log(x) midway between two entries of exp's table, up to 745 in size: y is the float next to that, or up to 3 away
static void tie_pow(double *x, double *y) {
  double t;
  do t = fused_log(*x = rnd() % 4 ? scaled(-3, 3) : scaled(-1022, 1023)); while (t == 0);
  *y = sign() * ((double)(rnd() % ENTRIES) + 0.5) * (LN2 / 128) / t;
  *y = d_of(b_of(*y) + rnd() % 7 - 3);
}
// powf where a version with some other steps would be found out: x next to where the table entry of log2 changes, or y log2(x)
// next to the middle between two entries of 2^x's table, or next to where the ends of the range are told apart
static void edges_powf(float *x, float *y) {
  static const double ends[] = {-151, -150, -149, -126, -125.9, 125.9, 126, 128, 0x1.fffffffa3aae2p+6, 151};
  int c = rnd() % 3;
  double t;
  do {
    *x = c == 0 || rnd() % 4 == 0 ? f_of(0x3f330000 + (rnd() % 17 << 19) + rnd() % 9 - 4 + (rnd() % 3 ? 0 : (rnd() % 201 - 100) << 23))
      : rnd() % 2 ? scaled(-1, 1) : scaled(-126, 127);
    t = fused_log(*x) / LN2;
  } while (t == 0);
  double to = c == 0 ? uniform(-151, 129) : c == 1 ? ((int)(rnd() % 8960) - 4800 + 0.5) / 32 : ends[rnd() % 10];
  *y = to / t;
  *y = f_of(w_of(*y) + rnd() % 5 - 2);
}
static void generate(const char *f, int two, int single, u64 count, u64 sd, const char *mode) {
  u64 first = strcmp(mode, "mix") || sd != 1 ? 0 : two ? SPECIAL * SPECIAL : SPECIAL, l = first ? 0 : LISTED;
  static const char *sun[] = {"log1p", "expm1", "sinh", "cosh", "tanh", "log10"};
  int edges = 0;
  for (int j = 0; j < 6; j++) edges |= first && !strcmp(f, sun[j]);
  seed(sd);
  for (u64 i = 0; i < count; i++) {
    double x = 0, y = 0; float a, b; int taken = 0;
    while (i >= first && l < LISTED && strcmp(listed[l].name, f)) l++;
    if (!strcmp(mode, "whole")) x = sign() * (rnd() % 4 ? scaled(-80, 80) : uniform(0.5, 2)), y = 2 + rnd() % 15;
    else if (!strcmp(mode, "ends")) { if (rnd() & 1) aim(-1, 1, 600, 709, &x, &y); else aim(-1, 1, -707, -600, &x, &y); }
    else if (!strcmp(mode, "ties")) { if (two) tie_pow(&x, &y); else x = tie(i + (sd - 1) * 10000000, !strcmp(f, "sinh") || !strcmp(f, "cosh")); }
    else if (i < first) x = special[two ? i / SPECIAL : i], y = special[i % SPECIAL];
    else if (l < LISTED) x = d_of(listed[l].x), y = d_of(listed[l].y), l++, taken = 1;
    else if (edges && (edges = edge(f, i - first, &x))) ;
    else if (two && !single) two_doubles(&x, &y);
    else if (!two) x = one_argument(f);
    a = x, b = y;
    if (!strcmp(mode, "edges")) edges_powf(&a, &b); else if (two && single && i >= first && !taken) two_floats(&a, &b);
    if (single) fwrite(&a, 4, 1, stdout); else fwrite(&x, 8, 1, stdout);
    if (two) { if (single) fwrite(&b, 4, 1, stdout); else fwrite(&y, 8, 1, stdout); }
  }
  if (fflush(stdout)) fail("cannot write the arguments");
}

// ---- the comparison
#define EXAMPLES 3
static u64 total, nans, differ[BUILDS];
static char examples[BUILDS][EXAMPLES][128];
static void note(int b, const char *text) { if (differ[b]++ < EXAMPLES) strcpy(examples[b][differ[b] - 1], text); }
static void count_float(int b, u32 theirs, u32 ours, u32 x, u32 y, int two) {
  if (theirs == ours || ((theirs << 1) > 0xff000000 && (ours << 1) > 0xff000000)) return;
  char t[128]; int n = sprintf(t, "%08x", x);
  if (two) n += sprintf(t + n, ", %08x", y);
  sprintf(t + n, ": published %08x, ours %08x", theirs, ours); note(b, t);
}
static void count_double(int b, u64 theirs, u64 ours, u64 x, u64 y, int two) {
  const u64 inf2 = 0xffe0000000000000ull;
  if (theirs == ours || (theirs << 1 > inf2 && ours << 1 > inf2)) return;
  char t[128]; int n = sprintf(t, "%016lx", x);
  if (two) n += sprintf(t + n, ", %016lx", y);
  sprintf(t + n, ": published %016lx, ours %016lx", theirs, ours); note(b, t);
}
static void report(void) {
  if (fgetc(stdin) != EOF) fail("more results than arguments");
  printf("{\"count\":%lu,\"nans\":%lu", total, nans);
  for (int b = 0; b < BUILDS; b++) {
    printf(",\"%s\":{\"differ\":%lu,\"examples\":[", build_names[b], differ[b]);
    for (u64 i = 0; i < differ[b] && i < EXAMPLES; i++) printf("%s\"%s\"", i ? "," : "", examples[b][i]);
    printf("]}");
  }
  puts("}");
}

int main(int argc, char **argv) {
  if (argc < 4) fail("which function?");
  u64 k = 0, functions_n = sizeof functions / sizeof *functions;
  while (k < functions_n && strcmp(functions[k].name, argv[2])) k++;
  if (k == functions_n) fail("unknown function");
  int two = functions[k].d2[1] || functions[k].f2[1], single = functions[k].f1[1] || functions[k].f2[1];
  if (!strcmp(argv[1], "gen") && argc == 6) {
    generate(argv[2], two, single, strtoull(argv[3], 0, 0), strtoull(argv[4], 0, 0), argv[5]);
  } else if (!strcmp(argv[1], "cmp")) {
    FILE *args = fopen(argv[3], "rb");
    if (!args) fail("no arguments");
    size_t size = single ? 4 : 8;
    for (unsigned char a[16]; fread(a, size, 1 + two, args) == (size_t)(1 + two); total++) {
      unsigned char r[8];
      if (fread(r, size, 1, stdin) != 1) fail("too few results");
      if (single) {
        float x, y = 0, o; memcpy(&x, a, 4); if (two) memcpy(&y, a + 4, 4); memcpy(&o, r, 4);
        nans += o != o;
        for (int b = 0; b < BUILDS; b++) if (two ? !!functions[k].f2[b] : !!functions[k].f1[b])
          count_float(b, w_of(two ? functions[k].f2[b](x, y) : functions[k].f1[b](x)), w_of(o), w_of(x), w_of(y), two);
      } else {
        double x, y = 0, o; memcpy(&x, a, 8); if (two) memcpy(&y, a + 8, 8); memcpy(&o, r, 8);
        nans += o != o;
        for (int b = 0; b < BUILDS; b++) if (two ? !!functions[k].d2[b] : !!functions[k].d1[b])
          count_double(b, b_of(two ? functions[k].d2[b](x, y) : functions[k].d1[b](x)), b_of(o), b_of(x), b_of(y), two);
      }
    }
    report();
  } else if (!strcmp(argv[1], "sweep") && argc == 6 && functions[k].f1[1]) {
    u32 x = strtoul(argv[3], 0, 0), step = strtoul(argv[5], 0, 0);
    u64 count = strtoull(argv[4], 0, 0);
    for (float o; total < count; total++, x += step) {
      if (fread(&o, 4, 1, stdin) != 1) fail("too few results");
      nans += o != o;
      for (int b = 0; b < BUILDS; b++) if (functions[k].f1[b]) count_float(b, w_of(functions[k].f1[b](f_of(x))), w_of(o), x, 0, 0);
    }
    report();
  } else fail("what to do?");
  return 0;
}
