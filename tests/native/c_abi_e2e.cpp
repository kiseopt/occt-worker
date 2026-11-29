#include "occt_c_abi.h"
#include <atomic>
#include <chrono>
#include <fstream>
#include <future>
#include <iostream>
#include <nlohmann/json.hpp>
#include <thread>
#include <vector>

using json = nlohmann::json;
static size_t assertions = 0;
static void check(bool ok, const char *message)
{
  if (!ok)
    throw std::runtime_error(message);
  ++assertions;
}
struct Reply
{
  inline static std::atomic<size_t> completed{0};
  std::promise<json> promise;
  static void callback(OcctInstanceId, uint64_t, const char *data, size_t size, void *context)
  {
    ++completed;
    static_cast<Reply *>(context)->promise.set_value(json::parse(data, data + size));
  }
  static void throwingCallback(OcctInstanceId id, uint64_t request, const char *data, size_t size,
                               void *context)
  {
    callback(id, request, data, size, context);
    throw std::runtime_error("Foreign callback exception");
  }
  json wait()
  {
    auto future = promise.get_future();
    check(future.wait_for(std::chrono::seconds(20)) == std::future_status::ready,
          "callback timed out");
    return future.get();
  }
};
int main(int argc, char **argv)
{
  try
  {
    check(occt_abi_version() == 1, "ABI version");
    check(occt_create("{") == 0, "invalid config");
    const auto instance = occt_create("{}");
    check(instance != 0, "create native instance");
    uint64_t request = 0;
    size_t accepted = 0;
    json evidence = json::array();
    auto raw = [&](const std::string &data, OcctBufferId buffer = 0)
    {
      Reply reply;
      check(occt_invoke_async(instance, ++request, data.c_str(), buffer, Reply::callback, &reply) ==
                0,
            "accept request");
      ++accepted;
      auto response = reply.wait();
      evidence.push_back(response);
      return response;
    };
    auto invoke = [&](const char *op, json args)
    {
      auto response = raw(json{{"op", op}, {"args", args}}.dump());
      check(response.at("ok").get<bool>(), response.dump().c_str());
      return response.at("result");
    };
    const auto caps = invoke("capabilities", json::object());
    check(caps.at("buildFlags").at("runtimeKind") == "native", "native runtime identity");
    check(caps.at("buildFlags").at("buildDigest").get<std::string>().size() == 64,
          "generated build digest");
    const auto scope = invoke("beginScope", json::object()).at("scopeId");
    const auto shape = invoke("makeBox", {{"scopeId", scope}, {"size", {2, 3, 4}}}).at("shape");
    const auto mesh = invoke("tessellate", {{"shape", shape}});
    invoke("tessellateEdges", {{"shape", shape}});
    const auto step = invoke("exportSTEP", {{"shape", shape}}).at("data");
    size_t stepSize = 0;
    const auto stepPointer = occt_get_buffer_ptr(step.at("bufferId").get<uint64_t>(), &stepSize);
    check(stepPointer != nullptr && stepSize > 100, "real native STEP bytes");
    std::vector<uint8_t> input(stepPointer, stepPointer + stepSize);
    const auto uploaded = occt_alloc_buffer(input.data(), input.size());
    invoke("importSTEP",
           {{"scopeId", scope},
            {"data", {{"bufferId", uploaded}, {"byteOffset", 0}, {"byteLength", input.size()}}}});
    std::vector<uint8_t> ranged(7, 'x');
    ranged.insert(ranged.end(), input.begin(), input.end());
    ranged.push_back('x');
    const auto rangedId = occt_alloc_buffer(ranged.data(), ranged.size());
    const auto rangedRequest =
        json{{"op", "importSTEP"},
             {"args",
              {{"scopeId", scope}, {"data", {{"byteOffset", 7}, {"byteLength", input.size()}}}}}}
            .dump();
    check(raw(rangedRequest, rangedId).at("ok").get<bool>(), "shorthand buffer with nonzero range");
    const auto other = occt_create("{}");
    Reply cross;
    const auto crossRequest =
        json{{"op", "importSTEP"}, {"args", {{"scopeId", 0}, {"data", step}}}}.dump();
    check(occt_invoke_async(other, 1, crossRequest.c_str(), 0, Reply::callback, &cross) == 0,
          "accept cross-instance validation");
    ++accepted;
    check(cross.wait().at("error").at("code") == "InvalidArgs", "cross-instance buffer isolation");
    occt_destroy(other);
    const auto stats = invoke("stats", json::object());
    check(stats.at("liveBufferBytes").get<uint64_t>() >= input.size() * 2,
          "ABI buffers included in stats");
    // Multiple separately allocated inputs and ranges use the ordinary protocol.
    const auto positions = mesh.at("positions");
    const auto indices = mesh.at("indices");
    invoke("exportSTL", {{"positions", positions}, {"indices", indices}});
    const auto baselineHandles = invoke("stats", json::object()).at("liveShapeHandles");
    for (int iteration = 0; iteration < 32; ++iteration)
    {
      Reply racing;
      const auto id = ++request;
      const auto text =
          json{{"op", "makeBox"}, {"args", {{"scopeId", scope}, {"size", {1, 1, 1}}}}}.dump();
      check(occt_invoke_async(instance, id, text.c_str(), 0, Reply::callback, &racing) == 0,
            "accept completion/cancellation race");
      ++accepted;
      std::this_thread::sleep_for(std::chrono::microseconds(20));
      occt_cancel(instance, id);
      const auto response = racing.wait();
      if (response.at("ok").get<bool>())
        invoke("release", {{"shape", response.at("result").at("shape")}});
      else
        check(response.at("error").at("code") == "Cancelled", "race cancellation result");
    }
    check(invoke("stats", json::object()).at("liveShapeHandles") == baselineHandles,
          "completion/cancellation races leak no handles");
    Reply throwing;
    check(occt_invoke_async(instance, ++request, "{\"op\":\"stats\",\"args\":{}}", 0,
                            Reply::throwingCallback, &throwing) == 0,
          "accept throwing callback");
    ++accepted;
    check(throwing.wait().at("ok").get<bool>(), "callback got real response before throwing");
    invoke("stats", json::object());
    check(!raw("{").at("ok").get<bool>(), "malformed JSON response");
    check(!raw(json{{"op", "bbox"}, {"args", {{"shape", 0}}}}.dump()).at("ok").get<bool>(),
          "invalid handle response");
    const uint8_t bad[] = {'b', 'a', 'd'};
    const auto damaged = occt_alloc_buffer(bad, sizeof(bad));
    check(raw(json{{"op", "importSTEP"},
                   {"args", {{"scopeId", scope}, {"data", {{"bufferId", damaged}}}}}}
                  .dump())
                  .at("error")
                  .at("code") == "ImportExportFailed",
          "corrupted STEP response");
    occt_release_buffer(damaged);
    occt_release_buffer(damaged);
    occt_release_buffer(0);
    json parts = json::array();
    for (int index = 0; index < 64; ++index)
      parts.push_back(invoke("makeSphere", {{"scopeId", scope},
                                            {"radius", 1},
                                            {"origin", {3 * (index % 8), 3 * (index / 8), 0}}})
                          .at("shape"));
    const auto compound =
        invoke("makeCompound", {{"scopeId", scope}, {"shapes", parts}}).at("shape");
    Reply running, queued;
    const auto runningId = ++request, queuedId = ++request;
    const auto longRequest =
        json{{"op", "tessellate"},
             {"args",
              {{"shape", compound}, {"linearDeflection", 0.005}, {"angularDeflection", 0.1}}}}
            .dump();
    check(occt_invoke_async(instance, runningId, longRequest.c_str(), 0, Reply::callback,
                            &running) == 0,
          "accept running");
    check(occt_invoke_async(instance, queuedId, "{\"op\":\"stats\",\"args\":{}}", 0,
                            Reply::callback, &queued) == 0,
          "accept queued");
    accepted += 2;
    Reply rejected;
    check(occt_invoke_async(instance, runningId, longRequest.c_str(), 0, Reply::callback,
                            &rejected) == OCCT_DUPLICATE_REQUEST,
          "reject duplicate active request without callback");
    check(occt_invoke_async(instance, 9007199254740992ULL, longRequest.c_str(), 0, Reply::callback,
                            &rejected) == OCCT_INVALID_ARGUMENT,
          "reject unsafe request ID without callback");
    occt_cancel(instance, queuedId);
    std::this_thread::sleep_for(std::chrono::milliseconds(5));
    occt_cancel(instance, runningId);
    check(running.wait().at("error").at("code") == "Cancelled", "running cancellation");
    check(queued.wait().at("error").at("code") == "Cancelled", "queued cancellation");
    invoke("releaseAll", json::object());
    check(invoke("stats", json::object()).at("liveShapeHandles") == 0, "shape cleanup");
    check(invoke("stats", json::object()).at("liveBufferBytes") == 0, "all buffer layers cleanup");
    size_t releasedSize = 99;
    check(occt_get_buffer_ptr(uploaded, &releasedSize) == nullptr && releasedSize == 0,
          "released buffer invalid");
    check(raw(json{{"op", "makeBox"}, {"args", {{"scopeId", scope}, {"size", {1, 1, 1}}}}}.dump())
                  .at("error")
                  .at("code") == "InvalidArgs",
          "releaseAll invalidates old scopes");
    // Deliberately leave fresh geometry and output buffers for destroy cleanup.
    const auto freshScope = invoke("beginScope", json::object()).at("scopeId");
    const auto orphan =
        invoke("makeBox", {{"scopeId", freshScope}, {"size", {1, 1, 1}}}).at("shape");
    const auto orphanBuffer =
        invoke("exportSTEP", {{"shape", orphan}}).at("data").at("bufferId").get<uint64_t>();
    std::thread destroyA([&] { occt_destroy(instance); });
    std::thread destroyB([&] { occt_destroy(instance); });
    destroyA.join();
    destroyB.join();
    occt_destroy(instance);
    check(Reply::completed.load() == accepted, "accepted requests receive exactly one callback");
    check(occt_get_buffer_ptr(orphanBuffer, &releasedSize) == nullptr,
          "destroy removes exported buffers");
    struct Reentrant
    {
      std::promise<bool> done;
      static void callback(OcctInstanceId id, uint64_t, const char *, size_t, void *context)
      {
        occt_destroy(id);
        static_cast<Reentrant *>(context)->done.set_value(true);
      }
    } reentrant;
    const auto reentrantInstance = occt_create("{}");
    check(occt_invoke_async(reentrantInstance, 1, "{\"op\":\"stats\",\"args\":{}}", 0,
                            Reentrant::callback, &reentrant) == 0,
          "accept callback destroy");
    check(reentrant.done.get_future().wait_for(std::chrono::seconds(5)) ==
              std::future_status::ready,
          "callback destroy deadlock");
    occt_destroy(reentrantInstance);
    struct Mutual
    {
      OcctInstanceId other;
      std::atomic<int> *entered;
      std::promise<bool> done;
      static void callback(OcctInstanceId, uint64_t, const char *, size_t, void *context)
      {
        auto &self = *static_cast<Mutual *>(context);
        ++*self.entered;
        while (self.entered->load() < 2)
          std::this_thread::sleep_for(std::chrono::milliseconds(1));
        occt_destroy(self.other);
        self.done.set_value(true);
      }
    };
    const auto mutualA = occt_create("{}"), mutualB = occt_create("{}");
    std::atomic<int> entered{0};
    Mutual first{mutualB, &entered}, second{mutualA, &entered};
    check(occt_invoke_async(mutualA, 1, "{\"op\":\"stats\",\"args\":{}}", 0, Mutual::callback,
                            &first) == 0,
          "accept first mutual destroy");
    check(occt_invoke_async(mutualB, 1, "{\"op\":\"stats\",\"args\":{}}", 0, Mutual::callback,
                            &second) == 0,
          "accept second mutual destroy");
    check(first.done.get_future().wait_for(std::chrono::seconds(5)) == std::future_status::ready,
          "first mutual callback deadlock");
    check(second.done.get_future().wait_for(std::chrono::seconds(5)) == std::future_status::ready,
          "second mutual callback deadlock");
    occt_destroy(mutualA);
    occt_destroy(mutualB);
    if (argc > 1)
      std::ofstream(argv[1]) << json{
          {"passed", assertions},
          {"accepted", accepted},
          {"completed", Reply::completed.load()},
          {"responses", evidence}}.dump(2);
    std::cout << assertions << " real DLL C ABI E2E assertions passed\n";
    return 0;
  }
  catch (const std::exception &error)
  {
    std::cerr << error.what() << '\n';
    return 1;
  }
}
