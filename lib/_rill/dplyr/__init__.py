"""dplyr, tidyr and tibble in Rill (design/rill.md §5.8, phase D): the verbs, their data masking, tidyselect's
selection language and the pipe.  Loaded by library(dplyr) (packages.py's registry), in the rill-dplyr group; Rill's
start never imports it.

Implemented from dplyr's documentation and its observed output; no dplyr, tidyr or tidyselect source is ported
(tibble printing is ported from pillar: ../tibble.py).  Checked against R 4.5.3 with dplyr 1.2.1, tidyr 1.3.2, tibble 3.3.1 and pillar 1.11.1 as a black box (rill-tests/dplyr/).
"""
