import { Decrypt as RawDecrypt } from '@/decrypt/raw';
import { DecryptResult } from '@/decrypt/entity';
import { BytesHasPrefix, GetArrayBuffer } from '@/decrypt/utils';
import { assembleDecryptResult } from '@/decrypt/common';

const MagicHeader = [0x69, 0x66, 0x6d, 0x74];
const MagicHeader2 = [0xfe, 0xfe, 0xfe, 0xfe];
// 注意：值不带点。以前带点（'.wav'）时 AudioMimeType 查不到、下载文件名会变成“歌名..wav”。
export const XmFileTypeMap: Record<string, string> = {
  ' WAV': 'wav',
  FLAC: 'flac',
  ' MP3': 'mp3',
  ' A4M': 'm4a',
};

export async function Decrypt(file: File, raw_filename: string, raw_ext: string): Promise<DecryptResult> {
  const oriData = new Uint8Array(await GetArrayBuffer(file));
  if (!BytesHasPrefix(oriData, MagicHeader) || !BytesHasPrefix(oriData.slice(8, 12), MagicHeader2)) {
    if (raw_ext === 'xm') {
      throw Error('此xm文件已损坏');
    } else {
      return await RawDecrypt(file, raw_filename, raw_ext, true);
    }
  }

  let typeText = new TextDecoder().decode(oriData.slice(4, 8));
  if (!XmFileTypeMap.hasOwnProperty(typeText)) {
    throw Error('未知的.xm文件类型');
  }

  let key = oriData[0xf];
  let dataOffset = oriData[0xc] | (oriData[0xd] << 8) | (oriData[0xe] << 16);
  let audioData = oriData.slice(0x10);
  let lenAudioData = audioData.length;
  for (let cur = dataOffset; cur < lenAudioData; ++cur) audioData[cur] = (audioData[cur] - key) ^ 0xff;

  const ext = XmFileTypeMap[typeText];
  return assembleDecryptResult(audioData, raw_filename, ext, {
    separator: raw_filename.indexOf('_') === -1 ? '-' : '_',
    rawExt: 'xm',
    adjustMeta:
      ext === 'wav'
        ? (meta) => {
            //todo:未知的编码方式
            console.info(meta.common);
            meta.common.album = '';
            meta.common.artist = '';
            meta.common.title = '';
          }
        : undefined,
  });
}
