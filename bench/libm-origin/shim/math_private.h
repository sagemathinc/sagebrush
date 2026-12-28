// The two word macros that the BSD files take from their library's private header, written anew.
#include <stdint.h>
#include <string.h>
#define GET_FLOAT_WORD(i, d) do { float d_ = (d); uint32_t w_; memcpy(&w_, &d_, 4); (i) = w_; } while (0)
#define SET_FLOAT_WORD(d, i) do { uint32_t w_ = (i); float d_; memcpy(&d_, &w_, 4); (d) = d_; } while (0)
