// FLINT 3.6 LP64 public ABI, for linking directly to the binary wheel.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef long fmpz_t[1];
extern const char *const __gmp_version;
extern const char flint_version[];
extern void fmpz_init(fmpz_t), fmpz_clear(fmpz_t), flint_free(void *);
extern int fmpz_set_str(fmpz_t, const char *, int);
extern char *fmpz_get_str(char *, int, const fmpz_t);
extern void fmpz_set_si(fmpz_t, long);
extern long fmpz_get_si(const fmpz_t);
extern void fmpz_mul(fmpz_t, const fmpz_t, const fmpz_t);
extern void fmpz_add(fmpz_t, const fmpz_t, const fmpz_t);
extern void fmpz_sub(fmpz_t, const fmpz_t, const fmpz_t);
extern void fmpz_tdiv_qr(fmpz_t, fmpz_t, const fmpz_t, const fmpz_t);

static double now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec + 1e-9 * t.tv_nsec;
}

#define TIME(stmt) do { \
    stmt; \
    for (int i = 0; batch && i < 3; i++) { \
        double t = now(), elapsed; \
        long n = 0; \
        do { \
            for (int j = 0; j < batch; j++) { stmt; } \
            n += batch; \
            elapsed = now() - t; \
        } while (elapsed < 0.3); \
        double ns = elapsed * 1e9 / n; \
        if (ns < best) best = ns; \
    } \
} while (0)

int main(void) {
    fprintf(stderr, "FLINT %s GMP %s\n", flint_version, __gmp_version);
    char op[8], *s, *t;
    int batch;
    while (scanf("%7s %d %ms %ms", op, &batch, &s, &t) == 4) {
        fmpz_t a, b, x, y;
        fmpz_init(a); fmpz_init(b); fmpz_init(x); fmpz_init(y);
        if (fmpz_set_str(a, s, 16) || fmpz_set_str(b, t, 16)) return 1;
        free(s); free(t);
        double best = 1e30;
        if (!strcmp(op, "add")) TIME(fmpz_add(x, a, b));
        else if (!strcmp(op, "sub")) TIME(fmpz_sub(x, a, b));
        else if (!strcmp(op, "mul")) TIME(fmpz_mul(x, a, b));
        else if (!strcmp(op, "sqr")) TIME(fmpz_mul(x, a, a));
        else if (!strcmp(op, "div")) TIME(fmpz_tdiv_qr(x, y, a, b));
        else if (!strcmp(op, "word")) {
            long u = fmpz_get_si(a), v = fmpz_get_si(b), z;
            TIME({ fmpz_set_si(a, u); fmpz_set_si(b, v); fmpz_mul(x, a, b); z = fmpz_get_si(x); });
            fmpz_set_si(x, z);
        } else return 1;
        s = fmpz_get_str(NULL, 16, x); t = fmpz_get_str(NULL, 16, y);
        printf("%.4f\t%s\t%s\n", best, s, t);
        flint_free(s); flint_free(t);
        fmpz_clear(a); fmpz_clear(b); fmpz_clear(x); fmpz_clear(y);
    }
    return 0;
}
