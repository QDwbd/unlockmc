import { Decrypt as decryptMg3d, discoverMg3dKeys, tryDecryptMg3dWithKey, isValidWavHeader } from '../mg3d';
import { parseBlob as metaParseBlobOrig } from 'music-metadata-browser';

jest.mock('music-metadata-browser', () => ({
  parseBlob: jest.fn(),
}));

const metaParseBlob = metaParseBlobOrig as jest.MockedFunction<typeof metaParseBlobOrig>;

const KEY = '0123456789ABCDEF0123456789ABCDEF';
const DECOY = 'FEDCBA9876543210FEDCBA9876543210';

/** 最小 WAV 明文：44 字节头 + 正文填 0xFF（避免密文里到处是密钥花纹）。 */
function makePlainWav(): Buffer {
  const buf = Buffer.alloc(0x200, 0);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(0x200 - 8, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 0x10);
  buf.writeUInt16LE(1, 0x14);
  buf.writeUInt16LE(1, 0x16);
  buf.writeUInt32LE(44100, 0x18);
  buf.writeUInt32LE(88200, 0x1c);
  buf.writeUInt16LE(2, 0x20);
  buf.writeUInt16LE(16, 0x22);
  buf.write('data', 0x24);
  buf.writeUInt32LE(0x1000, 0x28);
  buf.fill(0xff, 0x40, 0x100);
  return buf;
}

/** 咪咕加密：每字节加上 32 字节 ASCII 密钥（循环）；再把诱饵密钥和真密钥以明文嵌进“空洞”。 */
function makeMg3dFile(): { encrypted: Buffer; plain: Buffer } {
  const plain = makePlainWav();
  const key = Buffer.from(KEY, 'ascii');
  const encrypted = Buffer.from(plain);
  for (let i = 0; i < encrypted.length; i++) encrypted[i] = (encrypted[i] + key[i % 32]) & 0xff;
  Buffer.from(DECOY, 'ascii').copy(encrypted, 0x100);
  key.copy(encrypted, 0x120);
  return { encrypted, plain };
}

describe('decrypt/mg3d', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    metaParseBlob.mockResolvedValue({
      common: { title: '', artist: '', album: '' },
      native: {},
      format: {},
      quality: {},
    } as never);
  });

  it('finds the true key even when a decoy key comes first in the file', () => {
    const { encrypted } = makeMg3dFile();
    const keys = discoverMg3dKeys(new Uint8Array(encrypted));
    expect(keys.length).toBeGreaterThan(0);
    expect(keys[0]).toBe(KEY);
    expect(keys).not.toContain(DECOY);
  });

  it('decrypts a file whose decoy key precedes the true key (old code found no key)', async () => {
    const { encrypted, plain } = makeMg3dFile();
    const result = await decryptMg3d(new Blob([encrypted]) as File, 'Singer - Song');
    expect(result.ext).toBe('wav');
    const out = Buffer.from(await result.blob.arrayBuffer());
    expect(out.slice(0, 0x100)).toEqual(plain.slice(0, 0x100));
  });

  it('tryDecryptMg3dWithKey rejects a wrong key and accepts the true key', () => {
    const { encrypted, plain } = makeMg3dFile();
    expect(tryDecryptMg3dWithKey(new Uint8Array(encrypted), DECOY)).toBeNull();
    const ok = tryDecryptMg3dWithKey(new Uint8Array(encrypted), KEY);
    expect(ok).not.toBeNull();
    expect(Buffer.from(ok as Uint8Array).slice(0, 0x100)).toEqual(plain.slice(0, 0x100));
  });

  it('isValidWavHeader rejects garbage and accepts a real WAV header', () => {
    expect(isValidWavHeader(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(isValidWavHeader(new Uint8Array(makePlainWav()))).toBe(true);
  });

  it('throws when no key can be found', async () => {
    const garbage = new Blob([new Uint8Array(0x200).fill(0x07)]);
    await expect(decryptMg3d(garbage as File, 'test')).rejects.toThrow('no suitable key discovered');
  });
});
