import { GetArrayBuffer } from '@/decrypt/utils';

import { DecryptResult } from '@/decrypt/entity';
import { DecryptError, assembleDecryptResult, sniffAudioExtOrThrow } from '@/decrypt/common';

export async function Decrypt(file: Blob, raw_filename: string, raw_ext: string): Promise<DecryptResult> {
  const buffer = new Uint8Array(await GetArrayBuffer(file));
  for (let i = 0; i < buffer.length; i++) {
    buffer[i] ^= 163;
  }
  // 嗅探不到已知音频头时直接抛错：绝不能把还没解密的原文件当解密结果返回。
  const ext = sniffAudioExtOrThrow(buffer);
  return assembleDecryptResult(buffer, raw_filename, ext);
}
