import { Decrypt as decryptNcmCache } from '../ncmcache';
import { DecryptError } from '../common';
import { parseBlob as metaParseBlobOrig } from 'music-metadata-browser';

jest.mock('music-metadata-browser', () => ({
  parseBlob: jest.fn(),
}));

const metaParseBlob = metaParseBlobOrig as jest.MockedFunction<typeof metaParseBlobOrig>;

/** ncmcache 是逐字节异或 163：先异或再包，解密后就是原文。 */
function encodeCache(plain: Uint8Array): Uint8Array {
  const out = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) out[i] = plain[i] ^ 163;
  return out;
}

describe('decrypt/ncmcache', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    metaParseBlob.mockResolvedValue({
      common: { title: 'Cached Song', artist: 'Cached Singer', album: 'Cached Album' },
      native: {},
      format: {},
      quality: {},
    } as never);
  });

  it('decrypts an ID3 mp3 cache file', async () => {
    const plain = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const result = await decryptNcmCache(new Blob([encodeCache(plain)]), 'test', 'uc');
    expect(result.ext).toBe('mp3');
    expect(result.mime).toBe('audio/mpeg');
    expect(result.title).toBe('Cached Song');
    const out = new Uint8Array(await result.blob.arrayBuffer());
    expect(out).toEqual(plain);
  });

  it('throws when no audio format can be sniffed, instead of returning the encrypted file', async () => {
    const plain = new Uint8Array([0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]);
    await expect(decryptNcmCache(new Blob([encodeCache(plain)]), 'test', 'uc')).rejects.toThrow(DecryptError);
    await expect(decryptNcmCache(new Blob([encodeCache(plain)]), 'test', 'uc')).rejects.toThrow(
      '无法识别解密后的音频格式',
    );
  });
});
