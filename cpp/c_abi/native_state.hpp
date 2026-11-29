#pragma once
#include "kernel_context.hpp"
#include "occt_c_abi.h"
#include <condition_variable>
#include <deque>
#include <memory>
#include <thread>

namespace occt_worker::native
{
constexpr uint64_t maxId = 9007199254740991ULL;
struct Job
{
  uint64_t id;
  std::string request;
  OcctBufferId input;
  OcctCallback callback;
  void *context;
  std::atomic<bool> cancelled{false};
  bool completing = false;
  uint64_t shapeCheckpoint = 0;
  std::vector<OcctBufferId> outputs;
};
struct Instance : std::enable_shared_from_this<Instance>
{
  OcctInstanceId id;
  std::unique_ptr<Kernel> kernel;
  std::mutex mutex;
  std::condition_variable changed;
  std::deque<std::shared_ptr<Job>> queue;
  std::unordered_map<uint64_t, std::shared_ptr<Job>> pending;
  std::shared_ptr<Job> running;
  std::thread worker;
  bool stopping = false;
  bool finished = false;
  bool joining = false;
  bool joined = false;
  size_t pendingBytes = 0;
  explicit Instance(OcctInstanceId value) : id(value), kernel(std::make_unique<Kernel>()) {}
  void run() noexcept;
  void stop();
};
extern thread_local bool inWorker;
std::shared_ptr<Instance> findInstance(OcctInstanceId id);
void removeInstance(OcctInstanceId id);
uint64_t nextId();
std::string boundedString(const char *text, size_t limit);
json failure(uint64_t id, const char *code, const char *message);
std::string execute(Instance &instance, Job &job);
std::shared_ptr<const OwnedByteBuffer> borrowBuffer(OcctBufferId id, OcctInstanceId owner);
OcctBufferId storeBuffer(OwnedByteBuffer buffer, OcctInstanceId owner);
void releaseOwned(OcctInstanceId owner);
size_t ownedBytes(OcctInstanceId owner);
void describeBuffers(const std::vector<OcctBufferId> &ids, const json &result);
} // namespace occt_worker::native
