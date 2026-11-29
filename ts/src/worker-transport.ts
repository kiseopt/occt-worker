import type { KernelTransport } from "./kernel-transport.js";
import { collectArrayBuffers } from "./protocol-codec.js";

export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
}

/** Preserves the existing worker wire protocol and initialization byte ownership. */
export class WorkerTransport implements KernelTransport {
  readonly #worker: WorkerLike;
  readonly #messages = new Set<(message: unknown, binaryPayload?: ArrayBuffer) => void>();
  readonly #errors = new Set<(error: unknown) => void>();
  #closed = false;

  constructor(worker: WorkerLike) {
    this.#worker = worker;
    worker.addEventListener("message", ({ data }) => {
      if (this.#closed) return;
      const frame = data !== null && typeof data === "object" ? data as Record<string, unknown> : undefined;
      const binary = frame?.binaryPayload;
      const message = binary instanceof ArrayBuffer
        ? Object.fromEntries(Object.entries(frame!).filter(([key]) => key !== "binaryPayload")) : data;
      for (const listener of this.#messages) listener(message, binary instanceof ArrayBuffer ? binary : undefined);
    });
    worker.addEventListener("error", (event) => {
      if (this.#closed) return;
      for (const listener of this.#errors) listener(event.error ?? new Error(event.message));
    });
  }

  send(message: unknown, binaryPayload?: ArrayBuffer): void {
    if (this.#closed) throw new Error("WorkerTransport closed");
    const frame = binaryPayload === undefined ? message : { ...(message as object), binaryPayload };
    // Initialization is cloned, as before: the retained WASM bytes drive restarts.
    const init = message !== null && typeof message === "object" && "type" in message && message.type === "init";
    this.#worker.postMessage(frame, init ? undefined : collectArrayBuffers(frame));
  }

  onMessage(listener: (message: unknown, binaryPayload?: ArrayBuffer) => void): () => void {
    this.#messages.add(listener);
    return () => { this.#messages.delete(listener); };
  }

  onError(listener: (error: unknown) => void): () => void {
    this.#errors.add(listener);
    return () => { this.#errors.delete(listener); };
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    try { this.#worker.terminate(); }
    finally {
      try { for (const listener of this.#errors) listener(new Error("WorkerTransport closed")); }
      finally { this.#messages.clear(); this.#errors.clear(); }
    }
  }
}
