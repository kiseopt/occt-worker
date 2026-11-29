#pragma once
#include <atomic>
#include <cstdint>

namespace occt_worker {
#ifdef __EMSCRIPTEN__
inline constexpr bool kNativeParallel = false;
#else
inline constexpr bool kNativeParallel = true;
#endif

// A dispatch owns the binding on its worker thread. OCCT progress indicators
// capture the atomic pointer before parallel work starts.
#ifdef __EMSCRIPTEN__
inline std::atomic<bool>* currentCancellation() { return nullptr; }
#else
std::atomic<bool>* currentCancellation();
#endif
class HostExecutionScope
{
public:
#ifdef __EMSCRIPTEN__
  explicit HostExecutionScope(std::atomic<bool>&) {}
  ~HostExecutionScope() = default;
#else
  explicit HostExecutionScope(std::atomic<bool>& cancellation);
  ~HostExecutionScope();
#endif
private:
  std::atomic<bool>* previous;
};
#ifdef __EMSCRIPTEN__
inline std::uint64_t hostMemoryBytes(std::uint64_t)
{ return static_cast<std::uint64_t>(__builtin_wasm_memory_size(0)) * 65536u; }
#else
std::uint64_t hostMemoryBytes(std::uint64_t ownedBytes);
#endif
}

extern "C" {
#ifdef __EMSCRIPTEN__
__attribute__((import_module("env"), import_name("occt_worker_cancelled")))
#endif
int occt_worker_cancelled();
#ifdef __EMSCRIPTEN__
__attribute__((import_module("env"), import_name("occt_worker_progress")))
#endif
void occt_worker_progress(double fraction);
}
