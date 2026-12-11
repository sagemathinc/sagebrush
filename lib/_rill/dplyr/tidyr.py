"""library(tidyr)'s exports: so far the ones it shares with tibble (tibble(), as_tibble(), the pipe)."""

from .attach import METHODS, as_tibble_, pipe, tibble_

ENTRIES = {"tibble": tibble_, "as_tibble": as_tibble_, "%>%": pipe}
