"""Phase D's packages for packages.py's registry: each package's module (its ENTRIES, METHODS) and the texts
library() writes for dplyr and tidyverse.  Imported at the first library() of one of them."""

from . import attach, tibblepkg, tidyr, tidyverse
from .startup import dplyr_startup, tidyverse_startup

PACKAGES = {"dplyr": attach, "tibble": tibblepkg, "tidyr": tidyr, "tidyverse": tidyverse}
STARTUP = {"dplyr": dplyr_startup, "tidyverse": tidyverse_startup}

# the other names the packages export (ls("package:dplyr") and so on, dplyr 1.2.1, tidyr 1.3.2, tibble 3.3.1), which
# Rill lacks: errors._later
LATER = {"dplyr": frozenset("""across add_count add_count_ add_row add_rownames add_tally add_tally_ all_equal all_vars anti_join
any_vars arrange_ arrange_all arrange_at arrange_if as.tbl as_data_frame as_label auto_copy
band_instruments band_instruments2 band_members between bind_cols bind_rows c_across case_match
case_when check_dbplyr coalesce collapse collect combine common_by compute consecutive_id copy_to count_
cross_join cumall cumany cume_dist cummean cur_column cur_data cur_data_all cur_group cur_group_id
cur_group_rows data_frame db_analyze db_begin db_commit db_create_index db_create_indexes
db_create_table db_data_type db_desc db_drop_table db_explain db_has_table db_insert_into db_list_tables
db_query_fields db_query_rows db_rollback db_save_query db_write_table dense_rank dim_desc distinct
distinct_ distinct_all distinct_at distinct_if distinct_prepare do do_ dplyr_col_modify
dplyr_reconstruct dplyr_row_slice enexpr enexprs enquo enquos ensym ensyms explain expr filter_
filter_all filter_at filter_if filter_out full_join funs funs_ group_by_ group_by_all group_by_at
group_by_drop_default group_by_if group_by_prepare group_cols group_data group_indices group_indices_
group_keys group_map group_modify group_nest group_rows group_size group_split group_trim group_walk
grouped_df groups ident if_all if_any if_else inner_join is.grouped_df is.src is.tbl is_grouped_df
join_by last_dplyr_warnings lead left_join lst make_tbl min_rank mutate_ mutate_all mutate_at
mutate_each mutate_each_ mutate_if n_groups na_if near nest_by nest_join new_grouped_df new_rowwise_df
ntile num_range order_by percent_rank pick progress_estimated pull quo quo_name quos recode
recode_factor recode_values reframe relocate rename rename_ rename_all rename_at rename_if rename_with
replace_values replace_when right_join row_number rows_append rows_delete rows_insert rows_patch
rows_update rows_upsert rowwise same_src sample_frac sample_n select_ select_all select_at select_if
semi_join show_query slice slice_ slice_head slice_max slice_min slice_sample slice_tail sql
sql_escape_ident sql_escape_string sql_join sql_select sql_semi_join sql_set_op sql_subquery
sql_translate_env src src_df src_local src_mysql src_postgres src_sqlite src_tbls starwars storms
summarise_ summarise_all summarise_at summarise_each summarise_each_ summarise_if summarize_
summarize_all summarize_at summarize_each summarize_each_ summarize_if sym symdiff syms tally_ tbl
tbl_df tbl_nongroup_vars tbl_ptype tbl_vars top_frac top_n transmute transmute_ transmute_all
transmute_at transmute_if tribble type_sum union_all validate_grouped_df validate_rowwise_df vars
when_all when_any where with_groups with_order wrap_dbplyr_obj""".split()),
         "tidyr": frozenset("""billboard build_longer_spec build_wider_spec check_pivot_spec chop cms_patient_care
cms_patient_experience complete complete_ construction crossing crossing_ drop_na_ expand expand_
expand_grid extract extract_ extract_numeric fill fill_ fish_encounters full_seq gather gather_ hoist
household nest nest_ nest_legacy nesting nesting_ num_range pack pivot_longer pivot_longer_spec
pivot_wider pivot_wider_spec population relig_income replace_na separate separate_ separate_longer_delim
separate_longer_position separate_rows separate_rows_ separate_wider_delim separate_wider_position
separate_wider_regex smiths spread spread_ table1 table2 table3 table4a table4b table5 tidyr_legacy
tribble unchop uncount unite unite_ unnest unnest_ unnest_auto unnest_legacy unnest_longer unnest_wider
unpack us_rent_income who who2 world_bank_pop""".split()),
         "tibble": frozenset("""add_case add_column add_row as.tibble as_data_frame as_tibble_col as_tibble_row char column_to_rownames
data_frame data_frame_ deframe enframe frame_data frame_matrix has_name has_rownames is.tibble is_tibble
lst lst_ new_tibble num obj_sum remove_rownames repair_names rowid_to_column rownames_to_column
set_char_opts set_num_opts set_tidy_names size_sum tbl_sum tibble_ tibble_row tidy_names tribble
trunc_mat type_sum validate_tibble view""".split())}

# the selection helpers dplyr and tidyr export, which Rill has in a selection only (tidyselect.py)
HELPERS = frozenset("all_of any_of contains ends_with everything last_col matches one_of starts_with".split())
