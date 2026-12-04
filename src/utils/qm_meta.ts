import { IAudioMetadata, parseBlob as metaParseBlob } from 'music-metadata-browser';
import iconv from 'iconv-lite';

import {
  GetCoverFromFile,
  GetImageFromURL,
  GetMetaFromFile,
  WriteMetaToFlac,
  WriteMetaToMp3,
  AudioMimeType,
  split_regex,
} from '@/decrypt/utils';

interface MetaResult {
  title: string;
  artist: string;
  album: string;
  imgUrl: string;
  blob: Blob;
}

const fromGBK = (text?: string) => iconv.decode(Buffer.from(text || ''), 'gbk');

/**
 *
 * @param musicBlob 音乐文件（解密后）
 * @param name 文件名
 * @param ext 原始后缀名
 * @returns Promise
 */
export async function extractQQMusicMeta(musicBlob: Blob, name: string, ext: string): Promise<MetaResult> {
  const musicMeta = await metaParseBlob(musicBlob);
  for (let metaIdx in musicMeta.native) {
    if (!musicMeta.native.hasOwnProperty(metaIdx)) continue;
    if (musicMeta.native[metaIdx].some((item) => item.id === 'TCON' && item.value === '(12)')) {
      console.warn('try using gbk encoding to decode meta');
      // 注意：不要先把 artist 置空再解码——旧代码 `artist = ''; fromGBK('')` 恒为空，
      // 该分支是死代码；去掉置空后，无 artists 数组时解码原 artist 字符串，有则解码数组。
      if (!musicMeta.common.artists) {
        musicMeta.common.artist = fromGBK(musicMeta.common.artist);
      } else {
        musicMeta.common.artist = musicMeta.common.artists.map(fromGBK).join();
      }
      musicMeta.common.title = fromGBK(musicMeta.common.title);
      musicMeta.common.album = fromGBK(musicMeta.common.album);
    }
  }

  const info = GetMetaFromFile(name, musicMeta.common.title, musicMeta.common.artist);
  info.artist = info.artist || '';

  const imageURL = GetCoverFromFile(musicMeta);

  return {
    title: info.title,
    artist: info.artist,
    album: musicMeta.common.album || '',
    imgUrl: imageURL,
    blob: await writeMetaToAudioFile({
      title: info.title,
      artists: info.artist.split(split_regex),
      ext,
      imageURL,
      musicMeta,
      blob: musicBlob,
    }),
  };
}

interface NewAudioMeta {
  title: string;
  artists: string[];
  ext: string;

  musicMeta: IAudioMetadata;

  blob: Blob;
  imageURL: string;
}

async function writeMetaToAudioFile(info: NewAudioMeta): Promise<Blob> {
  try {
    // imageURL 为空（本地无封面）时不请求，避免 fetch('') 误请求当前页面。
    const imageInfo = info.imageURL ? await GetImageFromURL(info.imageURL) : undefined;
    if (info.imageURL && !imageInfo) {
      console.warn('获取图像失败');
    }
    const newMeta = { picture: imageInfo?.buffer, title: info.title, artists: info.artists };
    const buffer = Buffer.from(await info.blob.arrayBuffer());
    const mime = AudioMimeType[info.ext] || AudioMimeType.mp3;
    if (info.ext === 'mp3') {
      return new Blob([WriteMetaToMp3(buffer, newMeta, info.musicMeta)], { type: mime });
    } else if (info.ext === 'flac') {
      return new Blob([WriteMetaToFlac(buffer, newMeta, info.musicMeta)], { type: mime });
    } else {
      console.info('writing metadata for ' + info.ext + ' is not being supported for now');
    }
  } catch (e) {
    console.warn('Error while appending cover image to file ' + e);
  }
  return info.blob;
}
