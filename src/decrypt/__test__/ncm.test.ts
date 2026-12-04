import { NcmDecrypt, bytesToWordArray, xorWithKeyBox } from '../ncm';
import { DecryptError } from '../common';
import EncHex from 'crypto-js/enc-hex';

const MAGIC = [0x43, 0x54, 0x45, 0x4e, 0x46, 0x44, 0x41, 0x4d]; // CTENFDAM

/** 最小 NCM 壳：8 字节 magic + 2 字节填充，offset 从 10 开始。 */
function makeShell(extraBytes: number): ArrayBuffer {
  const buf = new ArrayBuffer(10 + extraBytes);
  const u8 = new Uint8Array(buf);
  u8.set(MAGIC, 0);
  return buf;
}

describe('decrypt/ncm bounds checks', () => {
  it('rejects a file shorter than the magic header', () => {
    expect(() => new NcmDecrypt(new ArrayBuffer(4), 'test')).toThrow(DecryptError);
    expect(() => new NcmDecrypt(new ArrayBuffer(4), 'test')).toThrow('文件已损坏/不完整');
  });

  it('rejects a file with a wrong magic header', () => {
    const buf = new ArrayBuffer(16);
    expect(() => new NcmDecrypt(buf, 'test')).toThrow('此ncm文件已损坏');
  });

  it('_getKeyData throws on a truncated key length', () => {
    const buf = makeShell(4);
    const view = new DataView(buf);
    view.setUint32(10, 0xfffffff0, true); // keyLen 远超文件
    const dec = new NcmDecrypt(buf, 'test');
    expect(() => dec._getKeyData()).toThrow(DecryptError);
    expect(() => dec._getKeyData()).toThrow('文件已损坏/不完整');
  });

  it('_getMetaData throws on a truncated meta length', () => {
    const buf = makeShell(4);
    const view = new DataView(buf);
    view.setUint32(10, 0xfffffff0, true);
    const dec = new NcmDecrypt(buf, 'test');
    expect(() => dec._getMetaData()).toThrow('文件已损坏/不完整');
  });

  it('_getMetaData returns {} for a zero meta length', () => {
    const buf = makeShell(4);
    const view = new DataView(buf);
    view.setUint32(10, 0, true);
    const dec = new NcmDecrypt(buf, 'test');
    expect(dec._getMetaData()).toEqual({});
  });

  it('_getAudio throws when the cover-length jump runs past the end', () => {
    const buf = makeShell(16);
    const view = new DataView(buf);
    view.setUint32(10 + 5, 0xfffffff0, true); // offset+5 处的封面长度
    const dec = new NcmDecrypt(buf, 'test');
    const keyBox = new Uint8Array(256);
    expect(() => dec._getAudio(keyBox)).toThrow('文件已损坏/不完整');
  });

  it('_getAudio throws when fewer than 9 header bytes remain', () => {
    const buf = makeShell(4); // offset=10，只剩 4 字节，不够读 offset+5 处的长度
    const dec = new NcmDecrypt(buf, 'test');
    const keyBox = new Uint8Array(256);
    expect(() => dec._getAudio(keyBox)).toThrow('文件已损坏/不完整');
  });
});

describe('bytesToWordArray', () => {
  it('round-trips bytes through hex, including non-multiple-of-4 lengths', () => {
    for (const bytes of [
      new Uint8Array([]),
      new Uint8Array([0x01]),
      new Uint8Array([0x01, 0x02, 0x03]),
      new Uint8Array([0x01, 0x02, 0x03, 0x04]),
      new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01]),
    ]) {
      const wa = bytesToWordArray(bytes);
      expect(wa.sigBytes).toBe(bytes.length);
      expect(wa.toString(EncHex)).toBe(Buffer.from(bytes).toString('hex'));
    }
  });
});

describe('xorWithKeyBox', () => {
  function naive(audio: Uint8Array, keyBox: Uint8Array): Uint8Array {
    const out = new Uint8Array(audio);
    for (let i = 0; i < out.length; i++) out[i] ^= keyBox[i & 0xff];
    return out;
  }

  it('matches the naive per-byte loop for many lengths and alignments', () => {
    const keyBox = new Uint8Array(256);
    for (let i = 0; i < 256; i++) keyBox[i] = (i * 37 + 11) & 0xff;
    for (const len of [0, 1, 2, 3, 4, 5, 7, 8, 15, 16, 17, 100, 255, 256, 257, 1000, 4097]) {
      for (const byteOffset of [0, 1, 2, 3, 4]) {
        const backing = new Uint8Array(len + 8);
        for (let i = 0; i < backing.length; i++) backing[i] = (i * 13 + 5) & 0xff;
        const audio = new Uint8Array(backing.buffer, byteOffset, len);
        const expected = naive(audio, keyBox);
        xorWithKeyBox(audio, keyBox);
        expect(audio).toEqual(expected);
      }
    }
  });

  it('is a no-op for empty input', () => {
    const audio = new Uint8Array([]);
    xorWithKeyBox(audio, new Uint8Array(256));
    expect(audio.length).toBe(0);
  });
});
