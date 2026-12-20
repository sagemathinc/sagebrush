# MATLAB mode: datetime, duration and calendarDuration

Owner: MATLAB front end. Reference: MathWorks' documentation pages for `datetime`, `duration`,
`calendarDuration` and the functions on them, and black-box behaviour. No Octave source.

## Representation

The three classes are value types in `lib/_matlab_datetime.py`, a lazily loaded module. Its built-ins
(`datetime`, `duration`, `seconds`, `hours`, …) are stubs in `_matlab.py` until the first call, like the
other lazy families.

| class | stored as | NaN-like value |
|---|---|---|
| `datetime` | float64 array of milliseconds since 1970-01-01 00:00:00 (proleptic Gregorian, no leap seconds), plus `Format` and `TimeZone` | `NaT` (NaN) |
| `duration` | float64 array of milliseconds, plus `Format` | NaN |
| `calendarDuration` | three arrays: months, days and milliseconds, plus `Format` | NaN |

The array has the MATLAB shape (column-major, like every other Sagebrush array). An array of any size
is one object, as in MATLAB, never an array of per-element objects.

A float64 number of milliseconds holds dates within a few thousand years of 1970 to better than a
microsecond. That is enough for the documented display formats (`S` up to `SSSSSS`). Larger spans lose
sub-millisecond digits, a documented divergence.

## Documented divergences

| case | MATLAB | Sagebrush | why |
|---|---|---|---|
| fractional seconds beyond the microsecond, `datetime(2024,1,1,0,0,0.123456789,'Format','ss.SSSSSS')` | `00.123456` (truncated) | `00.123457` | A float64 number of milliseconds keeps about 0.24 µs near the present, so the display rounds to the nearest microsecond. Truncating would show `06.12344` for 6.12345 s. An exact store (whole milliseconds plus a fraction, as MATLAB's own) is a backlog item. |


## Text in comparisons

`isequal` and `isequaln` of a datetime or duration with text read the text in the value's own format, exactly:

- **datetime:** the letters `yyyy`, `uuuu`, `uu` (a four-digit year), `MM`, `MMM`, `MMMM` (English month names), `dd`,
  `HH`, `mm`, `ss`, and `S` to `SSSSSSSSS` after a literal `.`, each at its documented width, with literal text between
  them. A format with only time letters reads today's date; a format with part of a date (`MM-dd`) is refused.
- **duration:** text in the duration's digital layout (`dd:hh:mm:ss`, `hh:mm:ss`, `mm:ss`, `hh:mm`, with an optional
  fraction of seconds). A duration shown in a unit (`hours(1)`) reads `hh:mm:ss` or `dd:hh:mm:ss` text only.
- Any other format letter (`y`, `yy`, `d`, `h`, `a`, `eeee`, `SSS` without a `.` before it, ...) is refused with
  "Comparison of a datetime with text in the format '…' is not supported in Sagebrush yet". Text that is not a value
  in the format raises "Unable to read the text …". A comparison never guesses a true or false.

## The core hook: value objects

`_matlab.py` gains one small base class, `ValueObj`, and one generic branch at each place that dispatches
on a value's type. The branch always comes after the existing fast paths for doubles, so ordinary code is
unaffected. A value object answers:

- `class_` (`'datetime'`), `size`, `numel`, `ndims`, `isempty` and `length`;
- `paren` indexing `t(i)`, `t(i,j)` and `t(end)`, and indexed assignment `t(i) = v`, including deletion `t(i) = []`;
- `[a b]` and `[a; b]` concatenation, with documented conversions (text into datetime, for example);
- `'` and `.'`, `reshape`, `repmat`, `isequal`, `sort`, `unique`, `min` and `max`;
- the operators it supports (`+`, `-`, `*`, `/`, comparisons), refusing the rest with MATLAB's message;
- property reads and writes `t.Format`, `t.Year`, `d.Format`, …;
- display: the `name = M×N datetime` header and its rows.

The protocol is generic, so `table` and `categorical` can reuse it later.

## Pull requests, in order

1. **Construction and display.** The `ValueObj` hook in the core, and:
   - `datetime(Y,M,D)`, `datetime(Y,M,D,H,MI,S)` and `datetime(Y,M,D,H,MI,S,MS)`; `datetime(DateVectors)`;
     `datetime('now')`, `'today'`, `'tomorrow'`, `'yesterday'`; `datetime(X,'ConvertFrom',type)` for
     datenum, excel, posixtime, juliandate and yyyymmdd; `NaT`;
   - `duration(H,MI,S)` and `duration(H,MI,S,MS)`; `milliseconds`, `seconds`, `minutes`, `hours`, `days`
     and `years` from numbers;
   - `calendarDuration(Y,M,D)` and `calendarDuration(Y,M,D,H,MI,S)`; `calyears`, `calquarters`,
     `calmonths`, `calweeks` and `caldays` from numbers;
   - the `Format` name-value argument and property; display formats rendered from the documented
     codes (`y u M d D e E a H h m s S Z …`); the default formats (date-only `dd-MMM-uuuu` for values
     built without a time part, `dd-MMM-uuuu HH:mm:ss` otherwise; `hh:mm:ss` for durations, or a unit
     such as `1.5 hr` for one built by `hours`);
   - `isdatetime`, `isduration`, `iscalendarduration`, `isnat`; indexing, assignment, concatenation;
     the component properties (`Year`, `Month`, `Day`, `Hour`, `Minute`, `Second`).
2. **Arithmetic and comparisons.**
   - `datetime ± duration`, `datetime ± calendarDuration`, `datetime - datetime` giving a duration;
     `duration` arithmetic with numbers and with durations;
   - comparisons, `sort`, `min`, `max`, `diff`, `colon` ranges such as `t1:hours(1):t2`;
   - `year`, `quarter`, `month`, `week`, `day`, `hour`, `minute`, `second`, `ymd`, `hms`, `timeofday`;
   - `dateshift`, `isbetween`, `between`, `caldiff`, `split`, `isweekend`.
3. **Format and parse.**
   - text input with `InputFormat` and the documented default text formats; `string`, `char` and
     `cellstr` of datetimes and durations;
   - `datestr`, `datenum`, `datevec`, `convertTo`, `posixtime`, `juliandate` and `exceltime`;
   - `TimeZone` (UTC offsets and `'UTC'`; IANA zones only where the runtime has a zone database,
     otherwise refused with a clear error); `Locale` other than English refused with a clear error.

Each pull request adds tests with MATLAB's documented outputs, a failing-before row, and the usual
review lanes.
