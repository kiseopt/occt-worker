// Kernel dispatch boundary. Operation handlers live in focused module classes.
#pragma once

#include "kernel_operation_context.hpp"
#include <mutex>

namespace occt_worker {

class Kernel final : public KernelOperationContext
{
public:
  std::atomic<bool>& cancellation() { return myCancellation; }
  json dispatch(const std::string& theOp, const json& theArgs) override
  {
    const std::uint64_t aShapeCheckpoint = myArena.checkpoint();
    const std::uint64_t aBufferCheckpoint = myBuffers.checkpoint();
    const auto rollback = [&]() {
      myArena.rollback(aShapeCheckpoint);
      myBuffers.rollback(aBufferCheckpoint);
    };
    try
    {
      HostExecutionScope execution(myCancellation);
      if (myCancellation.load(std::memory_order_relaxed))
        throw KernelFailure(ErrorCode::Cancelled, "OCCT operation cancelled");
      // OCCT exchange still uses Interface_Static and UnitsMethods globally.
      // Serialize exchange across instances; ordinary modeling remains parallel.
      static std::recursive_mutex exchangeMutex;
      std::unique_lock<std::recursive_mutex> exchangeLock(exchangeMutex, std::defer_lock);
      if (exchangeFormatForOperation(theOp) != nullptr) exchangeLock.lock();
      json result = dispatchOperation(theOp, theArgs);
      if (myCancellation.load(std::memory_order_relaxed))
        throw KernelFailure(ErrorCode::Cancelled, "OCCT operation cancelled");
      myBuffers.describeResult(result);
      return result;
    }
    catch (const KernelFailure&)
    {
      rollback();
      throw;
    }
    catch (const json::exception& aFailure)
    {
      rollback();
      throw KernelFailure(ErrorCode::InvalidArgs, aFailure.what());
    }
    catch (const Standard_Failure& aFailure)
    {
      rollback();
      throw KernelFailure(operationFailureCode(theOp), aFailure.what());
    }
    catch (const std::bad_alloc&)
    {
      rollback();
      throw;
    }
    catch (const std::exception& aFailure)
    {
      rollback();
      throw KernelFailure(operationFailureCode(theOp), aFailure.what());
    }
    catch (...)
    {
      rollback();
      throw;
    }
  }

  json dispatchOperation(const std::string& theOp, const json& theArgs);
  static void ensureOperationsRegistered();
private:
  std::atomic<bool> myCancellation{false};
};

std::string dispatchProtocolRequest(Kernel& kernel, const char* request, std::size_t length);

} // namespace occt_worker
