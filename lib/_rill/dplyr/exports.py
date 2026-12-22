"""Phase D's packages for packages.py's registry: each package's module (its ENTRIES, METHODS) and the texts
library() writes for dplyr and tidyverse.  Imported at the first library() of one of them."""

from . import attach, tibblepkg, tidyr, tidyverse
from .startup import dplyr_startup, tidyverse_startup

PACKAGES = {"dplyr": attach, "tibble": tibblepkg, "tidyr": tidyr, "tidyverse": tidyverse}
STARTUP = {"dplyr": dplyr_startup, "tidyverse": tidyverse_startup}
