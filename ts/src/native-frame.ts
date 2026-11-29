import { mapProtocolValue } from "./protocol-codec.js";

const arrays = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
  Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array };

/** Binary frame slices are copied into owned JS memory, never JSON/Base64 bytes. */
export function encodeNativeFrame(value: unknown): { message: unknown; binaryPayload?: ArrayBuffer } {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const message = mapProtocolValue(value, (item) => {
    const binary = item instanceof ArrayBuffer
      || (typeof SharedArrayBuffer !== "undefined" && item instanceof SharedArrayBuffer);
    if (!binary && !ArrayBuffer.isView(item)) return item;
    const view = ArrayBuffer.isView(item) ? item : undefined;
    const bytes = new Uint8Array(view?.buffer ?? item as ArrayBuffer,
      view?.byteOffset ?? 0, view?.byteLength ?? (item as ArrayBuffer).byteLength);
    const type = view === undefined ? "ArrayBuffer" : view instanceof DataView ? "DataView" : view.constructor.name;
    if (type !== "ArrayBuffer" && type !== "DataView" && !Object.hasOwn(arrays, type)) {
      throw new TypeError("Unsupported native binary type");
    }
    const descriptor = { $binary: { byteOffset: length, byteLength: bytes.byteLength, type } };
    chunks.push(bytes);
    length += bytes.byteLength;
    return descriptor;
  });
  if (chunks.length === 0) return { message };
  const binaryPayload = new ArrayBuffer(length);
  const target = new Uint8Array(binaryPayload);
  let offset = 0;
  for (const chunk of chunks) { target.set(chunk, offset); offset += chunk.byteLength; }
  return { message, binaryPayload };
}

export function decodeNativeFrame(value: unknown, binaryPayload?: ArrayBuffer): unknown {
  return mapProtocolValue(value, (item) => {
    if (item === null || typeof item !== "object" || !("$binary" in item)) return item;
    if (!(binaryPayload instanceof ArrayBuffer)) throw new TypeError("Native binary payload is missing");
    const descriptor = item.$binary;
    if (descriptor === null || typeof descriptor !== "object") throw new TypeError("Invalid native binary range");
    const { byteOffset, byteLength, type } = descriptor as Record<string, unknown>;
    if (typeof byteOffset !== "number" || typeof byteLength !== "number"
      || !Number.isSafeInteger(byteOffset) || !Number.isSafeInteger(byteLength)
      || byteOffset < 0 || byteLength < 0 || byteOffset > binaryPayload.byteLength
      || byteLength > binaryPayload.byteLength - byteOffset) throw new TypeError("Invalid native binary range");
    const bytes = binaryPayload.slice(byteOffset, byteOffset + byteLength);
    if (type === "ArrayBuffer") return bytes;
    if (type === "DataView") return new DataView(bytes);
    if (typeof type !== "string" || !Object.hasOwn(arrays, type)) throw new TypeError("Invalid native binary type");
    const ctor = arrays[type as keyof typeof arrays];
    if (byteLength % ctor.BYTES_PER_ELEMENT !== 0) throw new TypeError("Invalid native binary element length");
    return new ctor(bytes);
  });
}
