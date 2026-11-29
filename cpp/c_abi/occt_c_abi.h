#ifndef OCCT_C_ABI_H
#define OCCT_C_ABI_H
#include <stddef.h>
#include <stdint.h>
#if defined(_WIN32)
#if defined(OCCT_C_ABI_BUILD)
#define OCCT_API __declspec(dllexport)
#else
#define OCCT_API __declspec(dllimport)
#endif
#else
#define OCCT_API __attribute__((visibility("default")))
#endif
#ifdef __cplusplus
extern "C"
{
#endif
  typedef uint64_t OcctInstanceId;
  typedef uint64_t OcctBufferId;
  enum OcctStatus
  {
    OCCT_OK = 0,
    OCCT_INVALID_ARGUMENT = 1,
    OCCT_INVALID_INSTANCE = 2,
    OCCT_DUPLICATE_REQUEST = 3,
    OCCT_OUT_OF_MEMORY = 4,
    OCCT_INTERNAL_ERROR = 5,
    OCCT_BUSY = 6
  };
  /* All IDs are positive JS-safe integers (<= 2^53-1); zero denotes failure.
   * Response UTF-8 bytes are borrowed for this callback only. Callbacks run on the
   * instance worker, outside all registry locks, exactly once per accepted call.
   * Callbacks may invoke/cancel/destroy any instance. Destroy from any callback
   * requests shutdown without waiting, avoiding self/cross-instance deadlocks.
   * External destroy waits for worker exit, callbacks and buffer/shape cleanup.
   * No callbacks occur after an external destroy returns. Do not unload the DLL
   * until all instances have been destroyed from an external thread and no API
   * calls are in flight. Callback-only destruction releases heavy state promptly;
   * a later external destroy joins and removes its minimal lifecycle record.
   */
  typedef void (*OcctCallback)(OcctInstanceId, uint64_t request_id, const char *response_json,
                               size_t response_length, void *user_data);
  OCCT_API uint32_t occt_abi_version(void);
  /* config_json is NULL or a JSON object (currently no required options). */
  OCCT_API OcctInstanceId occt_create(const char *config_json);
  OCCT_API void occt_destroy(OcctInstanceId instance);
  /* request_json is a NUL-terminated UTF-8 {op,args} or {id,op,args} envelope.
   * request_id is authoritative; malformed JSON is reported asynchronously.
   * req_buf_id supplies bufferId for references that omit it or use zero.
   * Multiple BufferRefs/ranges are supported. Uploads attach to their first
   * consuming instance and cannot be consumed by another instance. On nonzero
   * return the call was rejected, and its callback will not run.
   */
  OCCT_API int occt_invoke_async(OcctInstanceId instance, uint64_t request_id,
                                 const char *request_json, OcctBufferId req_buf_id,
                                 OcctCallback callback, void *user_data);
  OCCT_API void occt_cancel(OcctInstanceId instance, uint64_t request_id);
  /* Alloc copies bytes; NULL is permitted only for len == 0. Buffers initially
   * have no owner. Once consumed they are reclaimed by release/releaseAll/destroy.
   * get returns a borrowed, stable pointer until release or owner destruction.
   * The caller must synchronize borrows with those lifetime-ending operations.
   * out_len is set to zero for invalid/released IDs. A zero-size buffer may return
   * NULL with zero length. Release is thread-safe and idempotent.
   */
  OCCT_API OcctBufferId occt_alloc_buffer(const uint8_t *data, size_t len);
  OCCT_API const uint8_t *occt_get_buffer_ptr(OcctBufferId id, size_t *out_len);
  OCCT_API void occt_release_buffer(OcctBufferId id);
#ifdef __cplusplus
}
#endif
#endif
