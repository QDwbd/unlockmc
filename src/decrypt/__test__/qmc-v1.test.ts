import fs from 'fs';
import path from 'path';
import { Decrypt as decryptQmc, HandlerMap, decryptQmcV1 } from '../qmc';
import { DecryptError } from '../common';
import { extractQQMusicMeta as extractQQMusicMetaOrig } from '@/utils/qm_meta';
import { DecryptQmcWasm as decryptQmcWasmOrig } from '../qmc_wasm';

jest.mock('@/utils/qm_meta');
jest.mock('../qmc_wasm');

const extractQQMusicMeta = extractQQMusicMetaOrig as jest.MockedFunction<typeof extractQQMusicMetaOrig>;
const decryptQmcWasm = decryptQmcWasmOrig as jest.MockedFunction<typeof decryptQmcWasmOrig>;

const testdataDir = path.join(__dirname, '..', '..', '..', 'testdata');

function mockMetaPassthrough() {
  extractQQMusicMeta.mockImplementation(async (blob: Blob) => ({
    title: 'test',
    album: 'test',
    blob,
    artist: 'test',
    imgUrl: '',
  }));
}

describe('decrypt/qmc v1 static cipher', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMetaPassthrough();
  });

  it('decryptQmcV1 is an involution on arbitrary bytes', () => {
    const data = new Uint8Array([0, 1, 127, 128, 255, 0x42, 0x99]);
    expect(decryptQmcV1(decryptQmcV1(data))).toEqual(data);
  });

  it('Decrypt on a v1 ext (bkcmp3) decrypts with the static key', async () => {
    const raw = fs.readFileSync(path.join(testdataDir, 'qmc0_static_raw.bin'));
    const target = fs.readFileSync(path.join(testdataDir, 'qmc0_static_target.bin'));
    const result = await decryptQmc(new Blob([raw]), 'test', 'bkcmp3');
    const out = Buffer.from(await result.blob.arrayBuffer());
    expect(out).toEqual(target);
    expect(result.ext).toBe('mp3');
    expect(result.blob.size).toBeGreaterThan(0);
  });

  it('Decrypt on qmc0 falls back to v1 when the v2 wasm decoder fails', async () => {
    const raw = fs.readFileSync(path.join(testdataDir, 'qmc0_static_raw.bin'));
    const target = fs.readFileSync(path.join(testdataDir, 'qmc0_static_target.bin'));
    decryptQmcWasm.mockResolvedValue({ success: false, data: new Uint8Array(), songId: 0, error: 'not v2' });
    const result = await decryptQmc(new Blob([raw]), 'test', 'qmc0');
    const out = Buffer.from(await result.blob.arrayBuffer());
    expect(out).toEqual(target);
  });

  it('Decrypt on qmc0 throws the original v2 error when v1 fallback also fails sniffing', async () => {
    decryptQmcWasm.mockResolvedValue({ success: false, data: new Uint8Array(), songId: 0, error: 'bad tail' });
    const garbage = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])]);
    await expect(decryptQmc(garbage, 'test', 'qmc0')).rejects.toThrow('bad tail');
  });

  it('Decrypt on a v2 ext without WebAssembly throws instead of producing an empty file', async () => {
    const origWasm = (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly;
    (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly = undefined;
    try {
      const raw = fs.readFileSync(path.join(testdataDir, 'qmc0_static_raw.bin'));
      await expect(decryptQmc(new Blob([raw]), 'test', 'mflac')).rejects.toThrow(DecryptError);
      await expect(decryptQmc(new Blob([raw]), 'test', 'mflac')).rejects.toThrow('WebAssembly');
    } finally {
      (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly = origWasm;
    }
  });

  it('throws a DecryptError for an unknown ext', async () => {
    await expect(decryptQmc(new Blob([new Uint8Array([1])]), 'test', 'nope')).rejects.toThrow(DecryptError);
  });

  it('HandlerMap covers mflach as v2 flac (was dead code before)', () => {
    expect(HandlerMap['mflach']).toEqual({ ext: 'flac', version: 2 });
    expect(HandlerMap['666c6163'].version).toBe(1);
    expect(HandlerMap['tkm'].version).toBe(1);
  });
});
