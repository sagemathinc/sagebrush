"""probe: its names (parts/probe/joined.py has their signatures)."""
from .. import add

def load():
    from ..probe import joined
    return joined

add("probe", load, "given force_given call_shown caller_call by_program note run_noted run_plain call_by leaving start_leaving start_quiet stop_leaving "
    "escape escape_caught leap leap_late last_of put_on take_off path_labels path_bad parents seen_on path_set open_file read_clock same_args "
    "caught caught_other caught_then caught_again closing seen<- "
    "running calls_running defaults run_named run_named_plain run_named_simple solve_for "
    "start_checked keep_target path_renewed beyond_base plain at_once lose lose_closing lose_at_once other_way_out called_from "
    "in_order with_return is_done its_env sizes kept_frame probed hand_on handed keep_checking leap_kept escape_apply escape_now stop_here "
    "put_made first_on first_off parent_label kinds kinds_lazy literal kinds<-",
    methods="summary.probed print.probed kinds.probed literal.probed kinds<-.probed")
