import { BytesHasPrefix, GetArrayBuffer, SniffAudioExt } from '@/decrypt/utils';
import { DecryptResult } from '@/decrypt/entity';
import { DecryptKgmWasm } from '@/decrypt/kgm_wasm';
import { DecryptError, assembleDecryptResult } from '@/decrypt/common';

//prettier-ignore
const VprHeader = [
  0x05, 0x28, 0xBC, 0x96, 0xE9, 0xE4, 0x5A, 0x43,
  0x91, 0xAA, 0xBD, 0xD0, 0x7A, 0xF5, 0x36, 0x31
]
//prettier-ignore
const KgmHeader = [
  0x7C, 0xD5, 0x32, 0xEB, 0x86, 0x02, 0x7F, 0x4B,
  0xA8, 0xAF, 0xA6, 0x8E, 0x0F, 0xFF, 0x99, 0x14
]

export async function Decrypt(file: File, raw_filename: string, raw_ext: string): Promise<DecryptResult> {
  const oriData = await GetArrayBuffer(file);
  if (raw_ext === 'vpr') {
    if (!BytesHasPrefix(new Uint8Array(oriData), VprHeader)) throw Error('Not a valid vpr file!');
  } else {
    if (!BytesHasPrefix(new Uint8Array(oriData), KgmHeader)) throw Error('Not a valid kgm(a) file!');
  }
  if (!globalThis.WebAssembly) {
    throw new DecryptError('wasm-unavailable', '当前环境不支持 WebAssembly，无法解密 KGM 文件');
  }
  const kgmDecrypted = await DecryptKgmWasm(oriData, raw_ext);
  if (!kgmDecrypted.success) {
    throw new Error(kgmDecrypted.error || '(unknown error)');
  }
  const musicDecoded = kgmDecrypted.data;
  console.log('kgm wasm decoder suceeded');

  const ext = SniffAudioExt(musicDecoded);
  return assembleDecryptResult(musicDecoded, raw_filename, ext);
}
