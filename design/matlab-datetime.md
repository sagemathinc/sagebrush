# MATLAB mode: datetime, duration and calendarDuration

Owner: MATLAB front end. Reference: MathWorks' documentation pages for `datetime`, `duration`,
`calendarDuration` and the functions on them, and black-box behaviour. No Octave source.

## Representation

The three classes are value types in `lib/_matlab_datetime.py`, a lazily loaded module. Its built-ins
(`datetime`, `duration`, `seconds`, `hours`, …) are stubs in `_matlab.py` until the first call, like the
other lazy families.

| class | stored as | NaN-like value |
|---|---|---|
| `datetime` | float64 array of milliseconds since 1970-01-01 00:00:00 (proleptic Gregorian, no leap seconds), plus `Format` and `TimeZone` or `TimeStandard` | `NaT` (NaN) |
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


## Time standards

A datetime's `TimeStandard` is `none`, `TAI`, `TT`, or, with a time zone, `simplifiedUTC`. TAI and TT are kept where the zone
is (`tz`, a `Standard` of `lib/_matlab_fn/_zones.py`), so whatever passes a zone on passes the standard on; the array then
holds that standard's own clock. Setting the property from TAI to TT adds 32.184 s, and back subtracts it. `TimeZone` is
`'none'` for the two. The format letter `B` shows the standard. The default format is the ordinary one, without `B` (not
confirmed: the page names no other). `datenum`, `datestr`, `yyyymmdd` and Excel's numbers use the standard's own clock (not
confirmed). Refused, because the pages don't say what happens or because it needs leap seconds: `UTC`; `simplifiedUTC` without a
time zone; changing between TAI or TT and `none` or a time zone; `ConvertFrom` and the current time with a standard;
datetimes in different standards, or text and a datetime in a standard, compared or combined; `posixtime`, `juliandate`,
`tzoffset`, the zone's format letters, dictionary keys and timetables of a datetime in a standard.

## Text in another language

`Locale` reads full month names (`MMMM`) and day names (`eeee`) in the locales of `_LOCALES`. Abbreviations, AM and PM, and
Chinese month names are refused: the page lists none, and CLDR's have changed over the years. Without `InputFormat`,
only the automatic formats made of digits are tried. The display stays English.

## Text in comparisons

Comparisons (`==`, `<`, ..., `isequal`, `isequaln`) and `isbetween` of a datetime with text, and `isequal` and
`isequaln` of a duration with text, read the text in the value's own format, exactly. (`==`, `<`, ... and `isbetween` of
a duration with text are refused with a clear error for now.)

- **datetime:** the letters `yyyy`, `uuuu`, `uu` (a four-digit year), `MM`, `MMM`, `MMMM` (English month names), `dd`,
  `HH`, `mm`, `ss`, and `S` to `SSSSSSSSS` after a literal `.`, each at its documented width, with literal text between
  them. A format with only time letters reads today's date; a format with part of a date (`MM-dd`) is refused.
- **duration:** text in the duration's digital layout (`dd:hh:mm:ss`, `hh:mm:ss`, `mm:ss`, `hh:mm`, with an optional
  fraction of seconds). A duration shown in a unit (`hours(1)`) reads `hh:mm:ss` or `dd:hh:mm:ss` text only.
- Any other format letter (`y`, `yy`, `d`, `h`, `a`, `eeee`, `SSS` without a `.` before it, ...) is refused with
  "Comparison of a datetime with text in the format '…' is not supported in Sagebrush yet". Text that is not a value
  in the format raises "Unable to read the text …". A comparison never guesses a true or false.
- Datetime text that doesn't match a supported own format is then read, exactly, in the default text formats
  `yyyy-MM-dd`, `yyyy-MM-dd HH:mm:ss`, `yyyy-MM-dd HH:mm:ss.SSS`, `dd-MMM-uuuu`, `dd-MMM-uuuu HH:mm:ss` and
  `dd-MMM-uuuu HH:mm:ss.SSS` (`t < '2014-05-10'`, as MathWorks' Compare Dates example does). Ambiguous layouts such as
  `05/10/2014` are never read. Several texts compared at once are all read in one format, and the ISO formats don't
  stand in for an own format that puts the day before the month in the same layout (`yyyy-dd-MM`). An own format that is refused stays refused: the defaults don't stand in for it.

## Numeric functions

`lib/_matlab_dates_num.py`, loaded with the classes, holds their versions of the built-ins for numbers (`_matlab_fn.overload`):
`sort`, `min`, `max`, `diff`, `mean`, `median`, `mode`, `std` and `linspace` for datetimes and durations; `round`, `floor`,
`ceil`, `abs`, `sign`, `mod`, `rem`, `sum`, `cumsum`, `cummax` and `cummin` for durations. These are the classes each function's
page lists. The rest is refused, as are calendar durations: their months have no fixed length. A number beside a duration is a
count of 24-hour days.

A calendarDuration's `ArithmeticMethod` (`endofmonth`, `endofquarter`) is kept by indexing, negation, products and sums of
arrays with one method. Joining or adding different methods is refused: the pages don't say which one results.

## Text out

`string`, `char` and `cellstr` of the three classes give each element's text in the array's `Format`, or in a format
given as the second argument (`[]` keeps the array's own). A datetime format is checked as the `Format` property is,
with the named formats `'default'`, `'defaultdate'` and `'preserveinput'`. `char` makes one row per element in column order, and NaT
and NaN show as the text `NaT` and `NaN`. These cases are refused with a clear error:

| case | MATLAB | Sagebrush |
|---|---|---|
| `string` of an array holding NaT or NaN | a `<missing>` string | refused: Sagebrush's string functions don't carry `<missing>` strings yet |
| a third argument (locale) other than English | month and day names in that language | refused; `'en_…'` and `'system'` are accepted |
| a calendarDuration format without `m`, `d` and `t` (`string(calmonths(15),'ym')`) | the conversion pages show `'ym'`, while the `Format` property requires `m`, `d` and `t` | refused until MATLAB's rule for the units left out is known |

`split(t, units)` of a calendarDuration array returns one output per unit of `'years'`, `'quarters'`, `'months'`,
`'weeks'`, `'days'` and `'time'`, given largest first. Months carry into the larger units asked for and days into
weeks, truncated toward zero, and `'time'` is a duration. A remainder no unit asked for holds (15 months as `'years'`
alone) is refused, as the page doesn't say what becomes of it. MATLAB documents `split` for calendarDuration arrays only, so
`split` of a datetime or duration is refused.

## Time zones

A datetime with a zone holds instants (UTC milliseconds); its clock time is computed for the display, the components, the
date numbers and calendar arithmetic (`_wall` in `lib/_matlab_datetime.py`). Zones are read by `lib/_matlab_fn/_zones.py`: the
host's zone files, or in a browser the pinned `tzdata/`. A skipped clock time moves on by the hour skipped, and of a repeated
one the second is meant, as datetime's page says. Refused, since the documentation leaves them open or they aren't done:

| case | what to use |
|---|---|
| `'UTCLeapSeconds'` | `'UTC'` |
| text with an offset and no `'TimeZone'` | give the `'TimeZone'` |
| `'ConvertFrom'` `'posixtime'`, `'juliandate'` or `'modifiedjuliandate'` with a zone other than UTC | convert in UTC, then set `TimeZone` |
| `t1:t2` or a step of whole days as a number, across a clock change | `caldays(1)` or `hours(24)` |
| the start of a day whose midnight occurs twice; the minute or second set in the first of two equal hours | |
| two bins of hours with one name, where the clock is set back | |
| the format letter `z` outside UTC, fixed offsets of whole hours and North America's US English names; `ZZZZ` of zero; `V`, `O` | `Z`, `xxx` |
| `isdst` where the zone data has negative daylight saving | |

Text compared or joined with a zoned datetime is read in its zone (not confirmed by the documentation). So is text that selects
rows of a timetable, also in `timerange` and `withtol`, which keep it (`Clock` in `lib/_matlab_fn/_timetable.py`) until the row
times are known.

Code outside `lib/_matlab_datetime.py` must not take a datetime's `a` for a clock time: `_wall(t)` is it, `_zones.instant` leads
back, and `_alike` refuses a zone beside none. `a` itself is right for order, equality, differences and means.

- `between` and `caldiff` count years to days by the clock of the first datetime's zone and then the time that elapses, so
  `a + between(a,b)` is `b`.
- `convertTo`'s `'datenum'`, `'excel'` and `'excel1904'`, `m2xdate`, and dates in a spreadsheet are the clock time's, as `datenum`'s are.
- `retime`, `synchronize` and `groupsummary`: days and longer begin at the clock's midnight; hours, minutes and seconds go by the
  time elapsed from a whole one of the clock. Refused where a change of the clock isn't a whole number of steps.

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
     otherwise refused with a clear error).

Each pull request adds tests with MATLAB's documented outputs, a failing-before row, and the usual
review lanes.
