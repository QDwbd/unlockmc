import { Decrypt as RawDecrypt } from './raw';
import { GetArrayBuffer } from '@/decrypt/utils';
import { DecryptResult } from '@/decrypt/entity';

const segmentSize = 0x20;

function isPrintableAsciiChar(ch: number) {
  return ch >= 0x20 && ch <= 0x7e;
}

function isUpperHexChar(ch: number) {
  return (ch >= 0x30 && ch <= 0x39) || (ch >= 0x41 && ch <= 0x46);
}

/**
 * @param {Buffer} data
 * @param {Buffer} key
 * @param {boolean} copy
 * @returns Buffer
 */
function decryptSegment(data: Uint8Array, key: Uint8Array) {
  for (let i = 0; i < data.byteLength; i++) {
    data[i] -= key[i % segmentSize];
  }
  return Buffer.from(data);
}

/** 解密后的数据是否像一个合法 WAV 头（RIFF + WAVEfmt + 合法的 fmt 块大小）。 */
export function isValidWavHeader(data: Uint8Array): boolean {
  if (data.length < 0x24) return false;
  const header = Buffer.from(data.buffer, data.byteOffset, Math.min(data.length, 0x100));
  if (header.slice(0, 4).compare(Buffer.from('RIFF', 'ascii')) !== 0) return false;
  if (header.slice(8, 16).compare(Buffer.from('WAVEfmt ', 'ascii')) !== 0) return false;
  const fmtChunkSize = header.readUInt32LE(0x10);
  if (![16, 18, 40].includes(fmtChunkSize)) return false;
  const firstDataChunkOffset = 0x14 + fmtChunkSize;
  if (firstDataChunkOffset + 4 > header.length) return false;
  if (!header.slice(firstDataChunkOffset, firstDataChunkOffset + 4).every(isPrintableAsciiChar)) return false;
  // 下一个 chunk 的名字（如果落在头 0x100 字节内）也得是可打印 ASCII。
  if (firstDataChunkOffset + 8 <= header.length) {
    const secondDataChunkOffset = firstDataChunkOffset + 8 + header.readUInt32LE(firstDataChunkOffset + 4);
    if (secondDataChunkOffset + 4 <= header.length) {
      if (!header.slice(secondDataChunkOffset, secondDataChunkOffset + 4).every(isPrintableAsciiChar)) return false;
    }
  }
  return true;
}

/**
 * 从文件里筛出候选密钥：每 32 字节一段，全是大写十六进制字符的段才可能是密钥，
 * 再用它试解文件头，通过 WAV 头校验的才算候选。
 *
 * 注意：decryptSegment 会原地改写传入的头，所以每个候选都要用原始头的全新拷贝
 * 去试——以前复用同一份头，第一个候选试完头就被改坏了，后面的候选永远验不过。
 */
export function discoverMg3dKeys(buf: Uint8Array): string[] {
  const header = buf.slice(0, 0x100);
  const possibleKeys: string[] = [];

  for (let i = segmentSize; i < segmentSize * 20; i += segmentSize) {
    const possibleKey = buf.slice(i, i + segmentSize);
    if (!possibleKey.every(isUpperHexChar)) continue;

    const tempHeader = decryptSegment(header.slice(), possibleKey);
    if (!isValidWavHeader(tempHeader)) continue;

    possibleKeys.push(Buffer.from(possibleKey).toString('ascii'));
  }

  return possibleKeys;
}

/** 用指定密钥解密一份完整拷贝，并校验解密后的 WAV 头是否完整合法。 */
export function tryDecryptMg3dWithKey(buf: Uint8Array, key: string): Uint8Array | null {
  const decryptionKey = Buffer.from(key, 'ascii');
  const trial = Buffer.from(buf);
  decryptSegment(trial, decryptionKey);
  if (!isValidWavHeader(trial)) return null;
  return trial;
}

export async function Decrypt(file: File, raw_filename: string): Promise<DecryptResult> {
  const buf = new Uint8Array(await GetArrayBuffer(file));

  // 咪咕编码的 WAV 文件有很多“空洞”内容，尝试密钥。
  const possibleKeys = discoverMg3dKeys(buf);

  if (possibleKeys.length <= 0) {
    throw new Error(`ERROR: no suitable key discovered`);
  }

  // 不要只取 possibleKeys[0]：逐个试解密整份文件，第一个完整合法的才用。
  for (const key of possibleKeys) {
    const musicData = tryDecryptMg3dWithKey(buf, key);
    if (!musicData) continue;
    const musicBlob = new Blob([musicData], { type: 'audio/x-wav' });
    return await RawDecrypt(musicBlob, raw_filename, 'wav', false);
  }

  throw new Error(`ERROR: no suitable key discovered`);
}
