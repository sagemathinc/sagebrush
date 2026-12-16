/* FLINT (built from its release tarball) as a black-box reference: fmpz_mul of two n-bit integers and of one with
 * itself, and GMP's mpz_mul for the same operands, per op the min over 3 runs of a loop of at least 0.3 s.
 * Usage: flint_mul [bits ...]   (default: 2^k and 1.25, 1.5, 1.75 x 2^k for k = 17..22, then 2^23) */
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <gmp.h>
#include <flint/flint.h>
#include <flint/fmpz.h>

static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + 1e-9 * t.tv_nsec; }
#define PER_OP(best, stmt) do { stmt; best = 1e30; for (int r = 0; r < 3; r++) { double t0 = now(); long n = 0; \
    while (now() - t0 < 0.3) { stmt; n++; } double v = (now() - t0) / n; if (v < best) best = v; } } while (0)

int main(int argc, char **argv) {
    long sizes[64]; int ns = 0;
    if (argc > 1) for (int i = 1; i < argc; i++) sizes[ns++] = atol(argv[i]);
    else { for (int k = 17; k < 23; k++) for (int q = 4; q <= 7; q++) sizes[ns++] = (1L << k) / 4 * q; sizes[ns++] = 1L << 23; }
    printf("# FLINT %s, GMP %s\n", FLINT_VERSION, gmp_version);
    printf("bits\top\tflint_ms\tgmpc_ms\n");
    gmp_randstate_t st; gmp_randinit_default(st); gmp_randseed_ui(st, 1);
    mpz_t a, b, z, w; mpz_inits(a, b, z, w, NULL);
    fmpz_t fa, fb, fz; fmpz_init(fa); fmpz_init(fb); fmpz_init(fz);
    for (int i = 0; i < ns; i++) {
        long bits = sizes[i];
        mpz_urandomb(a, st, bits); mpz_setbit(a, bits - 1);
        mpz_urandomb(b, st, bits); mpz_setbit(b, bits - 1);
        fmpz_set_mpz(fa, a); fmpz_set_mpz(fb, b);
        fmpz_mul(fz, fa, fb); mpz_mul(z, a, b); fmpz_get_mpz(w, fz);
        if (mpz_cmp(z, w) != 0) { fprintf(stderr, "mismatch at %ld bits\n", bits); return 1; }
        fmpz_mul(fz, fa, fa); mpz_mul(z, a, a); fmpz_get_mpz(w, fz);
        if (mpz_cmp(z, w) != 0) { fprintf(stderr, "sqr mismatch at %ld bits\n", bits); return 1; }
        double f, g;
        PER_OP(f, fmpz_mul(fz, fa, fb)); PER_OP(g, mpz_mul(z, a, b));
        printf("%ld\tmul\t%.4f\t%.4f\n", bits, f * 1e3, g * 1e3);
        PER_OP(f, fmpz_mul(fz, fa, fa)); PER_OP(g, mpz_mul(z, a, a));
        printf("%ld\tsqr\t%.4f\t%.4f\n", bits, f * 1e3, g * 1e3);
        fflush(stdout);
    }
    return 0;
}
