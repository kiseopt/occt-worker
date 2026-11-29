#include "kernel_context.hpp"
#include <fstream>
#include <iostream>
#include <thread>
#include <chrono>

using namespace occt_worker;

static void require(bool condition, const char* message)
{
  if (!condition) throw std::runtime_error(message);
}

int main(int argc, char** argv)
{
  try
  {
    Kernel kernel;
    json evidence = json::array();
    auto invoke = [&](const char* op, json args) {
      const std::string request = json{{"id", 1}, {"op", op}, {"args", args}}.dump();
      json response = json::parse(dispatchProtocolRequest(kernel, request.data(), request.size()));
      evidence.push_back({{"op", op}, {"response", response}});
      return response;
    };
    auto success = [&](const char* op, json args) {
      auto response = invoke(op, args);
      require(response.at("ok").get<bool>(), response.dump().c_str());
      return response.at("result");
    };
    const auto scope = success("beginScope", json::object()).at("scopeId");
    const auto shape = success("makeBox", {{"scopeId", scope}, {"size", {2, 3, 4}}}).at("shape");
    const auto box = success("bbox", {{"shape", shape}});
    require(std::abs(box.at("max").at(2).get<double>() - 4) < 0.00001, "bounding box dimensions");
    const auto mass = success("massProps", {{"shape", shape}});
    require(std::abs(mass.at("mass").get<double>() - 24) < 0.00001, "box volume");
    require(success("isValid", {{"shape", shape}}).at("valid").get<bool>(), "valid box topology");
    const auto tool = success("makeBox", {{"scopeId", scope}, {"size", {2, 3, 4}}, {"origin", {1, 0, 0}}}).at("shape");
    const auto fused = success("booleanFuse", {{"scopeId", scope}, {"base", shape}, {"tools", {tool}}, {"includeHistory", true}});
    require(fused.contains("history"), "parallel modeling retains topology history");
    const auto mesh = success("tessellate", {{"shape", shape}});
    require(!mesh.empty() && kernel.buffers().liveBytes() > 0, "mesh must own bytes");
    const auto positions = mesh.at("positions").at("bufferId").get<std::uint32_t>();
    require(*kernel.buffers().owned(positions).metadata == mesh, "mesh metadata owned alongside bytes");
    success("tessellateEdges", {{"shape", shape}});
    for (const auto* operation : {"exportSTL", "exportGLTF"})
    {
      const auto file = success(operation, {{"shape", shape}});
      const auto id = file.at("data").at("bufferId").get<std::uint32_t>();
      require(!kernel.buffers().owned(id).bytes.empty(), "file export owns bytes");
      require(*kernel.buffers().owned(id).metadata == file, "file export owns descriptor");
    }
    const auto exported = success("exportSTEP", {{"shape", shape}, {"unit", "mm"}});
    const auto buffer = exported.at("data").at("bufferId").get<std::uint32_t>();
    const auto owned = kernel.buffers().get(buffer);
    require(*kernel.buffers().owned(buffer).metadata == exported, "STEP descriptor retained");
    require(owned.size() > 100, "STEP must contain real OCCT geometry");
    success("importSTEP", {{"scopeId", scope}, {"data", exported.at("data")}, {"unit", "mm"}});
    require(!invoke("tessellate", {{"shape", 0}}).at("ok").get<bool>(), "invalid handles rejected");
    const std::string malformed = "{";
    const auto error = json::parse(dispatchProtocolRequest(kernel, malformed.data(), malformed.size()));
    require(!error.at("ok").get<bool>(), "malformed JSON rejected");
    const auto damaged = kernel.buffers().create(3);
    kernel.buffers().get(damaged) = {'b', 'a', 'd'};
    require(invoke("importSTEP", {{"scopeId", scope}, {"data", {{"bufferId", damaged}}}})
      .at("error").at("code") == "ImportExportFailed", "damaged STEP rejected");
    kernel.cancellation().store(true);
    require(invoke("tessellate", {{"shape", shape}}).at("error").at("code") == "Cancelled", "cancellation rejected");
    kernel.cancellation().store(false);
    // Many bounded curved parts exercise OCCT polling between faces without
    // asking one pathological face to allocate host-sized intermediate data.
    json parts = json::array();
    for (int index = 0; index < 64; ++index)
      parts.push_back(success("makeSphere", {{"scopeId", scope}, {"radius", 1},
        {"origin", {3 * (index % 8), 3 * (index / 8), 0}}}).at("shape"));
    const auto compound = success("makeCompound", {{"scopeId", scope}, {"shapes", parts}}).at("shape");
    std::thread canceller([&] {
      std::this_thread::sleep_for(std::chrono::milliseconds(5));
      kernel.cancellation().store(true);
    });
    const auto start = std::chrono::steady_clock::now();
    const auto cancelled = invoke("tessellate", {{"shape", compound}, {"linearDeflection", 0.005}, {"angularDeflection", 0.1}});
    canceller.join();
    require(cancelled.at("error").at("code") == "Cancelled", "in-flight meshing cancellation");
    require(std::chrono::steady_clock::now() - start < std::chrono::seconds(10), "bounded cooperative cancellation");
    kernel.cancellation().store(false);
    success("releaseAll", json::object());
    require(kernel.arena().liveCount() == 0 && kernel.buffers().liveBytes() == 0, "all resources released");
    require(owned.size() > 100, "copied bytes survive release");
    if (argc > 1) std::ofstream(argv[1]) << json{{"passed", 18}, {"checks", evidence}}.dump(2);
    std::cout << "18 native kernel end-to-end checks passed\n";
    return 0;
  }
  catch (const std::exception& error)
  {
    std::cerr << error.what() << '\n';
    return 1;
  }
}
