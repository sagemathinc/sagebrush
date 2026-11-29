// CPython 3.14's list sort (Objects/listobject.c, listsort and its helpers, PSF License; see cdn/LICENSE-CPython.txt):
// the same timsort, so the same comparisons in the same order, and so the same result whatever the order is, a
// partial or an inconsistent one too (sorted([1, 0, nan]) == [0, nan, 1]), and the same items moved where a
// comparison raises.  keys and vals are sorted in place together (vals null: the keys are the items); lt is `<` as
// a JS boolean, and may raise: then every item is still in keys and vals, as CPython's merges leave them.

const MIN_GALLOP = 7;

interface Run {
  base: number;
  len: number;
  power: number;
}

class State {
  minGallop = MIN_GALLOP;
  pending: Run[] = [];
  constructor(public keys: any[], public vals: any[] | null, public lt: (x: any, y: any) => boolean, public n: number) {}
}

function reverseRange(a: any[], lo: number, hi: number): void {
  for (hi--; lo < hi; lo++, hi--) {
    const t = a[lo];
    a[lo] = a[hi];
    a[hi] = t;
  }
}

// (the run length below which a run is extended by binary insertion)
function minrun(n: number): number {
  let r = 0;
  while (n >= 64) {
    r |= n & 1;
    n >>= 1;
  }
  return n + r;
}

// The run starting at lo, made ascending: an ascending one as it is; a descending one (equal items kept in their
// order) reversed, then extended by an ascending suffix.
function countRun(ms: State, lo: number, nrem: number): number {
  const K = ms.keys, V = ms.vals, lt = ms.lt;
  const reverse = (start: number, n: number) => {
    reverseRange(K, start, start + n);
    if (V !== null) reverseRange(V, start, start + n);
  };
  let n = 1;
  for (; n < nrem; n++) if (lt(K[lo + n], K[lo + n - 1])) break;
  if (n === nrem) return n;
  if (n > 1) {
    if (lt(K[lo], K[lo + n - 1])) return n;
    reverse(lo, n);
  }
  n++;
  let neq = 0;
  for (; n < nrem; n++) {
    if (lt(K[lo + n], K[lo + n - 1])) {
      if (neq) {
        neq++;
        reverse(lo + n - neq, neq);
        neq = 0;
      }
    } else {
      if (lt(K[lo + n - 1], K[lo + n])) break;
      neq++;
    }
  }
  if (neq) {
    neq++;
    reverse(lo + n - neq, neq);
  }
  reverse(lo, n);
  for (; n < nrem; n++) if (lt(K[lo + n], K[lo + n - 1])) break;
  return n;
}

// Binary insertion of keys[lo+ok .. lo+n) into the sorted keys[lo .. lo+ok)
function binarySort(ms: State, lo: number, n: number, ok: number): void {
  const K = ms.keys, V = ms.vals, lt = ms.lt;
  if (!ok) ok++;
  for (; ok < n; ok++) {
    let L = 0, R = ok;
    const pivot = K[lo + ok];
    const pv = V !== null ? V[lo + ok] : undefined;
    do {
      const M = (L + R) >> 1;
      if (lt(pivot, K[lo + M])) R = M;
      else L = M + 1;
    } while (L < R);
    for (let M = ok; M > L; M--) {
      K[lo + M] = K[lo + M - 1];
      if (V !== null) V[lo + M] = V[lo + M - 1];
    }
    K[lo + L] = pivot;
    if (V !== null) V[lo + L] = pv;
  }
}

// Where key goes in the sorted a[base .. base+n), left of any equal ones, searched from hint by galloping
function gallopLeft(lt: (x: any, y: any) => boolean, key: any, a: any[], base: number, n: number, hint: number): number {
  let lastofs = 0, ofs = 1;
  if (lt(a[base + hint], key)) {
    const maxofs = n - hint;
    while (ofs < maxofs) {
      if (lt(a[base + hint + ofs], key)) {
        lastofs = ofs;
        ofs = ofs * 2 + 1;
      } else break;
    }
    if (ofs > maxofs) ofs = maxofs;
    lastofs += hint;
    ofs += hint;
  } else {
    const maxofs = hint + 1;
    while (ofs < maxofs) {
      if (lt(a[base + hint - ofs], key)) break;
      lastofs = ofs;
      ofs = ofs * 2 + 1;
    }
    if (ofs > maxofs) ofs = maxofs;
    const k = lastofs;
    lastofs = hint - ofs;
    ofs = hint - k;
  }
  lastofs++;
  while (lastofs < ofs) {
    const m = lastofs + ((ofs - lastofs) >> 1);
    if (lt(a[base + m], key)) lastofs = m + 1;
    else ofs = m;
  }
  return ofs;
}

// The same, right of any equal ones
function gallopRight(lt: (x: any, y: any) => boolean, key: any, a: any[], base: number, n: number, hint: number): number {
  let lastofs = 0, ofs = 1;
  if (lt(key, a[base + hint])) {
    const maxofs = hint + 1;
    while (ofs < maxofs) {
      if (lt(key, a[base + hint - ofs])) {
        lastofs = ofs;
        ofs = ofs * 2 + 1;
      } else break;
    }
    if (ofs > maxofs) ofs = maxofs;
    const k = lastofs;
    lastofs = hint - ofs;
    ofs = hint - k;
  } else {
    const maxofs = n - hint;
    while (ofs < maxofs) {
      if (lt(key, a[base + hint + ofs])) break;
      lastofs = ofs;
      ofs = ofs * 2 + 1;
    }
    if (ofs > maxofs) ofs = maxofs;
    lastofs += hint;
    ofs += hint;
  }
  lastofs++;
  while (lastofs < ofs) {
    const m = lastofs + ((ofs - lastofs) >> 1);
    if (lt(key, a[base + m])) ofs = m;
    else lastofs = m + 1;
  }
  return ofs;
}

// Merge the adjacent runs at sa (na items) and sb (nb), na <= nb: the first copied out, merged from the left
function mergeLo(ms: State, sa: number, na: number, sb: number, nb: number): void {
  const K = ms.keys, V = ms.vals, lt = ms.lt;
  const tk = K.slice(sa, sa + na), tv = V !== null ? V.slice(sa, sa + na) : null;
  let dest = sa, pa = 0, pb = sb;
  const fromB = (d: number, s: number) => {
    K[d] = K[s];
    if (V !== null) V[d] = V[s];
  };
  const fromA = (d: number, s: number) => {
    K[d] = tk[s];
    if (V !== null) V[d] = tv![s];
  };
  let copyB = false;
  fromB(dest++, pb++);
  nb--;
  try {
    if (nb === 0) return;
    if (na === 1) {
      copyB = true;
      return;
    }
    let minGallop = ms.minGallop;
    for (;;) {
      let acount = 0, bcount = 0;
      for (;;) {
        if (lt(K[pb], tk[pa])) {
          fromB(dest++, pb++);
          bcount++;
          acount = 0;
          if (--nb === 0) return;
          if (bcount >= minGallop) break;
        } else {
          fromA(dest++, pa++);
          acount++;
          bcount = 0;
          if (--na === 1) {
            copyB = true;
            return;
          }
          if (acount >= minGallop) break;
        }
      }
      minGallop++;
      do {
        minGallop -= minGallop > 1 ? 1 : 0;
        ms.minGallop = minGallop;
        let k = gallopRight(lt, K[pb], tk, pa, na, 0);
        acount = k;
        if (k) {
          for (let i = 0; i < k; i++) fromA(dest + i, pa + i);
          dest += k;
          pa += k;
          na -= k;
          if (na === 1) {
            copyB = true;
            return;
          }
          // (na == 0 is impossible for a consistent order, but the order may not be one)
          if (na === 0) return;
        }
        fromB(dest++, pb++);
        if (--nb === 0) return;
        k = gallopLeft(lt, tk[pa], K, pb, nb, 0);
        bcount = k;
        if (k) {
          for (let i = 0; i < k; i++) fromB(dest + i, pb + i);
          dest += k;
          pb += k;
          nb -= k;
          if (nb === 0) return;
        }
        fromA(dest++, pa++);
        if (--na === 1) {
          copyB = true;
          return;
        }
      } while (acount >= MIN_GALLOP || bcount >= MIN_GALLOP);
      minGallop++;
      ms.minGallop = minGallop;
    }
  } finally {
    if (copyB) {
      // (the last of the first run goes at the end of the merge)
      for (let i = 0; i < nb; i++) fromB(dest + i, pb + i);
      fromA(dest + nb, pa);
    } else if (na) for (let i = 0; i < na; i++) fromA(dest + i, pa + i);
  }
}

// The same, na > nb: the second run copied out, merged from the right
function mergeHi(ms: State, sa: number, na: number, sb: number, nb: number): void {
  const K = ms.keys, V = ms.vals, lt = ms.lt;
  const tk = K.slice(sb, sb + nb), tv = V !== null ? V.slice(sb, sb + nb) : null;
  let dest = sb + nb - 1, pb = nb - 1, pa = sa + na - 1;
  const basea = sa;
  const fromA = (d: number, s: number) => {
    K[d] = K[s];
    if (V !== null) V[d] = V[s];
  };
  const fromB = (d: number, s: number) => {
    K[d] = tk[s];
    if (V !== null) V[d] = tv![s];
  };
  let copyA = false;
  fromA(dest--, pa--);
  na--;
  try {
    if (na === 0) return;
    if (nb === 1) {
      copyA = true;
      return;
    }
    let minGallop = ms.minGallop;
    for (;;) {
      let acount = 0, bcount = 0;
      for (;;) {
        if (lt(tk[pb], K[pa])) {
          fromA(dest--, pa--);
          acount++;
          bcount = 0;
          if (--na === 0) return;
          if (acount >= minGallop) break;
        } else {
          fromB(dest--, pb--);
          bcount++;
          acount = 0;
          if (--nb === 1) {
            copyA = true;
            return;
          }
          if (bcount >= minGallop) break;
        }
      }
      minGallop++;
      do {
        minGallop -= minGallop > 1 ? 1 : 0;
        ms.minGallop = minGallop;
        let k = na - gallopRight(lt, tk[pb], K, basea, na, na - 1);
        acount = k;
        if (k) {
          dest -= k;
          pa -= k;
          for (let i = k; i > 0; i--) fromA(dest + i, pa + i);
          na -= k;
          if (na === 0) return;
        }
        fromB(dest--, pb--);
        if (--nb === 1) {
          copyA = true;
          return;
        }
        k = nb - gallopLeft(lt, K[pa], tk, 0, nb, nb - 1);
        bcount = k;
        if (k) {
          dest -= k;
          pb -= k;
          for (let i = 1; i <= k; i++) fromB(dest + i, pb + i);
          nb -= k;
          if (nb === 1) {
            copyA = true;
            return;
          }
          // (nb == 0 is impossible for a consistent order, but the order may not be one)
          if (nb === 0) return;
        }
        fromA(dest--, pa--);
        if (--na === 0) return;
      } while (acount >= MIN_GALLOP || bcount >= MIN_GALLOP);
      minGallop++;
      ms.minGallop = minGallop;
    }
  } finally {
    if (copyA) {
      // (the first of the second run goes at the front of the merge)
      dest -= na;
      pa -= na;
      for (let i = na; i > 0; i--) fromA(dest + i, pa + i);
      fromB(dest, pb);
    } else if (nb) for (let i = 0; i < nb; i++) fromB(dest - (nb - 1) + i, i);
  }
}

// Merge the pending runs i and i + 1
function mergeAt(ms: State, i: number): void {
  const p = ms.pending, K = ms.keys;
  let sa = p[i].base, na = p[i].len;
  const sb = p[i + 1].base;
  let nb = p[i + 1].len;
  p[i].len = na + nb;
  p.splice(i + 1, 1);
  // (where the second run starts in the first, and the first ends in the second: what's outside is in place)
  const k = gallopRight(ms.lt, K[sb], K, sa, na, 0);
  sa += k;
  na -= k;
  if (na === 0) return;
  nb = gallopLeft(ms.lt, K[sa + na - 1], K, sb, nb, nb - 1);
  if (nb <= 0) return;
  if (na <= nb) mergeLo(ms, sa, na, sb, nb);
  else mergeHi(ms, sa, na, sb, nb);
}

// Powersort's merge policy: a run's power, from the midpoints of it and the next, as CPython's powerloop
function powerloop(s1: number, n1: number, n2: number, n: number): number {
  let result = 0;
  let a = 2 * s1 + n1, b = a + n1 + n2;
  for (;;) {
    result++;
    if (a >= n) {
      a -= n;
      b -= n;
    } else if (b >= n) break;
    a *= 2;
    b *= 2;
  }
  return result;
}

function foundNewRun(ms: State, n2: number): void {
  const p = ms.pending;
  if (p.length) {
    const top = p[p.length - 1];
    const power = powerloop(top.base, top.len, n2, ms.n);
    while (p.length > 1 && p[p.length - 2].power > power) mergeAt(ms, p.length - 2);
    p[p.length - 1].power = power;
  }
}

export function timsort(keys: any[], vals: any[] | null, lt: (x: any, y: any) => boolean): void {
  const n = keys.length;
  if (n < 2) return;
  const ms = new State(keys, vals, lt, n);
  const mr = minrun(n);
  let lo = 0, nrem = n;
  do {
    let r = countRun(ms, lo, nrem);
    if (r < mr) {
      const force = nrem <= mr ? nrem : mr;
      binarySort(ms, lo, force, r);
      r = force;
    }
    foundNewRun(ms, r);
    ms.pending.push({ base: lo, len: r, power: 0 });
    lo += r;
    nrem -= r;
  } while (nrem);
  const p = ms.pending;
  while (p.length > 1) {
    let i = p.length - 2;
    if (i > 0 && p[i - 1].len < p[i + 1].len) i--;
    mergeAt(ms, i);
  }
}
