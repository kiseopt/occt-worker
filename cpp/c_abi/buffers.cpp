#include "native_state.hpp"

namespace occt_worker::native
{
namespace
{
struct Buffer
{
  OcctInstanceId owner;
  std::shared_ptr<OwnedByteBuffer> value;
};
std::mutex bufferMutex;
std::unordered_map<OcctBufferId, Buffer> buffers;
} // namespace
OcctBufferId storeBuffer(OwnedByteBuffer buffer, OcctInstanceId owner)
{
  const auto id = nextId();
  auto value = std::make_shared<OwnedByteBuffer>(std::move(buffer));
  std::lock_guard<std::mutex> guard(bufferMutex);
  buffers.emplace(id, Buffer{owner, std::move(value)});
  return id;
}
std::shared_ptr<const OwnedByteBuffer> borrowBuffer(OcctBufferId id, OcctInstanceId owner)
{
  std::lock_guard<std::mutex> guard(bufferMutex);
  auto entry = buffers.find(id);
  if (entry == buffers.end())
    throw KernelFailure(ErrorCode::InvalidArgs, "Unknown bufferId");
  if (owner != 0)
  {
    if (entry->second.owner != 0 && entry->second.owner != owner)
      throw KernelFailure(ErrorCode::InvalidArgs, "Buffer belongs to another instance");
    entry->second.owner = owner;
  }
  return entry->second.value;
}
void releaseOwned(OcctInstanceId owner)
{
  std::lock_guard<std::mutex> guard(bufferMutex);
  for (auto entry = buffers.begin(); entry != buffers.end();)
    if (entry->second.owner == owner)
      entry = buffers.erase(entry);
    else
      ++entry;
}
size_t ownedBytes(OcctInstanceId owner)
{
  std::lock_guard<std::mutex> guard(bufferMutex);
  size_t count = 0;
  for (const auto &entry : buffers)
    if (entry.second.owner == owner)
      count += entry.second.value->bytes.size();
  return count;
}
void releaseBuffer(OcctBufferId id)
{
  std::lock_guard<std::mutex> guard(bufferMutex);
  buffers.erase(id);
}
void describeBuffers(const std::vector<OcctBufferId> &ids, const json &result)
{
  if (ids.empty())
    return;
  auto metadata = std::make_shared<const json>(result);
  std::lock_guard<std::mutex> guard(bufferMutex);
  for (auto id : ids)
  {
    auto entry = buffers.find(id);
    if (entry != buffers.end())
      entry->second.value->metadata = metadata;
  }
}
} // namespace occt_worker::native
extern "C"
{
  OcctBufferId occt_alloc_buffer(const uint8_t *data, size_t size)
  {
    try
    {
      if ((data == nullptr && size != 0) || size > occt_worker::native::maxId)
        return 0;
      occt_worker::OwnedByteBuffer buffer;
      if (size != 0)
        buffer.bytes.assign(data, data + size);
      return occt_worker::native::storeBuffer(std::move(buffer), 0);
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
  const uint8_t *occt_get_buffer_ptr(OcctBufferId id, size_t *length)
  {
    if (length != nullptr)
      *length = 0;
    try
    {
      auto buffer = occt_worker::native::borrowBuffer(id, 0);
      if (length != nullptr)
        *length = buffer->bytes.size();
      return buffer->bytes.data();
    }
    catch (const Standard_Failure &)
    {
      return nullptr;
    }
    catch (const std::exception &)
    {
      return nullptr;
    }
    catch (...)
    {
      return nullptr;
    }
  }
  void occt_release_buffer(OcctBufferId id)
  {
    try
    {
      occt_worker::native::releaseBuffer(id);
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
