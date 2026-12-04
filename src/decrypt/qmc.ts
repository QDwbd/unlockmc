import { AudioMimeType, GetArrayBuffer, SniffAudioExt } from '@/decrypt/utils';

import { DecryptResult } from '@/decrypt/entity';
import { DecryptQmcWasm } from '@/decrypt/qmc_wasm';
import { DecryptError } from '@/decrypt/common';
import { extractQQMusicMeta } from '@/utils/qm_meta';

interface Handler {
  ext: string;
  version: number;
}

export const HandlerMap: Record<string, Handler> = {
  mgg: { ext: 'ogg', version: 2 },
  mgg0: { ext: 'ogg', version: 2 },
  mggl: { ext: 'ogg', version: 2 },
  mgg1: { ext: 'ogg', version: 2 },
  mflac: { ext: 'flac', version: 2 },
  mflac0: { ext: 'flac', version: 2 },
  mflach: { ext: 'flac', version: 2 },
  mmp4: { ext: 'mp4', version: 2 },

  // qmcflac / qmcogg:
  // 有可能是 v2 加密但混用同一个后缀名。
  qmcflac: { ext: 'flac', version: 2 },
  qmcogg: { ext: 'ogg', version: 2 },

  qmc0: { ext: 'mp3', version: 2 },
  qmc2: { ext: 'ogg', version: 2 },
  qmc3: { ext: 'mp3', version: 2 },
  qmc4: { ext: 'ogg', version: 2 },
  qmc6: { ext: 'ogg', version: 2 },
  qmc8: { ext: 'ogg', version: 2 },
  bkcmp3: { ext: 'mp3', version: 1 },
  bkcm4a: { ext: 'm4a', version: 1 },
  bkcflac: { ext: 'flac', version: 1 },
  bkcwav: { ext: 'wav', version: 1 },
  bkcape: { ext: 'ape', version: 1 },
  bkcogg: { ext: 'ogg', version: 1 },
  bkcwma: { ext: 'wma', version: 1 },
  tkm: { ext: 'm4a', version: 1 },
  '666c6163': { ext: 'flac', version: 1 },
  '6d7033': { ext: 'mp3', version: 1 },
  '6f6767': { ext: 'ogg', version: 1 },
  '6d3461': { ext: 'm4a', version: 1 },
  '776176': { ext: 'wav', version: 1 },
};

// QMC v1（静态密钥）加密：64 字节密钥表，按字节偏移查表异或。
// 下标先把偏移折进 [0, 128)，上半区再镜像折回 [0, 64)，偏移超过 0x7FFF 时对 0x7FFF 取模。
// 已用 testdata/qmc0_static_raw.bin -> qmc0_static_target.bin 验证：65536 字节全部一致。
export const QMC_V1_STATIC_KEY: ReadonlyArray<number> = [
  0xc3, 0x4a, 0xd6, 0xca, 0x90, 0x67, 0xf7, 0x52, 0xd8, 0xa1, 0x66, 0x62, 0x9f, 0x5b, 0x09, 0x00, 0xc3, 0x5e, 0x95,
  0x23, 0x9f, 0x13, 0x11, 0x7e, 0xd8, 0x92, 0x3f, 0xbc, 0x90, 0xbb, 0x74, 0x0e, 0xc3, 0x47, 0x74, 0x3d, 0x90, 0xaa,
  0x3f, 0x51, 0xd8, 0xf4, 0x11, 0x84, 0x9f, 0xde, 0x95, 0x1d, 0xc3, 0xc6, 0x09, 0xd5, 0x9f, 0xfa, 0x66, 0xf9, 0xd8,
  0xf0, 0xf7, 0xa0, 0x90, 0xa1, 0xd6, 0xf3,
];

export function decryptQmcV1(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    let index = (i > 0x7fff ? i % 0x7fff : i) & 0x7f;
    if (index > 0x3f) index = (0x80 - index) & 0x3f;
    out[i] = data[i] ^ QMC_V1_STATIC_KEY[index];
  }
  return out;
}

export async function Decrypt(file: Blob, raw_filename: string, raw_ext: string): Promise<DecryptResult> {
  if (!(raw_ext in HandlerMap)) throw new DecryptError('unsupported-format', `Qmc cannot handle type: ${raw_ext}`);
  const handler = HandlerMap[raw_ext];
  let { version } = handler;

  const fileBuffer = await GetArrayBuffer(file);
  let musicDecoded = new Uint8Array();
  let musicID: number | string | undefined;

  if (version === 1) {
    musicDecoded = decryptQmcV1(new Uint8Array(fileBuffer));
  } else if (globalThis.WebAssembly) {
    const v2Decrypted = await DecryptQmcWasm(fileBuffer, raw_ext);
    if (v2Decrypted.success) {
      musicDecoded = v2Decrypted.data;
      musicID = v2Decrypted.songId;
      console.log('qmc wasm decoder suceeded');
    } else {
      // v2 检测失败时，降级到 v1 静态密钥再试一次（qmc0/qmc3 等后缀 v1/v2 混用）。
      // 只有解密结果能嗅探出已知音频头才算降级成功，否则抛原始 v2 错误，绝不产空文件。
      const fallback = decryptQmcV1(new Uint8Array(fileBuffer));
      if (SniffAudioExt(fallback, '')) {
        musicDecoded = fallback;
        console.log('qmc wasm decoder failed, fallback to v1 static cipher succeeded');
      } else {
        throw new Error(v2Decrypted.error || '(unknown error)');
      }
    }
  } else {
    throw new DecryptError('wasm-unavailable', '当前环境不支持 WebAssembly，无法解密 QMC v2 文件');
  }

  const ext = SniffAudioExt(musicDecoded, handler.ext);
  const mime = AudioMimeType[ext];

  const { album, artist, imgUrl, blob, title } = await extractQQMusicMeta(
    new Blob([musicDecoded], { type: mime }),
    raw_filename,
    ext,
    musicID,
  );

  return {
    title: title,
    artist: artist,
    ext: ext,
    album: album,
    picture: imgUrl,
    file: URL.createObjectURL(blob),
    blob: blob,
    mime: mime,
  };
}
