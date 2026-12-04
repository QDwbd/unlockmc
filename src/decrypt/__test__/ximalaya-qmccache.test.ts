import { Decrypt as decryptXimalaya } from '../ximalaya';
import { Decrypt as decryptQmcCache } from '../qmccache';
import { DecryptError } from '../common';
import { parseBlob as metaParseBlobOrig } from 'music-metadata-browser';
import { DecryptQmcWasm as decryptQmcWasmOrig } from '../qmc_wasm';

jest.mock('music-metadata-browser', () => ({
  parseBlob: jest.fn(),
}));
jest.mock('../qmc_wasm');

const metaParseBlob = metaParseBlobOrig as jest.MockedFunction<typeof metaParseBlobOrig>;
const decryptQmcWasm = decryptQmcWasmOrig as jest.MockedFunction<typeof decryptQmcWasmOrig>;

describe('decrypt/ximalaya', () => {
  it('throws a DecryptError (not a bare string) for an unknown ext', async () => {
    const file = new Blob([new Uint8Array(2048)]);
    await expect(decryptXimalaya(file as File, 'test', 'unknown')).rejects.toThrow(DecryptError);
    await expect(decryptXimalaya(file as File, 'test', 'unknown')).rejects.toThrow('File type is incorrect!');
  });
});

describe('decrypt/qmccache', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    metaParseBlob.mockResolvedValue({
      common: { title: 'Cached', artist: 'Singer', album: 'Album' },
      native: {},
      format: {},
      quality: {},
    } as never);
  });

  it('throws a DecryptError when WebAssembly is unavailable', async () => {
    const origWasm = (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly;
    (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly = undefined;
    try {
      const file = new Blob([new Uint8Array(64)]);
      await expect(decryptQmcCache(file, 'test', 'cache')).rejects.toThrow(DecryptError);
      await expect(decryptQmcCache(file, 'test', 'cache')).rejects.toThrow('WebAssembly');
    } finally {
      (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly = origWasm;
    }
  });

  it('decrypts a cache file whose wasm output sniffs as mp3', async () => {
    const decoded = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00]);
    decryptQmcWasm.mockResolvedValue({ success: true, data: decoded, songId: 0, error: '' });
    const result = await decryptQmcCache(new Blob([new Uint8Array(64)]), 'Singer - Cached', 'cache');
    expect(result.ext).toBe('mp3');
    expect(result.title).toBe('Cached');
  });

  it('throws a DecryptError for an unsupported cache format', async () => {
    const decoded = new Uint8Array([0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]);
    decryptQmcWasm.mockResolvedValue({ success: true, data: decoded, songId: 0, error: '' });
    await expect(decryptQmcCache(new Blob([new Uint8Array(64)]), 'song.xyz', 'cache')).rejects.toThrow(DecryptError);
    await expect(decryptQmcCache(new Blob([new Uint8Array(64)]), 'song.xyz', 'cache')).rejects.toThrow(
      '不支持的QQ音乐缓存格式',
    );
  });

  it('propagates the wasm error when wasm decryption fails', async () => {
    decryptQmcWasm.mockResolvedValue({ success: false, data: new Uint8Array(), songId: 0, error: 'bad' });
    await expect(decryptQmcCache(new Blob([new Uint8Array(64)]), 'test', 'cache')).rejects.toThrow('bad');
  });
});
