import {
  AudioMimeType,
  BytesHasPrefix,
  GetArrayBuffer,
  GetImageFromURL,
  GetMetaFromFile,
  IMusicMeta,
  SniffAudioExt,
  WriteMetaToFlac,
  WriteMetaToMp3,
} from '@/decrypt/utils';
import { parseBlob as metaParseBlob } from 'music-metadata-browser';
import jimp from 'jimp';

import AES from 'crypto-js/aes';
import PKCS7 from 'crypto-js/pad-pkcs7';
import ModeECB from 'crypto-js/mode-ecb';
import WordArray from 'crypto-js/lib-typedarrays';
import Base64 from 'crypto-js/enc-base64';
import EncUTF8 from 'crypto-js/enc-utf8';
import EncHex from 'crypto-js/enc-hex';
import CryptoJS from 'crypto-js/core';

import { DecryptResult } from '@/decrypt/entity';
import { DecryptError } from '@/decrypt/common';
import { storage } from '@/utils/storage';

const CORE_KEY = EncHex.parse('687a4852416d736f356b496e62617857');
const META_KEY = EncHex.parse('2331346C6A6B5F215C5D2630553C2728');
const MagicHeader = [0x43, 0x54, 0x45, 0x4e, 0x46, 0x44, 0x41, 0x4d];

export async function Decrypt(file: File, raw_filename: string, _: string): Promise<DecryptResult> {
  return new NcmDecrypt(await GetArrayBuffer(file), raw_filename).decrypt();
}

interface NcmMusicMeta {
  //musicId: number
  musicName?: string;
  artist?: Array<string | number>[];
  format?: string;
  album?: string;
  albumPic?: string;
}

interface NcmDjMeta {
  mainMusic: NcmMusicMeta;
}

/**
 * 把字节数组打包成 crypto-js 的 WordArray。
 *
 * 注意不能写 WordArray.create(bytes)：@types/crypto-js 4.0 的 create() 只声明了
 * number[] 入参（传 Uint8Array 会报类型错，这就是原来两处 @ts-ignore 的原因），
 * 而运行时 create() 虽然接受 TypedArray，但直接传 number[] 又会把每个字节当成一个
 * 32 位字——所以这里按 crypto-js 的字节拼字规则手动打包，并显式传 sigBytes。
 */
export function bytesToWordArray(bytes: Uint8Array): WordArray {
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    words[i >>> 2] |= bytes[i] << (24 - (i % 4) * 8);
  }
  return WordArray.create(words, bytes.length);
}

/**
 * 用 256 字节 keyBox 对音频做异或（NCM 的 RC4 式 keyBox，周期 256 字节）。
 *
 * 快路径：keyBox 长度为 256、数据量够大、且音频视图的 byteOffset 能被 4 整除时，
 * 按 4 字节一组用 Uint32 异或；key 字的下标是 (字节偏移 >>> 2) & 63，与逐字节的
 * (偏移 & 0xff) >>> 2 一致，两端都用同平台字节序的 Uint32 视图，逐字异或等价于逐字节异或。
 * 不能对齐/长度不足时回退到逐字节循环，结果完全一致。
 */
export function xorWithKeyBox(audioData: Uint8Array, keyBox: Uint8Array): void {
  const len = audioData.length;
  if (len === 0 || keyBox.length === 0) return;
  let i = 0;
  // 快路径要求两个对齐同时成立：Uint32 视图要求 buffer 内偏移能被 4 整除，
  // 密钥字下标 (偏移 >>> 2) & 63 要求音频内偏移能被 4 整除；
  // 音频起点 byteOffset % 4 不为 0 时两者永远对不上，只能走逐字节循环。
  if (keyBox.length === 256 && len >= 4 && audioData.byteOffset % 4 === 0) {
    const keyWords = new Uint32Array(64);
    const keyView = new DataView(keyBox.buffer, keyBox.byteOffset, keyBox.byteLength);
    for (let k = 0; k < 64; k++) keyWords[k] = keyView.getUint32(k * 4, true);
    // 先逐字节处理到 4 字节对齐处（此时 buffer 偏移仍对齐）。
    while (i < len && i % 4 !== 0) {
      audioData[i] ^= keyBox[i & 0xff];
      i++;
    }
    const wordCount = (len - i) >> 2;
    if (wordCount > 0) {
      const audioWords = new Uint32Array(audioData.buffer, audioData.byteOffset + i, wordCount);
      const firstWordIndex = (i >>> 2) & 63;
      for (let w = 0; w < wordCount; w++) {
        audioWords[w] ^= keyWords[(firstWordIndex + w) & 63];
      }
      i += wordCount * 4;
    }
  }
  for (; i < len; i++) audioData[i] ^= keyBox[i & 0xff];
}

export class NcmDecrypt {
  raw: ArrayBuffer;
  view: DataView;
  offset: number = 0;
  filename: string;
  format: string = '';
  mime: string = '';
  audio?: Uint8Array;
  blob?: Blob;
  oriMeta?: NcmMusicMeta;
  newMeta?: IMusicMeta;
  image?: { mime: string; buffer: ArrayBuffer; url: string };

  constructor(buf: ArrayBuffer, filename: string) {
    if (buf.byteLength < 8) throw new DecryptError('corrupt-file', '文件已损坏/不完整');
    const prefix = new Uint8Array(buf, 0, 8);
    if (!BytesHasPrefix(prefix, MagicHeader)) throw Error('此ncm文件已损坏');
    this.offset = 10;
    this.raw = buf;
    this.view = new DataView(buf);
    this.filename = filename;
  }

  /** 读长度字段后校验：接下来的 bytes 字节必须在文件内，否则文件已损坏/不完整。 */
  private ensureAvailable(bytes: number): void {
    if (this.offset + bytes > this.raw.byteLength) {
      throw new DecryptError('corrupt-file', '文件已损坏/不完整');
    }
  }

  _getKeyData(): Uint8Array {
    this.ensureAvailable(4);
    const keyLen = this.view.getUint32(this.offset, true);
    this.offset += 4;
    this.ensureAvailable(keyLen);
    const cipherText = new Uint8Array(this.raw, this.offset, keyLen).map((uint8) => uint8 ^ 0x64);
    this.offset += keyLen;

    const plainText = AES.decrypt(
      CryptoJS.lib.CipherParams.create({ ciphertext: bytesToWordArray(cipherText) }),
      CORE_KEY,
      { mode: ModeECB, padding: PKCS7 },
    );

    const result = new Uint8Array(plainText.sigBytes);

    const words = plainText.words;
    const sigBytes = plainText.sigBytes;
    for (let i = 0; i < sigBytes; i++) {
      result[i] = (words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
    }

    return result.slice(17);
  }

  _getKeyBox(): Uint8Array {
    const keyData = this._getKeyData();
    const box = new Uint8Array(Array(256).keys());

    const keyDataLen = keyData.length;

    let j = 0;

    for (let i = 0; i < 256; i++) {
      j = (box[i] + j + keyData[i % keyDataLen]) & 0xff;
      [box[i], box[j]] = [box[j], box[i]];
    }

    return box.map((_, i, arr) => {
      i = (i + 1) & 0xff;
      const si = arr[i];
      const sj = arr[(i + si) & 0xff];
      return arr[(si + sj) & 0xff];
    });
  }

  _getMetaData(): NcmMusicMeta {
    this.ensureAvailable(4);
    const metaDataLen = this.view.getUint32(this.offset, true);
    this.offset += 4;
    if (metaDataLen === 0) return {};
    this.ensureAvailable(metaDataLen);
    if (metaDataLen < 22) throw new DecryptError('corrupt-file', '文件已损坏/不完整');

    const cipherText = new Uint8Array(this.raw, this.offset, metaDataLen).map((data) => data ^ 0x63);
    this.offset += metaDataLen;

    const metaBase64 = bytesToWordArray(cipherText.slice(22)).toString(EncUTF8);
    const plainText = AES.decrypt(
      CryptoJS.lib.CipherParams.create({ ciphertext: Base64.parse(metaBase64) }),
      META_KEY,
      { mode: ModeECB, padding: PKCS7 },
    ).toString(EncUTF8);

    const labelIndex = plainText.indexOf(':');
    let result: NcmMusicMeta;
    try {
      if (plainText.slice(0, labelIndex) === 'dj') {
        const tmp: NcmDjMeta = JSON.parse(plainText.slice(labelIndex + 1));
        result = tmp.mainMusic;
      } else {
        result = JSON.parse(plainText.slice(labelIndex + 1));
      }
    } catch (e) {
      throw new DecryptError('corrupt-file', '文件已损坏/不完整');
    }
    if (result.albumPic) {
      result.albumPic = result.albumPic.replace('http://', 'https://') + '?param=500y500';
    }
    return result;
  }

  _getAudio(keyBox: Uint8Array): Uint8Array {
    // 音频段前有 9 字节头（含 4 字节封面长度，位于 offset+5），先校验可读，
    // 再校验跳过封面后的音频起点仍在文件内。
    this.ensureAvailable(9);
    const audioOffset = this.offset + this.view.getUint32(this.offset + 5, true) + 13;
    if (audioOffset > this.raw.byteLength) {
      throw new DecryptError('corrupt-file', '文件已损坏/不完整');
    }
    this.offset = audioOffset;
    const audioData = new Uint8Array(this.raw, this.offset);
    xorWithKeyBox(audioData, keyBox);
    return audioData;
  }

  async _buildMeta() {
    if (!this.oriMeta) throw Error('invalid sequence');

    const info = GetMetaFromFile(this.filename, this.oriMeta.musicName);

    // build artists
    let artists: string[] = [];
    if (typeof this.oriMeta.artist === 'string') {
      // v3.0: artist 现在可能是字符串了?
      artists.push(this.oriMeta.artist);
    } else if (Array.isArray(this.oriMeta.artist)) {
      this.oriMeta.artist.forEach((artist) => {
        if (typeof artist === 'string') {
          artists.push(artist);
        } else if (Array.isArray(artist) && artist[0] && typeof artist[0] === 'string') {
          artists.push(artist[0]);
        }
      });
    }

    if (artists.length === 0 && info.artist) {
      artists = info.artist
        .split(',')
        .map((val) => val.trim())
        .filter((val) => val != '');
    }

    // 联网补全开关关闭时不下载专辑封面：albumPic 来自网易 CDN，关掉后只用本地元信息。
    // 注意：开关默认开启，jsdom/测试环境下 localStorage 无值时 loadOnlineMetaEnabled 返回 true。
    if (this.oriMeta.albumPic && (await storage.loadOnlineMetaEnabled()))
      try {
        this.image = await GetImageFromURL(this.oriMeta.albumPic);
        while (this.image && this.image.buffer.byteLength >= 1 << 24) {
          let img = await jimp.read(Buffer.from(this.image.buffer));
          // jimp.resize(w, h)：第一个参数是宽。原来传的是 getHeight()/2，
          // 会把宽压成高的一半、按高缩放，破坏宽高比；应按宽减半、等比缩放。
          await img.resize(Math.round(img.getWidth() / 2), jimp.AUTO);
          this.image.buffer = await img.getBufferAsync('image/jpeg');
        }
      } catch (e) {
        console.log('fetch cover image failed', e);
      }

    this.newMeta = { title: info.title, artists, album: this.oriMeta.album, picture: this.image?.buffer };
  }

  async _writeMeta() {
    if (!this.audio || !this.newMeta) throw Error('invalid sequence');

    if (!this.blob) this.blob = new Blob([this.audio], { type: this.mime });
    const ori = await metaParseBlob(this.blob);

    let shouldWrite = !ori.common.album && !ori.common.artists && !ori.common.title;
    if (shouldWrite || this.newMeta.picture) {
      if (this.format === 'mp3') {
        this.audio = WriteMetaToMp3(Buffer.from(this.audio), this.newMeta, ori);
      } else if (this.format === 'flac') {
        this.audio = WriteMetaToFlac(Buffer.from(this.audio), this.newMeta, ori);
      } else {
        console.info(`writing meta for ${this.format} is not being supported for now`);
        return;
      }
      this.blob = new Blob([this.audio], { type: this.mime });
    }
  }

  gatherResult(): DecryptResult {
    if (!this.newMeta || !this.blob) throw Error('bad sequence');
    return {
      title: this.newMeta.title,
      artist: this.newMeta.artists?.join('; '),
      ext: this.format,
      album: this.newMeta.album,
      picture: this.image?.url,
      file: URL.createObjectURL(this.blob),
      blob: this.blob,
      mime: this.mime,
    };
  }

  async decrypt() {
    const keyBox = this._getKeyBox();
    this.oriMeta = this._getMetaData();
    this.audio = this._getAudio(keyBox);
    this.format = this.oriMeta.format || SniffAudioExt(this.audio);
    this.mime = AudioMimeType[this.format];

    try {
      await this._buildMeta();
      await this._writeMeta();
    } catch (e) {
      console.warn('build/write meta failed, skip.', e);
    }

    return this.gatherResult();
  }
}
