// Sagebrush shim. The host unwinds a failed call by discarding its whole Wasm instance.
// In particular a QJ restart that needs longjmp is reported as an error.
typedef int jmp_buf[1];
#define setjmp(buf) 0
__attribute__((import_module("env"), import_name("failure"))) _Noreturn void failure(int code);
#define longjmp(buf, code) failure(code)
