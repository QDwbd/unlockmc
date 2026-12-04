import { Decrypt as decryptKgm } from '../kgm';
import { DecryptError } from '../common';

const KGM_HEADER = [0x7c, 0xd5, 0x32, 0xeb, 0x86, 0x02, 0x7f, 0x4b, 0xa8, 0xaf, 0xa6, 0x8e, 0x0f, 0xff, 0x99, 0x14];

describe('decrypt/kgm', () => {
  it('throws a clear error when WebAssembly is unavailable, instead of an empty file', async () => {
    const origWasm = (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly;
    (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly = undefined;
    try {
      const file = new Blob([new Uint8Array(KGM_HEADER.concat([0, 0, 0, 0]))]);
      await expect(decryptKgm(file as File, 'test', 'kgm')).rejects.toThrow(DecryptError);
      await expect(decryptKgm(file as File, 'test', 'kgm')).rejects.toThrow('WebAssembly');
    } finally {
      (globalThis as unknown as { WebAssembly?: unknown }).WebAssembly = origWasm;
    }
  });

  it('rejects a file without the KGM header', async () => {
    const file = new Blob([new Uint8Array(32)]);
    await expect(decryptKgm(file as File, 'test', 'kgm')).rejects.toThrow('Not a valid kgm(a) file!');
  });

  it('rejects a file without the VPR header', async () => {
    const file = new Blob([new Uint8Array(32)]);
    await expect(decryptKgm(file as File, 'test', 'vpr')).rejects.toThrow('Not a valid vpr file!');
  });
});
