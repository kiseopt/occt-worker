#include "kernel_host.hpp"
#include <OSD_MemInfo.hxx>
#include <algorithm>
#include <limits>

namespace occt_worker {
namespace { thread_local std::atomic<bool>* cancellation = nullptr; }
std::atomic<bool>* currentCancellation() { return cancellation; }
HostExecutionScope::HostExecutionScope(std::atomic<bool>& flag) : previous(cancellation)
{ cancellation = &flag; }
HostExecutionScope::~HostExecutionScope() { cancellation = previous; }
std::uint64_t hostMemoryBytes(std::uint64_t ownedBytes)
{
  OSD_MemInfo info;
  const auto resident = info.Value(OSD_MemInfo::MemWorkingSet);
  return resident == std::numeric_limits<size_t>::max()
    ? ownedBytes : std::max<std::uint64_t>(resident, ownedBytes);
}
}
extern "C" int occt_worker_cancelled()
{
  const auto flag = occt_worker::currentCancellation();
  return flag != nullptr && flag->load(std::memory_order_relaxed);
}
extern "C" void occt_worker_progress(double) {}
