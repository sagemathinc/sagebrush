# test_enclosure_constants: deviations from Sage 10.10

An interval or ball with inner points beside a symbolic constant becomes one enclosure, which contains the value. Sage
keeps the constant as a symbol beside the enclosure. The 34 lines that differ are all of this kind.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RIF(pi) + sqrt(2)` | `sqrt(2) + 3.141592653589794?` | `4.555806215962889?` |
| `log(2)*RIF(1, 3)` | `2.?*log(2)` | `1.?e1` |
| `sin(RIF(pi) + pi)` | `sin(pi + 3.141592653589794?)` | `0.?e-15` |
| `1/(RIF(pi) - 2*pi)` | `-1/(2*pi - 3.141592653589794?)` | `-0.318309886183791?` |
| `RIF(pi) + I*pi` | `I*pi + 3.141592653589794?` | `3.141592653589794? + 3.141592653589794?*I` |

`RIF`, `CIF`, `RR` and `n()` of both forms agree, as the file shows. The last line checks 480 results against the exact
values at 200 bits: each contains its value, in Sage and here. Where a constant cancels (`RIF(pi) + pi - pi`), Sage's
form is the narrower one.
