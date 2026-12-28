// Prints the numbers in Arm's data files, by their bits.
#include <stdio.h>
#include "math_config.h"
static void print(const char *name, const void *data, size_t bytes) {
  const uint64_t *w = data;
  printf("%s", name);
  for (size_t i = 0; i < bytes / 8; i++) printf(" %016lx", w[i]);
  puts("");
}
#define P(field) print(#field, &__##field, sizeof __##field)
int main(void) {
  P(exp_data.tab); P(exp_data.poly); P(exp_data.invln2N); P(exp_data.negln2hiN); P(exp_data.negln2loN);
  P(exp_data.shift); P(exp_data.exp2_shift); P(exp_data.exp2_poly);
  P(log_data.ln2hi); P(log_data.ln2lo); P(log_data.poly); P(log_data.poly1); P(log_data.tab); P(log_data.tab2);
  P(pow_log_data.ln2hi); P(pow_log_data.ln2lo); P(pow_log_data.poly); P(pow_log_data.tab);
  P(powf_log2_data.tab); P(powf_log2_data.poly);
  P(exp2f_data.tab); P(exp2f_data.poly); P(exp2f_data.shift_scaled);
}
