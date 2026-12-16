const BROTLI_DECOMPRESS_LIMIT = 256 * 1024 * 1024;

let initializing: Promise<typeof import('brotli-dec-wasm/web')> | undefined;

function loadBrotli() {
  initializing ??= Promise.all([
    import('brotli-dec-wasm/web'),
    import('brotli-dec-wasm/web/bg.wasm?url'),
  ]).then(async ([brotli, asset]) => {
    await brotli.default({ module_or_path: asset.default });
    return brotli;
  }).catch(error => {
    initializing = undefined;
    throw error;
  });
  return initializing;
}

/** Bundled and loaded for Brotli city snapshots (v2 single-file and legacy BVPK1). */
export async function decodeBrowserBrotli(input: Uint8Array, maxBytes = BROTLI_DECOMPRESS_LIMIT) {
  const brotli = await loadBrotli();
  const stream = new brotli.DecompressStream();
  const chunks: Uint8Array[] = [];
  let consumed = 0, size = 0;
  try {
    for (;;) {
      const result = stream.decompress(input.subarray(consumed), 256 * 1024);
      try {
        const chunk = result.buf;
        consumed += result.input_offset;
        size += chunk.byteLength;
        if (size > maxBytes) throw Error('Brotli 解压数据过大。');
        chunks.push(chunk);
        if (result.code === brotli.BrotliStreamResultCode.ResultSuccess && consumed === input.length) break;
        if (result.code !== brotli.BrotliStreamResultCode.NeedsMoreOutput || !chunk.byteLength) {
          throw Error('Brotli 数据不完整。');
        }
      } finally { result.free(); }
    }
  } finally { stream.free(); }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
