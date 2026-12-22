# @sagebrush/cremona-10k

Sage mode uses these 59,574 curves for Cremona labels of conductor 1000
through 9999. The first curve is `1001a1`. There are none at 1000.

The browser fetches `pkg-cremona-10k` on the first label lookup in this
range. For curves given by coefficients, only an explicit `cremona_label()`
or `label()` lookup after computing the conductor can load it. The CLI
decodes the embedded package on demand. In `web/build.ts`, `ONLINE_ONLY`
excludes the group from `LAZY` and the offline inventory. It is absent from
the `SHELL` precache too. Browser users need a connection for the first
lookup.

## Data

John Cremona's ecdata, Artistic License 2.0 (see NOTICE.md), revision
`6fedd3ab463a70e52061ebc0b04832ad19fd2e01` of `JohnCremona/ecdata`.
The two input files have these SHA-256 digests.

| File | SHA-256 |
| --- | --- |
| `allcurves/allcurves.00000-09999` | `259f3846329395b371e8079c77a6f1097adaebc98a054974573e241416efa968` |
| `allisog/allisog.00000-09999` | `9e033f1d092509f280d23e2f2666577c96af9593911568ca9e9678c2e35b1d82` |

Each line of `DATA` represents one conductor, starting with the empty
line for 1000. Spaces separate isogeny classes. Each class starts with
its letters and four digits giving rank, a1, a2 + 1 and a3. Each curve
adds `:a4,a6,torsion` in curve-number order. For example, the line for
5077 is `a3011:-7,6,1`. Only the most recent conductor stays decoded.

For classes of three or more curves, a semicolon introduces the
comma-separated neighbour lists from the prime entries in the isogeny
degree matrix. As in `cremona-small`, neighbours are ordered by degree,
then by kernel x-coordinate for degrees 2 and 3 (inverting Vélu's
formulas). The 25 pairs at degree 5 follow the observed Sage 10.10
order, by increasing absolute target a4 except at 1342c2 where curve
3 precedes curve 1. Smaller classes need no graph. This package does
not include integral point coordinates.

For a full check against the upstream file, run
`node dist/src/cli.js --sage test/cremona_10k.sage allcurves.00000-09999`
after building. This also checks the conductor independently on every
model constructed from coefficients.
