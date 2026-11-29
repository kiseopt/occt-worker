#include "native_state.hpp"
#include <cstdio>
#include <limits>

namespace occt_worker::native
{
thread_local bool inWorker = false;
namespace
{
std::mutex instancesMutex;
std::unordered_map<OcctInstanceId, std::shared_ptr<Instance>> instances;
std::atomic<uint64_t> sequence{1};
} // namespace
uint64_t nextId()
{
  const auto id = sequence.fetch_add(1);
  if (id == 0 || id > maxId)
    throw KernelFailure(ErrorCode::OutOfMemory, "Native ID space exhausted");
  return id;
}
std::string boundedString(const char *text, size_t limit)
{
  if (text == nullptr)
    throw KernelFailure(ErrorCode::InvalidArgs, "Missing UTF-8 string");
  size_t size = 0;
  while (size < limit && text[size] != '\0')
    ++size;
  if (size == limit)
    throw KernelFailure(ErrorCode::InvalidArgs, "JSON exceeds size limit");
  return std::string(text, size);
}
std::shared_ptr<Instance> findInstance(OcctInstanceId id)
{
  std::lock_guard<std::mutex> guard(instancesMutex);
  auto entry = instances.find(id);
  return entry == instances.end() ? nullptr : entry->second;
}
void removeInstance(OcctInstanceId id)
{
  std::lock_guard<std::mutex> guard(instancesMutex);
  instances.erase(id);
}
void Instance::stop()
{
  std::lock_guard<std::mutex> guard(mutex);
  stopping = true;
  for (auto &item : pending)
    if (!item.second->completing)
      item.second->cancelled.store(true);
  if (kernel)
    kernel->cancellation().store(true);
  changed.notify_all();
}
void Instance::run() noexcept
{
  inWorker = true;
  for (;;)
  {
    std::shared_ptr<Job> job;
    {
      std::unique_lock<std::mutex> lock(mutex);
      changed.wait(lock, [&] { return stopping || !queue.empty(); });
      if (queue.empty() && stopping)
        break;
      job = queue.front();
      queue.pop_front();
      running = job;
      kernel->cancellation().store(job->cancelled.load());
    }
    // An allocation failure while formatting the response still delivers one
    // terminal callback using static UTF-8 storage and the callback's request ID.
    char fallback[256];
    std::snprintf(fallback, sizeof(fallback),
                  "{\"id\":%llu,\"ok\":false,\"error\":{\"code\":\"OutOfMemory\",\"message\":"
                  "\"Native response allocation failed\"}}",
                  static_cast<unsigned long long>(job->id));
    const char *bytes = fallback;
    size_t length = std::strlen(bytes);
    std::string response;
    try
    {
      response = execute(*this, *job);
      bytes = response.data();
      length = response.size();
    }
    catch (const Standard_Failure &)
    {
    }
    catch (const std::exception &)
    {
    }
    catch (...)
    {
    }
    bool cancelled;
    {
      std::lock_guard<std::mutex> lock(mutex);
      // Completion commits under the same lock as cancel/destroy. Cancellation
      // before this point revokes newly produced resources; after it, this
      // callback has committed and cancellation cannot affect the next job.
      cancelled = job->cancelled.load();
      job->completing = true;
    }
    if (cancelled)
    {
      kernel->arena().rollback(job->shapeCheckpoint);
      for (auto buffer : job->outputs)
        occt_release_buffer(buffer);
      std::snprintf(fallback, sizeof(fallback),
                    "{\"id\":%llu,\"ok\":false,\"error\":{\"code\":\"Cancelled\",\"message\":"
                    "\"Request cancelled\"}}",
                    static_cast<unsigned long long>(job->id));
      bytes = fallback;
      length = std::strlen(fallback);
    }
    try
    {
      job->callback(id, job->id, bytes, length, job->context);
    }
    catch (const Standard_Failure &)
    {
    }
    catch (const std::exception &)
    {
    }
    catch (...)
    {
    }
    {
      std::lock_guard<std::mutex> lock(mutex);
      pendingBytes -= job->request.size();
      pending.erase(job->id);
      running.reset();
    }
  }
  // The worker owns all kernel access, including terminal destruction of shape
  // references; registry and buffer cleanup precede the completion signal.
  std::unique_ptr<Kernel> retired;
  {
    std::lock_guard<std::mutex> lock(mutex);
    retired = std::move(kernel);
  }
  retired.reset();
  releaseOwned(id);
  {
    std::lock_guard<std::mutex> lock(mutex);
    finished = true;
  }
  changed.notify_all();
  inWorker = false;
}
OcctInstanceId create(const char *config)
{
  if (config != nullptr && !json::parse(boundedString(config, 65536)).is_object())
    return 0;
  auto instance = std::make_shared<Instance>(nextId());
  {
    std::lock_guard<std::mutex> lock(instancesMutex);
    instances.emplace(instance->id, instance);
  }
  try
  {
    instance->worker = std::thread([instance] { instance->run(); });
  }
  catch (...)
  {
    removeInstance(instance->id);
    throw;
  }
  return instance->id;
}
} // namespace occt_worker::native
extern "C"
{
  uint32_t occt_abi_version(void)
  {
    return 1;
  }
  OcctInstanceId occt_create(const char *config)
  {
    try
    {
      return occt_worker::native::create(config);
    }
    catch (const Standard_Failure &)
    {
      return 0;
    }
    catch (const std::exception &)
    {
      return 0;
    }
    catch (...)
    {
      return 0;
    }
  }
  void occt_destroy(OcctInstanceId id)
  {
    try
    {
      auto instance = occt_worker::native::findInstance(id);
      if (!instance)
        return;
      instance->stop();
      if (!occt_worker::native::inWorker)
      {
        std::unique_lock<std::mutex> lock(instance->mutex);
        if (instance->joining)
        {
          instance->changed.wait(lock, [&] { return instance->joined; });
          return;
        }
        instance->joining = true;
        lock.unlock();
        instance->worker.join();
        lock.lock();
        instance->joined = true;
        lock.unlock();
        instance->changed.notify_all();
        occt_worker::native::removeInstance(id);
      }
    }
    catch (const Standard_Failure &)
    {
    }
    catch (const std::exception &)
    {
    }
    catch (...)
    {
    }
  }
  int occt_invoke_async(OcctInstanceId id, uint64_t request, const char *text, OcctBufferId input,
                        OcctCallback callback, void *context)
  {
    using namespace occt_worker::native;
    try
    {
      if (request == 0 || request > maxId || callback == nullptr || input > maxId)
        return OCCT_INVALID_ARGUMENT;
      auto instance = findInstance(id);
      if (!instance)
        return OCCT_INVALID_INSTANCE;
      auto job = std::make_shared<Job>();
      job->id = request;
      job->request = boundedString(text, 16 * 1024 * 1024);
      job->input = input;
      job->callback = callback;
      job->context = context;
      std::lock_guard<std::mutex> lock(instance->mutex);
      if (instance->stopping)
        return OCCT_INVALID_INSTANCE;
      if (instance->pending.count(request) != 0)
        return OCCT_DUPLICATE_REQUEST;
      if (instance->pending.size() >= 256 ||
          job->request.size() > 32 * 1024 * 1024 - instance->pendingBytes)
        return OCCT_BUSY;
      if (input != 0)
        borrowBuffer(input, id);
      instance->pending.emplace(request, job);
      try
      {
        instance->queue.push_back(job);
      }
      catch (...)
      {
        instance->pending.erase(request);
        throw;
      }
      instance->pendingBytes += job->request.size();
      instance->changed.notify_one();
      return OCCT_OK;
    }
    catch (const occt_worker::KernelFailure &)
    {
      return OCCT_INVALID_ARGUMENT;
    }
    catch (const std::bad_alloc &)
    {
      return OCCT_OUT_OF_MEMORY;
    }
    catch (const Standard_Failure &)
    {
      return OCCT_INTERNAL_ERROR;
    }
    catch (const std::exception &)
    {
      return OCCT_INTERNAL_ERROR;
    }
    catch (...)
    {
      return OCCT_INTERNAL_ERROR;
    }
  }
  void occt_cancel(OcctInstanceId id, uint64_t request)
  {
    try
    {
      auto instance = occt_worker::native::findInstance(id);
      if (!instance)
        return;
      std::lock_guard<std::mutex> lock(instance->mutex);
      auto found = instance->pending.find(request);
      if (found == instance->pending.end())
        return;
      if (found->second->completing)
        return;
      found->second->cancelled.store(true);
      if (instance->running == found->second && instance->kernel)
        instance->kernel->cancellation().store(true);
    }
    catch (const Standard_Failure &)
    {
    }
    catch (const std::exception &)
    {
    }
    catch (...)
    {
    }
  }
}
