"""library(tibble)'s exports: tibble(), as_tibble() and the pipe, as dplyr's (attach.py)."""

from .attach import METHODS, as_tibble_, pipe, tibble_

ENTRIES = {"tibble": tibble_, "as_tibble": as_tibble_, "%>%": pipe}
