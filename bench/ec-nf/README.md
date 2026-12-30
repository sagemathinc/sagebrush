# Elliptic curves over number fields: curves a second

    bench/ec-nf/run.sh [COUNT]

runs `engine/ec-nf/examples/ec_nf_bench.rs`: COUNT curves (100,000 by default) with each a_i having coordinates in
{-2, ..., 2} over the integral basis, from a fixed generator, over Q(i) and Q(sqrt 5). For each, the local data at
every prime of bad reduction and the conductor's norm, first on one thread (a tenth of them), then on every
processor. It prints the curves a second and the five smallest conductor norms found. Results are in results/, one
file a run, with the machine.

Not on this route, and so taking the exact one (lib/_sage_ec_nf_local.py, with the same answers): a prime factor of
the discriminant's norm of 2^32 or more, or a residue field with 2^64 elements or more. None of these curves has one.
