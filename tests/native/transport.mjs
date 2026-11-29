import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MAX_FRAME = 256 * 1024 * 1024;
/** Real DLL subprocess adapter, with independent JSON and raw byte frame sections. */
export class DllTransport {
  #messages = new Set(); #errors = new Set(); #closed = false; #pending = Buffer.alloc(0);
  constructor(dll = process.env.OCCT_NATIVE_LIBRARY ?? fileURLToPath(new URL('../../build/route2-native/cpp/c_abi/Release/occt_kernel.dll', import.meta.url))) {
    this.process = spawn(process.env.PYTHON ?? 'python', ['-u', fileURLToPath(new URL('./transport-host.py', import.meta.url)), dll], {stdio:['pipe','pipe','pipe']});
    this.diagnostics = '';
    this.process.stderr.on('data', data => { this.diagnostics += data.toString(); });
    this.process.stdout.on('data', data => {
      try {
        this.#pending = Buffer.concat([this.#pending,data]);
        while (this.#pending.length >= 8) {
          const jsonSize = this.#pending.readUInt32LE(0), binarySize = this.#pending.readUInt32LE(4);
          if (jsonSize > MAX_FRAME || binarySize > MAX_FRAME) throw Error('Native host frame exceeds limit');
          if (this.#pending.length < 8 + jsonSize + binarySize) break;
          const message = JSON.parse(this.#pending.subarray(8,8+jsonSize).toString());
          const binary = this.#pending.subarray(8+jsonSize,8+jsonSize+binarySize);
          const payload = binarySize ? Uint8Array.from(binary).buffer : undefined;
          this.#pending = this.#pending.subarray(8+jsonSize+binarySize);
          for (const listener of this.#messages) listener(message,payload);
        }
      } catch (error) { this.#fail(error); this.process.kill(); }
    });
    this.process.on('error', error => this.#fail(error));
    this.process.stdin.on('error', error => this.#fail(error));
    this.exited = new Promise(resolve => this.process.on('exit',(code,signal) => {
      this.#fail(Error(`Native host exited (${code ?? signal}): ${this.diagnostics}`)); resolve();
    }));
  }
  #fail(error) { if(this.#closed) return; this.#closed=true; for(const listener of this.#errors) listener(error); }
  onMessage(listener) { this.#messages.add(listener); return () => this.#messages.delete(listener); }
  onError(listener) { this.#errors.add(listener); return () => this.#errors.delete(listener); }
  send(message,payload) {
    if(this.#closed) throw Error('Native host is closed');
    const json=Buffer.from(JSON.stringify(message)), bytes=payload ? Buffer.from(payload) : Buffer.alloc(0);
    if(json.length>MAX_FRAME || bytes.length>MAX_FRAME) throw Error('Native host frame exceeds limit');
    const header=Buffer.alloc(8); header.writeUInt32LE(json.length); header.writeUInt32LE(bytes.length,4);
    this.process.stdin.write(Buffer.concat([header,json,bytes]));
  }
  async close() { if(!this.#closed) { this.#fail(Error('Native host closed')); this.process.stdin.end(); } await this.exited; }
}
