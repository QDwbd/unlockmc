import { AudioMimeType, GetArrayBuffer, SniffAudioExt } from '@/decrypt/utils';

import { DecryptResult } from '@/decrypt/entity';
import { assembleDecryptResultFromBlob } from '@/decrypt/common';

export async function Decrypt(
  file: Blob,
  raw_filename: string,
  raw_ext: string,
  detect: boolean = true,
): Promise<DecryptResult> {
  let ext = raw_ext;
  let audioBlob = file;
  if (detect) {
    const buffer = new Uint8Array(await GetArrayBuffer(file));
    ext = SniffAudioExt(buffer, raw_ext);
    if (ext !== raw_ext) audioBlob = new Blob([buffer], { type: AudioMimeType[ext] });
  }
  return assembleDecryptResultFromBlob(audioBlob, raw_filename, ext);
}
