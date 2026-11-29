#include "kernel_support.hpp"
#include <emscripten/emscripten.h>
namespace occt_worker { std::string dispatchProtocolRequest(const char*, std::size_t); }
namespace occt_worker { namespace { std::string& sideResponseScratch() { static std::string scratch; return scratch; } } }
// The C host bridge exists only in shared Main builds; the standalone full
// artifact keeps its frozen export surface untouched.
#ifdef OCCT_WORKER_SHARED_MAIN
extern "C" {

// Dispatch one protocol operation against the resident Kernel instance.
// Returns response JSON length; response bytes live at occt_host_response_ptr().
EMSCRIPTEN_KEEPALIVE int occt_host_dispatch_v1(const char* theRequest, int theLength)
{
  occt_worker::sideResponseScratch() = occt_worker::dispatchProtocolRequest(
    theRequest, static_cast<std::size_t>(theLength));
  return static_cast<int>(occt_worker::sideResponseScratch().size());
}

EMSCRIPTEN_KEEPALIVE const char* occt_host_response_ptr()
{
  return occt_worker::sideResponseScratch().c_str();
}

} // extern "C"
#endif // OCCT_WORKER_SHARED_MAIN
