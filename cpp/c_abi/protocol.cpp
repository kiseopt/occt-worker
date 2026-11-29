#include "native_state.hpp"
#include <limits>

namespace occt_worker::native
{
json failure(uint64_t id, const char *code, const char *message)
{
  return {{"id", id}, {"ok", false}, {"error", {{"code", code}, {"message", message}}}};
}
namespace
{
uint64_t integer(const json &value)
{
  if ((!value.is_number_integer() && !value.is_number_unsigned()) ||
      (value.is_number_integer() && value.get<int64_t>() < 0))
    throw KernelFailure(ErrorCode::InvalidArgs, "Expected nonnegative integer");
  const auto result = value.get<uint64_t>();
  if (result > maxId)
    throw KernelFailure(ErrorCode::InvalidArgs, "Integer exceeds JS safe range");
  return result;
}
void importBuffers(Instance &instance, json &value, OcctBufferId shorthand)
{
  if (value.is_object() &&
      (value.contains("bufferId") || (shorthand != 0 && value.contains("byteLength"))))
  {
    auto id = value.contains("bufferId") ? integer(value.at("bufferId")) : 0;
    if (id == 0)
      id = shorthand;
    auto source = borrowBuffer(id, instance.id);
    const auto offset = value.contains("byteOffset") ? integer(value.at("byteOffset")) : 0;
    if (offset > source->bytes.size())
      throw KernelFailure(ErrorCode::InvalidArgs, "Buffer range is out of bounds");
    const auto length = value.contains("byteLength") ? integer(value.at("byteLength"))
                                                     : source->bytes.size() - offset;
    if (length > source->bytes.size() - offset)
      throw KernelFailure(ErrorCode::InvalidArgs, "Buffer range is out of bounds");
    const auto local = instance.kernel->buffers().create(static_cast<size_t>(length));
    if (length != 0)
      std::memcpy(instance.kernel->buffers().get(local).data(), source->bytes.data() + offset,
                  static_cast<size_t>(length));
    value["bufferId"] = local;
    value["byteOffset"] = 0;
    value["byteLength"] = length;
  }
  else if (value.is_structured())
    for (auto &child : value)
      importBuffers(instance, child, shorthand);
}
void exportBuffers(Instance &instance, json &value,
                   std::unordered_map<uint32_t, OcctBufferId> &mapped,
                   std::vector<OcctBufferId> &created)
{
  if (value.is_object() && value.contains("bufferId") && value.contains("layout"))
  {
    const auto local = value.at("bufferId").get<uint32_t>();
    auto found = mapped.find(local);
    if (found == mapped.end())
    {
      const auto id = storeBuffer(instance.kernel->buffers().take(local), instance.id);
      try
      {
        created.push_back(id);
        mapped.emplace(local, id);
      }
      catch (...)
      {
        occt_release_buffer(id);
        throw;
      }
      value["bufferId"] = id;
    }
    else
      value["bufferId"] = found->second;
  }
  else if (value.is_structured())
    for (auto &child : value)
      exportBuffers(instance, child, mapped, created);
}
} // namespace
std::string execute(Instance &instance, Job &job)
{
  const auto bufferCheckpoint = instance.kernel->buffers().checkpoint();
  const auto shapeCheckpoint = instance.kernel->arena().checkpoint();
  job.shapeCheckpoint = shapeCheckpoint;
  auto &created = job.outputs;
  const auto rollback = [&]
  {
    instance.kernel->buffers().rollback(bufferCheckpoint);
    instance.kernel->arena().rollback(shapeCheckpoint);
    for (auto id : created)
      occt_release_buffer(id);
  };
  try
  {
    if (job.cancelled.load())
      return failure(job.id, "Cancelled", "Request cancelled").dump();
    json request = json::parse(job.request);
    if (!request.is_object() || !request.contains("op") || !request.at("op").is_string() ||
        !request.contains("args") || !request.at("args").is_object())
      throw KernelFailure(ErrorCode::ProtocolError, "Request requires string op and object args");
    if (request.contains("id"))
      integer(request.at("id"));
    request["id"] = job.id;
    const auto op = request.at("op").get<std::string>();
    if (op == "freeBuffer")
    {
      const auto id = integer(request.at("args").at("bufferId"));
      borrowBuffer(id, instance.id);
      occt_release_buffer(id);
      return json{{"id", job.id}, {"ok", true}, {"result", json::object()}}.dump();
    }
    importBuffers(instance, request["args"], job.input);
    const auto text = request.dump();
    json response =
        json::parse(dispatchProtocolRequest(*instance.kernel, text.data(), text.size()));
    if (response.value("ok", false))
    {
      if (op == "releaseAll")
        releaseOwned(instance.id);
      if (op == "stats")
      {
        auto &result = response["result"];
        const auto bytes = ownedBytes(instance.id) + instance.kernel->buffers().liveBytes();
        result["liveBufferBytes"] = bytes;
        result["wasmMemorySize"] =
            std::max<uint64_t>(bytes, result.at("wasmMemorySize").get<uint64_t>());
        result["nativeMemoryBytes"] = result["wasmMemorySize"];
      }
    }
    std::unordered_map<uint32_t, OcctBufferId> mapped;
    exportBuffers(instance, response, mapped, created);
    describeBuffers(created, response);
    instance.kernel->buffers().rollback(bufferCheckpoint);
    return response.dump();
  }
  catch (const KernelFailure &error)
  {
    rollback();
    return failure(job.id, errorName(error.code), error.what()).dump();
  }
  catch (const std::bad_alloc &)
  {
    rollback();
    return failure(job.id, "OutOfMemory", "Native allocation failed").dump();
  }
  catch (const Standard_Failure &error)
  {
    rollback();
    return failure(job.id, "KernelError", error.what()).dump();
  }
  catch (const json::exception &error)
  {
    rollback();
    return failure(job.id, "ProtocolError", error.what()).dump();
  }
  catch (const std::exception &error)
  {
    rollback();
    return failure(job.id, "KernelError", error.what()).dump();
  }
  catch (...)
  {
    rollback();
    return failure(job.id, "KernelError", "Unknown native bridge failure").dump();
  }
}
} // namespace occt_worker::native
