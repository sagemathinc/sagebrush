// What newlib's file needs from its library's headers, written anew.
#include <math.h>
#include "math_private.h"
#define FLT_UWORD_IS_FINITE(x) ((x) < 0x7f800000L)
#define __int32_t int32_t
static inline float __math_divzerof(uint32_t s) { volatile float z = 0; return (s ? -1.0f : 1.0f) / z; }
static inline float __math_invalidf(float x) { return (x - x) / (x - x); }
