# Pinned OCCT assumes execinfo on every non-Android Unix. Harmony uses musl
# without this extension. Compile a guarded copy, keeping the pinned submodule
# pristine so bootstrap and all WASM reproducibility checks keep working.
if(CMAKE_SYSTEM_NAME STREQUAL "OHOS")
  set(stack_source "${PROJECT_SOURCE_DIR}/occt/src/FoundationClasses/TKernel/Standard/Standard_StackTrace.cxx")
  file(READ "${stack_source}" stack_text)
  string(REPLACE "defined(__ANDROID__)" "defined(__ANDROID__) || defined(__OHOS__)" stack_text "${stack_text}")
  set(patched_stack "${PROJECT_BINARY_DIR}/occt-musl/Standard_StackTrace.cxx")
  file(MAKE_DIRECTORY "${PROJECT_BINARY_DIR}/occt-musl")
  file(WRITE "${patched_stack}" "${stack_text}")
  get_target_property(kernel_sources TKernel SOURCES)
  list(FILTER kernel_sources EXCLUDE REGEX "Standard_StackTrace\\.cxx$")
  set_property(TARGET TKernel PROPERTY SOURCES "${kernel_sources};${patched_stack}")
endif()
