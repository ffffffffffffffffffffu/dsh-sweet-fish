/**
 * Node bridge to the compiled Sweet Fish rules engine (WASM).
 *
 * The engine is synchronous and in-process: a JSON request is written into
 * WASM linear memory, one exported call handles it, and a length-prefixed JSON
 * response is copied back. No child process, no network, no native addon.
 */
import { readFileSync } from 'node:fs';
import { TextDecoder, TextEncoder } from 'node:util';

export function createEngine(wasmPath) {
  const bytes = readFileSync(wasmPath);
  const module = new WebAssembly.Module(bytes);
  const instance = new WebAssembly.Instance(module, {});
  const exports = instance.exports;
  const { sf_alloc: sfAlloc, sf_call: sfCall, sf_free: sfFree, memory } = exports;
  if (typeof sfAlloc !== 'function' || typeof sfCall !== 'function' || typeof sfFree !== 'function' || !memory) {
    throw new Error('sweetfish-engine: wasm is missing the sf_alloc/sf_call/sf_free/memory exports');
  }
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function call(request) {
    const input = encoder.encode(JSON.stringify(request));
    const ptr = sfAlloc(input.length);
    if (ptr === 0) throw new Error('sweetfish-engine: cannot allocate request buffer');
    let outPtr = 0;
    let payloadLength = 0;
    try {
      new Uint8Array(memory.buffer, ptr, input.length).set(input);
      outPtr = sfCall(ptr, input.length);
      if (outPtr === 0) throw new Error('sweetfish-engine: empty response buffer');
      payloadLength = new DataView(memory.buffer).getUint32(outPtr, true);
      const text = decoder.decode(new Uint8Array(memory.buffer, outPtr + 4, payloadLength));
      return JSON.parse(text);
    } finally {
      if (outPtr) sfFree(outPtr, 4 + payloadLength);
      sfFree(ptr, input.length);
    }
  }

  const boot = call({ op: 'rules' });
  if (!boot || boot.ok !== true || !boot.rules) {
    throw new Error(`sweetfish-engine: failed to load rules (${boot?.error || 'unknown error'})`);
  }
  const rules = boot.rules;
  return {
    call,
    rules,
    engineInfo: boot.engine,
    moods: rules.moods,
    memoryKinds: rules.memoryKinds,
    traits: rules.traits,
    settings: rules.settings,
    limits: rules.limits,
  };
}
