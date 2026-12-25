# Design (written before any code)

Time (UTC): 2026-12-24 20:12:48. The author's answer to "Before you start" is "details"; see START.md.

Designed from the definition: sort the n values; the median is the value at the middle rank, or the mean of the values at the two middle ranks.

## Arrangement

1. **Say first what `x` is.** A table lists the classes with a source, and for each what the result keeps and which attributes `x` may carry. Anything not in the table is refused there, so no later step meets an object without a basis.
2. **Split `x` once** into its usable values and a yes/no "something is missing".
3. **A pair of ranks, not a parity test, drives the choice.** Counting from 0, the ranks are lo = (n-1)//2 and hi = n//2. For odd n they coincide.
4. **Selection by narrowing**, with sorting as the fallback. A sorted sample taken at even steps (no random numbers) gives two bounds that probably enclose both ranks. One pass counts the values below the lower bound, another collects those between the bounds. If the count proves that both ranks lie among the collected ones, only those are sorted; otherwise everything is. The sample affects speed only, never the answer. Short inputs are simply sorted.
5. **The answer may not depend on the order of equals.** Values can be equal in the order and still differ (complex values with the same real part, 0 and -0, strings with one collation key). If the sources don't fix that order and the answer would depend on it, the function refuses.
6. **The mean of two doubles with one rounding.** Every finite double is a ratio of integers, so (a+b)/2 is formed as an exact ratio and rounded once. It can't overflow, since |(a+b)/2| <= max(|a|,|b|).

Points 1, 3, 4, 5 and 6: arranged our own way.

## Why the result is accurate

- Selection returns elements of `x` unchanged: no error.
- Logical and integer: |a+b| < 2^32, so a+b and its half are exact doubles.
- Double: one rounding of the exact mean, so the error is at most half a unit in the last place.
- The sign of an exact non-zero mean survives rounding to zero; an exact zero mean is a zero without a minus sign.
- Complex: the same for each part, as (z+w)/2 has the parts (Re z + Re w)/2 and (Im z + Im w)/2.

## Expected cost for n values

Two or three passes over the list plus sorting a few percent of it, against n log n comparisons for a full sort. For short vectors (the per-group use) one sort. Measured numbers are added at the end of BASIS.md.

## Second version (2026-12-24 20:21:07 UTC, added after the change)

- Point 5 no longer applies to doubles: 0 and -0 are equal, and a zero in the middle is always given without a minus sign.
- A missing result for an x with names or extents is Rill's own x[NA].
- The check of names and extents therefore comes after it is known whether the result is missing.

## Round 11 (2026-12-24, added after the change)

- Point 1: the table now says what a class keeps, once for an odd count or a missing result and once for a mean of two. A class outside it is still refused.
- Point 5 holds for strings only. Complex values are ordered by both parts; equal ones then differ at most in the sign of a zero, which is never shown.
- A missing result is built here; element() isn't needed.

## Round 12 (2026-12-24, added after the change)

- Two lists have an order of their own now: broken-down times and versions. Each turns its elements into keys (seconds by Rill's as.POSIXct(), tuples of numbers) and uses the same selection by rank; what is given back is the element itself. Arranged our own way.
- Point 5 holds there too: one instant written in two ways in the middle is refused.

## Round 13 (2026-12-24, added after the change)

- Point 5 for broken-down times and versions: R settles the order of equals there, it is the order in x. So each key goes with its place in x, and the place says which element is given back. The selection by rank is unchanged, as pairs have an order like any key. Arranged our own way.
- Point 5 holds for strings: equal keys, different strings, refused.

## Round 14 (2026-12-25, added after the change)

- A POSIXlt is settled first, in one place (settled_parts): its parts get equal lengths and usual types, or it is refused. What follows works on settled parts only, so the choice of the element knows nothing of types or lengths. Arranged our own way.
- Where R gives different answers for identical x, no rule on x can be right, so that x is refused.

## Round 15 (2026-12-25, added after the change)

- Point 5 no longer refuses strings. Different strings with one key keep the order they have in x, as versions and broken-down times do already. The reason is the coordinator's rule (ANSWERS.md, "Repairs for the pull request").
- Point 4 no longer holds for strings: all strings left after na.rm are sorted by the shared key in one stable sort, and the middle one is read off. Python's sort is stable.
- Memory for strings: the sorted list holds the whole input, not a few percent of it. For n strings the function needs, beyond x, 32 bytes per string plus the n keys that collate.key makes, all alive at once: the list of strings left, the sorted list, the list of keys, and the working space of the sort, 8 bytes each. A bound on memory must cover all of that. The characters aren't copied.
- Measured with a million strings of 8 characters (memory_strings.py): 32 MB with the string itself as its key; 194 MB with the pair of strings that the test stand-in makes as key. So in Rill the keys decide.
- Time in the same run: 3.4 s with the stand-in's keys, 0.9 s with the string itself. Memory tracing was off for the times.
