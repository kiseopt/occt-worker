# Run on macOS with Xcode: cmake -P scripts/build-ios-xcframework.cmake
cmake_minimum_required(VERSION 3.25)
if(NOT CMAKE_HOST_SYSTEM_NAME STREQUAL "Darwin")
  message(FATAL_ERROR "XCFramework creation requires macOS and Xcode")
endif()
get_filename_component(root "${CMAKE_CURRENT_LIST_DIR}/.." ABSOLUTE)
find_program(XCODEBUILD xcodebuild REQUIRED)
find_program(PYTHON python3 REQUIRED)
foreach(preset ios-arm64 ios-simulator-arm64)
  execute_process(COMMAND "${CMAKE_COMMAND}" --preset "${preset}"
    WORKING_DIRECTORY "${root}" COMMAND_ERROR_IS_FATAL ANY)
  execute_process(COMMAND "${CMAKE_COMMAND}" --build --preset "${preset}" --target occt_native
    WORKING_DIRECTORY "${root}" COMMAND_ERROR_IS_FATAL ANY)
  set(framework "${root}/build/platform/${preset}/cpp/c_abi/OcctKernel.framework")
  execute_process(COMMAND "${PYTHON}" "${root}/scripts/validate-native-artifact.py"
    "${framework}/OcctKernel" --arch arm64
    --report "${root}/build/platform/${preset}/artifact.json" COMMAND_ERROR_IS_FATAL ANY)
  list(APPEND slices -framework "${framework}")
endforeach()
file(MAKE_DIRECTORY "${root}/release-assets")
# xcodebuild refuses overwriting an existing output; require a deliberate clean
# by the caller rather than recursively deleting a potentially valuable package.
execute_process(COMMAND "${XCODEBUILD}" -create-xcframework ${slices}
  -output "${root}/release-assets/OcctKernel.xcframework" COMMAND_ERROR_IS_FATAL ANY)
