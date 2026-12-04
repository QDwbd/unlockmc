import { GetArrayBuffer, SniffAudioExt, SplitFilename } from '@/decrypt/utils';

import { Decrypt as QmcDecrypt, HandlerMap } from '@/decrypt/qmc';
import { DecryptQmcWasm } from '@/decrypt/qmc_wasm';

import { DecryptResult } from '@/decrypt/entity';
import { DecryptError, assembleDecryptResult } from '@/decrypt/common';

export async function Decrypt(file: Blob, raw_filename: string, raw_ext: string): Promise<DecryptResult> {
  const buffer = await GetArrayBuffer(file);

  let musicDecoded = new Uint8Array();
  if (globalThis.WebAssembly) {
    console.log('qmc: using wasm decoder');

    const qmcDecrypted = await DecryptQmcWasm(buffer, raw_ext);
    // 若 wasm 失败，使用 js 再尝试一次
    if (qmcDecrypted.success) {
      musicDecoded = qmcDecrypted.data;
      console.log('qmc wasm decoder suceeded');
    } else {
      throw new Error(qmcDecrypted.error || '(unknown error)');
    }
  } else {
    throw new DecryptError('wasm-unavailable', '当前环境不支持 WebAssembly，无法解密 QQ 音乐缓存文件');
  }

  let ext = SniffAudioExt(musicDecoded, '');
  const newName = SplitFilename(raw_filename);
  if (ext !== '' || newName.ext === 'mp3') {
    return assembleDecryptResult(musicDecoded, raw_filename, ext);
  } else if (newName.ext in HandlerMap) {
    const audioBlob = new Blob([musicDecoded], { type: 'application/octet-stream' });
    return QmcDecrypt(audioBlob, newName.name, newName.ext);
  } else {
    throw new DecryptError('unsupported-format', '不支持的QQ音乐缓存格式');
  }
}
