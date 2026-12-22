# Rill's datasets and their sources

Rill holds values from R's `datasets` package (design/rill.md §5.6). Each value is recorded from the R 4.5.3 oracle as
a black box:

- The eight data frames in `datasets.py` were captured with `dput()`.
- The sets in `data/` were written by `scripts/rill-datasets.py`, one module per set.

`rill-tests/check-datasets.py` checks every stored value against the oracle's, byte for byte, with `dput()`.

The sources below give each set's original publication, as its help page cites it. They are written as plain
bibliographic references in our own words; no help text is stored. `data()` without arguments, which lists R's
titles for the sets, is refused for the same reason.

## Stored

| Set | Source |
|---|---|
| `airquality` | Daily ozone readings from the New York State Department of Conservation, with National Weather Service weather data (New York, 1973). |
| `attenu` | Joyner, Boore and Porcella (1981), peak acceleration and velocity from strong-motion records, including the 1979 Imperial Valley earthquake; USGS Open File Report 81-365. |
| `attitude` | Chatterjee and Price (1977), *Regression Analysis by Example*, Wiley. |
| `cars` | Ezekiel (1930), *Methods of Correlation Analysis*, Wiley. |
| `chickwts` | Biometrika 35 (1948), p. 214, an unsigned contribution. |
| `esoph` | Breslow and Day (1980), *Statistical Methods in Cancer Research*, vol. 1 (case-control studies), IARC. |
| `faithful` | Old Faithful eruption data as distributed by W. Härdle. |
| `gait` | The Children's Hospital San Diego Motion Analysis Laboratory, as used in Ramsay and Silverman's functional data analysis book (2006). |
| `infert` | Trichopoulos et al. (1976), induced abortion and secondary infertility, *British Journal of Obstetrics and Gynaecology* 83, 645–650. |
| `InsectSprays` | Beall (1942), transforming data from entomological field experiments, *Biometrika* 29, 243–262. |
| `iris` | Fisher (1936), multiple measurements in taxonomic problems, *Annals of Eugenics* 7, 179–188. |
| `islands` | *The World Almanac and Book of Facts*, 1975. |
| `LifeCycleSavings` | Belsley, Kuh and Welsch (1980), *Regression Diagnostics*, who took it from Sterling (1977). |
| `longley` | Longley (1967), on least-squares programs from the user's point of view, *JASA* 62, 819–841. |
| `mtcars` | Henderson and Velleman (1981), building regression models interactively, *Biometrics* 37, 391–411. |
| `OrchardSprays` | Finney (1947), *Probit Analysis*, Cambridge University Press. |
| `PlantGrowth` | Dobson (1983), *An Introduction to Statistical Modelling*, Chapman and Hall. |
| `precip` | *Statistical Abstract of the United States*, 1975. |
| `Puromycin` | Bates and Watts (1988), *Nonlinear Regression Analysis and Its Applications*, Wiley, from Treloar's (1974) University of Toronto M.Sc. thesis. |
| `rivers` | *The World Almanac and Book of Facts*, 1975. |
| `sleep` | Cushny and Peebles (1905), *Journal of Physiology* 32, 501–510, as analysed by "Student" (1908), *Biometrika* 6. |
| `state.abb`, `state.area`, `state.center`, `state.division`, `state.name`, `state.region`, `state.x77` (`data(state)`) | US Bureau of the Census (1977), *Statistical Abstract of the United States* and *County and City Data Book*. |
| `swiss` | Mosteller and Tukey (1977), *Data Analysis and Regression*, Addison-Wesley, from Francine van de Walle's 1976 Princeton Office of Population Research data. |
| `Titanic` | Dawson (1995), "The 'Unusual Episode' data revisited", *Journal of Statistics Education* 3. |
| `ToothGrowth` | Bliss (1952), *The Statistics of Bioassay*, Academic Press. |
| `trees` | Meyer (1953), *Forest Mensuration*, Penns Valley; also Ryan, Joiner and Ryan (1976), *Minitab Student Handbook*. |
| `UCBAdmissions` | Bickel, Hammel and O'Connell (1975), sex bias in graduate admissions at Berkeley, *Science* 187, 398–404. |
| `USArrests` | *The World Almanac and Book of Facts*, 1975 (crime rates), and the *Statistical Abstract of the United States*, 1975 (urban population). |
| `USJudgeRatings` | *New Haven Register*, 14 January 1977, via John Hartigan. |
| `warpbreaks` | Tippett (1950), *Technological Applications of Statistics*, Wiley. |
| `women` | *The World Almanac and Book of Facts*, 1975. |

## Deferred (refused until Rill can hold them exactly)

A reference to one of these is refused ("doesn't support dataset ... yet"), so no wrong value can come from it. Each
waits on the work item named here.

- **Time series** (`ts`, `mts`): `AirPassengers`, `BJsales`, `co2`, `EuStockMarkets`, `nhtemp`, `presidents`,
  `sunspots`, `uspop` and the rest. They wait on time-series support, since arithmetic on a `ts` would
  otherwise print as a plain vector.
- **`dist` objects** (`eurodist`, `UScitiesD`): wait on `dist` support.
- **Grouped data** (`ChickWeight`, `CO2`, `DNase`, `Indometh`, `Loblolly`, `Orange`, `Theoph`): their `formula`
  attributes live in R's empty environment, which Rill can't represent yet. They wait on environments.
- **Not yet recorded**: the package's remaining data frames, vectors and lists. They are added on request, with their
  sources, by `scripts/rill-datasets.py`.
