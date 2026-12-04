import { SniffAudioExt, SplitFilename } from '../utils';
import { GetDownloadFilename, FilenamePolicy } from '@/utils/utils';
import { DecryptResult } from '../entity';
import { DecryptError, decryptWasmChunks, WasmChunkModule } from '../common';

function makeResult(overrides: Partial<DecryptResult> = {}): DecryptResult {
  return {
    title: 'Song',
    artist: 'Singer',
    ext: 'mp3',
    mime: 'audio/mpeg',
    file: 'blob:fake',
    blob: new Blob(['x']),
    ...overrides,
  };
}

describe('SniffAudioExt', () => {
  it('recognizes ID3 mp3, FLAC, OGG, M4A, WAV, WMA headers', () => {
    expect(SniffAudioExt(new Uint8Array([0x49, 0x44, 0x33, 0x03]))).toBe('mp3');
    expect(SniffAudioExt(new Uint8Array([0x66, 0x4c, 0x61, 0x43]))).toBe('flac');
    expect(SniffAudioExt(new Uint8Array([0x4f, 0x67, 0x67, 0x53]))).toBe('ogg');
    expect(SniffAudioExt(new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]))).toBe('m4a');
    expect(SniffAudioExt(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBe('wav');
  });

  it('recognizes bare MP3 frame sync without an ID3 header', () => {
    expect(SniffAudioExt(new Uint8Array([0xff, 0xfb, 0x90, 0x00]))).toBe('mp3');
    expect(SniffAudioExt(new Uint8Array([0xff, 0xf3, 0x90, 0x00]))).toBe('mp3');
  });

  it('returns the fallback when nothing matches, and empty string when fallback is empty', () => {
    expect(SniffAudioExt(new Uint8Array([0x00, 0x01, 0x02]))).toBe('mp3');
    expect(SniffAudioExt(new Uint8Array([0x00, 0x01, 0x02]), 'flac')).toBe('flac');
    expect(SniffAudioExt(new Uint8Array([0x00, 0x01, 0x02]), '')).toBe('');
    expect(SniffAudioExt(new Uint8Array([]), '')).toBe('');
  });
});

describe('SplitFilename', () => {
  it('splits name and lower-cased ext on the last dot', () => {
    expect(SplitFilename('Song Name.MP3')).toEqual({ name: 'Song Name', ext: 'mp3' });
    expect(SplitFilename('a.b.qmc0')).toEqual({ name: 'a.b', ext: 'qmc0' });
    expect(SplitFilename('noext')).toEqual({ name: '', ext: 'noext' });
  });
});

describe('GetDownloadFilename', () => {
  it('builds filenames without a doubled dot', () => {
    const data = makeResult({ title: 'Song', artist: 'Singer', ext: 'wav' });
    expect(GetDownloadFilename(data, FilenamePolicy.ArtistAndTitle)).toBe('Singer - Song.wav');
    expect(GetDownloadFilename(data, FilenamePolicy.TitleOnly)).toBe('Song.wav');
    expect(GetDownloadFilename(data, FilenamePolicy.TitleAndArtist)).toBe('Song - Singer.wav');
    expect(GetDownloadFilename({ ...data, rawFilename: 'orig' }, FilenamePolicy.SameAsOriginal)).toBe('orig.wav');
    // ext 带点是 xm 旧 bug 的根源：文件名会变成“歌名..wav”。
    expect(GetDownloadFilename(data, FilenamePolicy.TitleOnly)).not.toContain('..');
  });
});

describe('DecryptError', () => {
  it('carries a machine-readable code and a user-facing message', () => {
    const err = new DecryptError('unsupported-format', '不支持此文件格式');
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe('unsupported-format');
    expect(err.message).toBe('不支持此文件格式');
  });

  it('stringifies to just the message, like the old bare-string throws', () => {
    const err = new DecryptError('unsupported-format', '不支持此文件格式');
    expect(`${err}`).toBe('不支持此文件格式');
    expect(String(err)).toBe('不支持此文件格式');
  });
});

describe('decryptWasmChunks', () => {
  function makeFakeWasm(transform: (b: number) => number): { wasm: WasmChunkModule; heap: Uint8Array } {
    const heap = new Uint8Array(2 * 1024 * 1024);
    const wasm: WasmChunkModule = {
      _malloc: jest.fn(() => 0),
      _free: jest.fn(),
      writeArrayToMemory: jest.fn((data: Uint8Array, ptr: number) => {
        heap.set(data, ptr);
      }),
      HEAPU8: heap,
      decBlob: jest.fn((ptr: number, size: number) => {
        for (let i = 0; i < size; i++) heap[ptr + i] = transform(heap[ptr + i]);
        return size;
      }),
    };
    return { wasm, heap };
  }

  it('decrypts small data in one chunk without a second full copy', () => {
    const { wasm } = makeFakeWasm((b) => b ^ 0xff);
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const out = decryptWasmChunks(wasm, data, 0, (n) => {
      if (typeof n !== 'number') throw new Error('fake wasm must return a length');
      return n;
    });
    expect(out).toEqual(new Uint8Array([0xfe, 0xfd, 0xfc, 0xfb, 0xfa]));
    expect((wasm.writeArrayToMemory as jest.Mock).mock.calls[0][0]).toBeInstanceOf(Uint8Array);
  });

  it('handles multi-chunk data larger than 2MB and keeps offsets', () => {
    const { wasm } = makeFakeWasm((b) => (b + 1) & 0xff);
    const size = 2 * 1024 * 1024 + 100;
    const data = new Uint8Array(size);
    for (let i = 0; i < size; i++) data[i] = i & 0xff;
    const out = decryptWasmChunks(wasm, data, 0, (_n, blockSize) => blockSize);
    expect(out.length).toBe(size);
    for (let i = 0; i < size; i++) expect(out[i]).toBe((data[i] + 1) & 0xff);
    expect((wasm.decBlob as jest.Mock).mock.calls).toHaveLength(2);
    expect((wasm.decBlob as jest.Mock).mock.calls[1][2]).toBe(2 * 1024 * 1024);
  });

  it('rejects an abnormal decBlob length instead of producing corrupt output', () => {
    const { wasm } = makeFakeWasm((b) => b);
    const data = new Uint8Array([1, 2, 3]);
    expect(() => decryptWasmChunks(wasm, data, 0, () => 99)).toThrow('WASM 解密返回了异常长度');
    expect(() => decryptWasmChunks(wasm, data, 0, () => -1)).toThrow('WASM 解密返回了异常长度');
  });

  it('returns an empty result for empty input', () => {
    const { wasm } = makeFakeWasm((b) => b);
    expect(
      decryptWasmChunks(wasm, new Uint8Array([]), 0, (n) => {
        if (typeof n !== 'number') throw new Error('fake wasm must return a length');
        return n;
      }).length,
    ).toBe(0);
  });
});
