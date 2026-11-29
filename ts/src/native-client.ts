import { BaseClient } from "./client.js";
import { OPERATION_RESULT_HANDLE_PATHS, type OperationName } from "./generated.js";
import type { KernelTransport } from "./kernel-transport.js";
import { decodeNativeFrame, encodeNativeFrame } from "./native-frame.js";
import { mapProtocolValue, mapShapeHandles } from "./protocol-codec.js";
import { KernelError, TimeoutError, type KernelErrorData, type RequestOptions } from "./types.js";

interface NativeCall {
  op: OperationName;
  args: Record<string, unknown>;
  options: RequestOptions;
  resolve(value: unknown): void;
  reject(error: unknown): void;
  settled: boolean;
  timer?: ReturnType<typeof setTimeout>;
  abort?: () => void;
}

/** Client for a host-managed C ABI instance. Closing permanently ends its epoch. */
export class NativeClient extends BaseClient {
  readonly #transport: KernelTransport;
  readonly #pending = new Map<number, NativeCall>();
  readonly #unsubscribe: (() => void)[] = [];
  #nextId = 1;
  #closed = false;
  #failure: unknown = new Error("NativeClient closed");

  constructor(transport: KernelTransport) {
    super();
    this.#transport = transport;
    const subscribe = (register: () => () => void): void => {
      if (this.#closed) return;
      const unsubscribe = register();
      if (this.#closed) unsubscribe();
      else this.#unsubscribe.push(unsubscribe);
    };
    try {
      subscribe(() => transport.onMessage((message, binary) => this.#receive(message, binary)));
      subscribe(() => transport.onError((error) => this.#terminate(error)));
    } catch (error) { this.#terminate(error); }
  }

  protected send<T>(op: OperationName, args: Record<string, unknown>, options: RequestOptions = {}): Promise<T> {
    if (this.#closed) return Promise.reject(this.#failure);
    if (options.signal?.aborted) return Promise.reject(options.signal.reason ?? new DOMException("Native request aborted", "AbortError"));
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      const call: NativeCall = { op, args, options, resolve: value => resolve(value as T), reject, settled: false };
      this.#pending.set(id, call);
      const cancel = (reason: unknown): void => {
        if (call.settled) return;
        this.#settle(call, reason);
        try { this.#transport.send({ type: "cancel", id }); }
        catch (error) { this.#terminate(error); }
      };
      if (options.signal !== undefined) {
        call.abort = () => cancel(options.signal?.reason ?? new DOMException("Native request aborted", "AbortError"));
        options.signal.addEventListener("abort", call.abort, { once: true });
      }
      if (options.timeoutMs !== undefined) call.timer = setTimeout(() => cancel(new TimeoutError()), options.timeoutMs);
      try {
        options.onProgress?.({ operation: op, fraction: 0 });
        const frame = encodeNativeFrame({ type: "call", id, op, args });
        if (this.#closed || call.settled) { this.#pending.delete(id); return; }
        try { this.#transport.send(frame.message, frame.binaryPayload); }
        catch (error) { this.#terminate(error); }
      } catch (error) {
        this.#pending.delete(id);
        this.#settle(call, error);
      }
    });
  }

  close(): void { this.#terminate(new Error("NativeClient closed")); }

  #receive(message: unknown, binary?: ArrayBuffer): void {
    if (this.#closed) return;
    try {
      const frame = decodeNativeFrame(message, binary) as Record<string, unknown>;
      if (frame === null || typeof frame !== "object") throw new TypeError("Invalid native response frame");
      if (frame.type === "fatal") {
        this.#terminate(frame.error === undefined ? new Error("Native runtime failed") : new KernelError(frame.error as KernelErrorData));
        return;
      }
      if (frame.type !== "response" && frame.type !== "progress") return;
      if (!Number.isSafeInteger(frame.id) || (frame.id as number) <= 0) throw new TypeError("Invalid native response id");
      const id = frame.id as number;
      const call = this.#pending.get(id);
      if (call === undefined) return;
      if (frame.type === "progress") {
        if (!call.settled && typeof frame.fraction === "number" && Number.isFinite(frame.fraction)) {
          try { call.options.onProgress?.({ operation: call.op, fraction: frame.fraction }); }
          catch (error) { this.#settle(call, error); this.#transport.send({ type: "cancel", id }); }
        }
        return;
      }
      if (typeof frame.ok !== "boolean") throw new TypeError("Invalid native response status");
      if (call.settled) {
        this.#pending.delete(id);
        if (frame.ok) this.#discard(call.op, call.args, frame.result);
        return;
      }
      if (!frame.ok) {
        this.#settle(call, frame.error === undefined ? new Error("Native request failed") : new KernelError(frame.error as KernelErrorData));
        this.#pending.delete(id);
        return;
      }
      try {
        let result = frame.result;
        if (call.options.outputBuffers === "shared") {
          result = mapProtocolValue(result, value => {
            if (!(value instanceof ArrayBuffer)) return value;
            const shared = new SharedArrayBuffer(value.byteLength);
            new Uint8Array(shared).set(new Uint8Array(value));
            return shared;
          });
        }
        call.options.onProgress?.({ operation: call.op, fraction: 1 });
        this.#pending.delete(id);
        if (call.settled || this.#closed) { if (!this.#closed) this.#discard(call.op, call.args, result); return; }
        this.#clear(call);
        call.settled = true;
        call.resolve(result);
      } catch (error) {
        this.#pending.delete(id);
        this.#discard(call.op, call.args, frame.result);
        this.#settle(call, error);
      }
    } catch (error) { this.#terminate(error); }
  }

  #discard(op: OperationName, args: Record<string, unknown>, result: unknown): void {
    if (this.#closed || result === null || typeof result !== "object") return;
    const cleanup = (operation: OperationName, values: Record<string, unknown>): void => {
      void this.send(operation, values).catch(() => undefined);
    };
    const object = result as Record<string, unknown>;
    if (op === "beginScope" && typeof object.scopeId === "number") cleanup("endScope", { scopeId: object.scopeId });
    if (op === "batch" && Array.isArray(args.ops) && Array.isArray(object.results)) {
      const operations = args.ops;
      object.results.forEach((value, index) => {
        const nested = operations[index] as { op: OperationName; args?: Record<string, unknown> };
        if (nested !== undefined) this.#discard(nested.op, nested.args ?? {}, value);
      });
    }
    const released = new Set<number>();
    mapShapeHandles(result, OPERATION_RESULT_HANDLE_PATHS[op], shape => {
      if (!released.has(shape)) { released.add(shape); cleanup("release", { shape }); }
      return shape;
    });
  }

  #clear(call: NativeCall): void {
    if (call.timer !== undefined) clearTimeout(call.timer);
    if (call.abort !== undefined) call.options.signal?.removeEventListener("abort", call.abort);
  }

  #settle(call: NativeCall, error: unknown): void {
    if (call.settled) return;
    this.#clear(call);
    call.settled = true;
    call.reject(error);
  }

  #terminate(error: unknown): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#failure = error;
    for (const call of this.#pending.values()) this.#settle(call, error);
    this.#pending.clear();
    this.invalidateEpoch();
    const cleanupErrors: unknown[] = [];
    for (const unsubscribe of this.#unsubscribe.splice(0)) {
      try { unsubscribe(); } catch (failure) { cleanupErrors.push(failure); }
    }
    try { this.#transport.close(); } catch (failure) { cleanupErrors.push(failure); }
    if (cleanupErrors.length !== 0) {
      this.#failure = new AggregateError([error, ...cleanupErrors], "Native transport terminated with cleanup failures");
    }
  }
}

export async function createNativeClient(transport: KernelTransport): Promise<NativeClient> {
  const client = new NativeClient(transport);
  try { await client.initialize(); return client; }
  catch (error) { client.close(); throw error; }
}
