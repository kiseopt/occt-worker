/** A terminal message channel. Hosts own native instance/buffer lifetimes.
 * onError must fire when the host closes or loses the channel, including close().
 * Binary bytes travel separately from JSON; no Base64 encoding is required.
 */
export interface KernelTransport {
  send(message: unknown, binaryPayload?: ArrayBuffer): void;
  onMessage(listener: (message: unknown, binaryPayload?: ArrayBuffer) => void): () => void;
  onError(listener: (error: unknown) => void): () => void;
  close(): void;
}
