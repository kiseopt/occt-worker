# Native kernel uses the same generated module composition as all WASM profiles.
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(BUILD_LIBRARY_TYPE Static CACHE STRING "" FORCE)
set(BUILD_RELEASE_DISABLE_EXCEPTIONS OFF CACHE BOOL "" FORCE)
foreach(feature XLIB OPENGL GLES2 VTK FREEIMAGE FREETYPE TBB)
  set(USE_${feature} OFF CACHE BOOL "" FORCE)
endforeach()
foreach(module Visualization Draw)
  set(BUILD_MODULE_${module} OFF CACHE BOOL "" FORCE)
endforeach()
set(BUILD_DOC_Overview OFF CACHE BOOL "" FORCE)
set(BUILD_DOC_RefMan OFF CACHE BOOL "" FORCE)
set(BUILD_GTEST OFF CACHE BOOL "" FORCE)
# OCCT collects public headers at the top-level binary dir but configures its
# version header in its own binary dir when embedded as a subproject.
include_directories("${PROJECT_BINARY_DIR}/occt/inc")
if(NOT MSVC)
  include_directories("${PROJECT_BINARY_DIR}/occt/include/opencascade")
endif()
if(MSVC)
  # OCCT adds bare /MP; bound compiler fanout to the outer --parallel setting.
  add_compile_options(/MP1)
endif()
add_subdirectory("${PROJECT_SOURCE_DIR}/occt" "${PROJECT_BINARY_DIR}/occt")
include("${PROJECT_SOURCE_DIR}/cmake/occt-musl.cmake")
include("${PROJECT_SOURCE_DIR}/cmake/occt-headless.cmake")
include("${PROJECT_SOURCE_DIR}/cpp/kernel/generated/profile-topology.generated.cmake")
set(kernel_sources ${OCCT_PROFILE_full_profile_SOURCES})
list(FILTER kernel_sources EXCLUDE REGEX "^\\.\\./wasm/")
list(TRANSFORM kernel_sources PREPEND "${PROJECT_SOURCE_DIR}/cpp/kernel/")
add_library(occt_kernel OBJECT ${kernel_sources}
  "${PROJECT_SOURCE_DIR}/cpp/platform/native_host.cpp")
if(CMAKE_GENERATOR MATCHES "Ninja")
  # Kernel translation units include the full operation graph; keep their peak
  # memory bounded even when OCCT compilation uses a higher outer job count.
  set_property(GLOBAL APPEND PROPERTY JOB_POOLS kernel_compile=2)
  set_property(TARGET occt_kernel PROPERTY JOB_POOL_COMPILE kernel_compile)
endif()
target_compile_definitions(occt_kernel PUBLIC OCCT_STATIC_BUILD)
set_target_properties(occt_kernel PROPERTIES CXX_VISIBILITY_PRESET hidden VISIBILITY_INLINES_HIDDEN YES)
target_include_directories(occt_kernel PUBLIC
  "${PROJECT_SOURCE_DIR}/cpp/kernel/include"
  "${PROJECT_SOURCE_DIR}/cpp/platform"
  "${PROJECT_SOURCE_DIR}/vendor/json/single_include"
  "${PROJECT_SOURCE_DIR}/occt/src/Deprecated/NCollectionAliases"
  "${PROJECT_BINARY_DIR}/${INSTALL_DIR_INCLUDE}")
target_include_directories(occt_kernel PUBLIC "${PROJECT_BINARY_DIR}/occt/${INSTALL_DIR_INCLUDE}")
target_link_libraries(occt_kernel PUBLIC ${OCCT_PROFILE_full_profile_TOOLKITS} Threads::Threads)
if(MSVC)
  target_compile_options(occt_kernel PRIVATE /EHsc /bigobj /fp:precise)
  target_compile_definitions(occt_kernel PUBLIC NOMINMAX _USE_MATH_DEFINES)
else()
  target_compile_options(occt_kernel PRIVATE -ffp-contract=off)
endif()
if(NOT CMAKE_CROSSCOMPILING)
  add_executable(kernel-native-e2e "${PROJECT_SOURCE_DIR}/tests/native/kernel_e2e.cpp")
  target_link_libraries(kernel-native-e2e PRIVATE occt_kernel)
  add_test(NAME kernel-native-e2e COMMAND kernel-native-e2e "${PROJECT_BINARY_DIR}/kernel-native-e2e.json")
endif()
