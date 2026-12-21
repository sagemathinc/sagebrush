/* Sagebrush glue for the traversal and array conventions of SciPy 1.18.1 spatial/_qhull.pyx and qhull_misc.c, adapted to the
 * reentrant Qhull API and a per-call Wasm instance. See NOTICE.md.
 * No files, callbacks into Python or persistent pointers. */
#include "libqhull_r/qhull_ra.h"
#include <stdint.h>
#include <stdarg.h>

__attribute__((import_module("env"), import_name("poll_stop"))) void poll_stop(void);
__attribute__((import_module("env"), import_name("emit"))) void emit(int is_double, const void *data, int count);
__attribute__((import_module("env"), import_name("diagnostic"))) void diagnostic(int code, const char *data, int count);

void qh_exit(int code) { failure(code); }
void qh_free(void *ptr) { free(ptr); }
void *qh_malloc(size_t size) {
    poll_stop();
    void *p = malloc(size);
    if (!p) failure(qh_ERRmem);
    return p;
}

/* The Linux SciPy wheel uses a left-first merge sort. Qhull's merge
 * comparators return -1 in BOTH directions for equal keys, so even
 * switching to another stable sort can change which facet survives.
 * Match the comparison direction and split, within the Wasm budget. */
typedef int (*Compare)(const void *, const void *);
static void merge_sort(char *base, size_t n, size_t width, Compare cmp, char *tmp) {
    if (n < 2) return;
    size_t mid = n / 2;
    merge_sort(base, mid, width, cmp, tmp);
    merge_sort(base + mid * width, n - mid, width, cmp, tmp);
    size_t i = 0, j = mid, k = 0;
    while (i < mid && j < n) {
        size_t next = cmp(base + i * width, base + j * width) <= 0 ? i++ : j++;
        memcpy(tmp + k++ * width, base + next * width, width);
    }
    if (i < mid) {
        memcpy(tmp + k * width, base + i * width, (mid - i) * width);
        k += mid - i;
    }
    memcpy(base, tmp, k * width);
}

void spatial_qsort(void *base, size_t n, size_t width, Compare cmp) {
    if (n < 2) return;
    if (n > SIZE_MAX / width) failure(qh_ERRmem);
    char *tmp = qh_malloc(n * width);
    merge_sort(base, n, width, cmp, tmp);
    free(tmp);
}

void qh_fprintf_stderr(int code, const char *fmt, ...) { failure(code); }
void qh_fprintf(qhT *qh, FILE *file, int code, const char *fmt, ...) {
    if (code >= 6000 && code < 7000) {
        va_list args;
        va_start(args, fmt);
        char *s = NULL;
        int n = vasprintf(&s, fmt, args);
        va_end(args);
        if (n < 0) failure(qh_ERRmem);
        diagnostic(code, s, n);
        free(s);
    }
}

/* An append-only vector for variable-length results. The maximum is
 * wasm32's addressable range; allocation is bounded by the imported memory. */
typedef struct { int *a; size_t n, cap; } Ints;
static void push(Ints *v, int value) {
    if (v->n == v->cap) {
        if (v->cap > SIZE_MAX / sizeof(int) / 2) failure(qh_ERRmem);
        v->cap = v->cap ? v->cap * 2 : 16;
        v->a = realloc(v->a, sizeof(int) * v->cap);
        if (!v->a) failure(qh_ERRmem);
    }
    v->a[v->n++] = value;
}
static void send(Ints v) { emit(0, v.a, v.n); }
static void *matrix(int rows, int cols, size_t size) {
    void *p = calloc(rows, cols * size);
    if (!p && rows) failure(qh_ERRmem);
    return p;
}

static void hull(qhT *qh, char mode) {
    facetT *facet;
    vertexT *vertex, **vertexp;
    int d = qh->hull_dim, n = 0;
    int *ids = matrix(qh->facet_id, 1, sizeof(int));
    int dual = mode == 'H', del = mode == 'd';
    FORALLfacets {
        ids[facet->id] = del && facet->upperdelaunay != qh->UPPERdelaunay ? -1 : n++;
    }
    Ints facets = {0}, neighbors = {0}, coplanar = {0}, good = {0};
    double *eq = matrix(n, d+1, sizeof(double));
    FORALLfacets {
        int id = ids[facet->id];
        if (id < 0) continue;
        poll_stop();
        double *row = eq + id * (d+1);
        memcpy(row, facet->normal, d * sizeof(double));
        row[d] = facet->offset;
        if (dual) {
            push(&facets, qh_setsize(qh, facet->vertices));
            FOREACHvertex_(facet->vertices)
                push(&facets, qh_pointid(qh, vertex->point));
            continue;
        }
        if (qh_setsize(qh, facet->vertices) != d || qh_setsize(qh, facet->neighbors) != d)
            failure(qh_ERRqhull);
        for (int i = 0; i < d; i++) {
            int j = del && d == 3 && facet->toporient == qh_ORIENTclock && i < 2 ? i^1 : i;
            vertex = SETelemt_(facet->vertices, j, vertexT);
            push(&facets, qh_pointid(qh, vertex->point));
            push(&neighbors, ids[SETelemt_(facet->neighbors, j, facetT)->id]);
        }
        pointT *point, **pointp;
        FOREACHpoint_(facet->coplanarset) {
            double dist;
            vertex = qh_nearvertex(qh, facet, point, &dist);
            push(&coplanar, qh_pointid(qh, point));
            push(&coplanar, id);
            push(&coplanar, qh_pointid(qh, vertex->point));
        }
        push(&good, facet->good);
    }
    send(facets);
    emit(1, eq, n * (d+1));
    if (dual) {
        emit(1, qh->first_point, qh->num_points * d);
    } else {
        send(neighbors);
        send(coplanar);
        send(good);
    }
    if (del) {
        double scale = qh->SCALElast ? qh->last_newhigh / (qh->last_high - qh->last_low) : 1;
        double params[] = {scale, qh->SCALElast ? -qh->last_low * scale : 0};
        emit(1, params, 2);
    } else {
        qh_getarea(qh, qh->facet_list);
        double params[] = {qh->totvol, qh->totarea};
        emit(1, params, 2);
        if (!dual && d == 2) {
            Ints vertices = {0};
            facet = qh->facet_list;
            do {
                int j = facet->toporient ? 0 : 1;
                vertex = SETelemt_(facet->vertices, j, vertexT);
                push(&vertices, qh_pointid(qh, vertex->point));
                facet = SETelemt_(facet->neighbors, j, facetT);
            } while (facet != qh->facet_list);
            send(vertices);
        }
    }
}

typedef struct { Ints pairs, ridges; } Ridges;
static void ridge(qhT *qh, FILE *ctx, vertexT *a, vertexT *b, setT *centers, boolT unbounded) {
    Ridges *out = (Ridges *)ctx;
    facetT *facet, **facetp;
    push(&out->pairs, qh_pointid(qh, a->point));
    push(&out->pairs, qh_pointid(qh, b->point));
    push(&out->ridges, qh_setsize(qh, centers));
    FOREACHfacet_(centers) push(&out->ridges, (int)facet->visitid - 1);
}

static void voronoi(qhT *qh, int n, int d) {
    Ridges out = {0};
    qh_eachvoronoi_all(qh, (FILE *)&out, ridge, qh->UPPERdelaunay, qh_RIDGEall, True);
    send(out.pairs);
    send(out.ridges);
    Ints regions = {0};
    int *point_region = matrix(n, 1, sizeof(int));
    for (int i = 0; i < n; i++) point_region[i] = -1;
    int nr = 0;
    vertexT *vertex;
    facetT *facet, **facetp;
    FORALLvertices {
        poll_stop();
        if (d == 2) qh_order_vertexneighbors(qh, vertex);
        else qsort(SETaddr_(vertex->neighbors, facetT), qh_setsize(qh, vertex->neighbors),
                   sizeof(facetT *), qh_compare_facetvisit);
        int i = qh_pointid(qh, vertex->point);
        if (i >= 0 && i < n) point_region[i] = nr;
        nr++;
        size_t start = regions.n;
        push(&regions, 0);
        int infinity = 0;
        FOREACHfacet_(vertex->neighbors) {
            if (!facet->visitid && infinity++) continue;
            push(&regions, (int)facet->visitid - 1);
        }
        if (infinity && regions.n == start+2) regions.n--;
        regions.a[start] = regions.n - start - 1;
    }
    send(regions);
    int nv = 0;
    FORALLfacets if (facet->visitid > nv) nv = facet->visitid;
    double *coords = matrix(nv, d, sizeof(double));
    FORALLfacets {
        if (!facet->visitid) continue;
        pointT *center = qh_facetcenter(qh, facet->vertices);
        memcpy(coords + (facet->visitid-1)*d, center, d * sizeof(double));
        qh_memfree(qh, center, qh->center_size);
        pointT *point, **pointp;
        FOREACHpoint_(facet->coplanarset) {
            double dist;
            vertex = qh_nearvertex(qh, facet, point, &dist);
            int i = qh_pointid(qh, point), j = qh_pointid(qh, vertex->point);
            if (i >= 0 && i < n && j >= 0 && j < n) point_region[i] = point_region[j];
        }
    }
    emit(0, point_region, n);
    emit(1, coords, nv * d);
}

void run(int n, int cols, double *points, char *cmd, double *interior) {
    qhT state, *qh = &state;
    char mode = cmd[6];
    qh_zero(qh, stderr);
    qh_initqhull_start(qh, NULL, NULL, stderr);
    qh->NOerrexit = False;
    qh_initflags(qh, cmd);
    if (qh->DELAUNAY) qh->PROJECTdelaunay = True;
    if (mode == 'H') {
        qh->feasible_point = interior;
        points = qh_sethalfspace_all(qh, cols, n, points, interior);
        cols--;
    }
    qh_init_B(qh, points, n, cols, False);
    qh_qhull(qh);
    qh_check_output(qh);
    qh_prepare_output(qh);
    if (mode == 'v') voronoi(qh, n, cols);
    else {
        if (mode != 'H') qh_triangulate(qh);
        hull(qh, mode);
    }
}
clock_t clock(void) { return 0; }
