import { IAudioMetadata, parseBlob as metaParseBlob } from 'music-metadata-browser';
import { AudioMimeType, GetCoverFromFile, GetMetaFromFile, SniffAudioExt } from '@/decrypt/utils';
import { DecryptResult } from '@/decrypt/entity';

/**
 * 解密模块统一抛出的错误。
 *
 * code 是给程序用的错误码（便于调用方按码分支），message 是给用户看的文案。
 * toString() 只返回 message：调用方（FileSelector/Home.vue 的 showFail）会把抛出的值
 * 直接拼进提示字符串，旧代码抛的是裸字符串，覆盖 toString 可以保持同样的展示。
 */
export class DecryptError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DecryptError';
    this.code = code;
  }

  toString(): string {
    return this.message;
  }
}

/** 嗅探解密后数据的音频格式；嗅探不到且没有指定 fallback 时抛错，绝不静默返回原文件。 */
export function sniffAudioExtOrThrow(data: Uint8Array, fallbackExt?: string): string {
  const ext = SniffAudioExt(data, fallbackExt ?? '');
  if (!ext) {
    throw new DecryptError('unsupported-format', '无法识别解密后的音频格式，文件可能已损坏');
  }
  return ext;
}

export interface AssembleOptions {
  /** 传给 GetMetaFromFile 的分隔符，默认 '-'。 */
  separator?: string;
  /** 从已解析元信息里取歌手；默认取 artists/artist 并拼成字符串。 */
  artist?: (common: IAudioMetadata['common']) => string | undefined;
  /** 封面 URL；默认取内嵌封面。 */
  picture?: (meta: IAudioMetadata) => string;
  /** 解析后、取标题/歌手前对元信息做调整（例如 xm 的 wav 分支需要清空元信息）。 */
  adjustMeta?: (meta: IAudioMetadata) => void;
  /** 透传到结果的 rawExt（例如 xm 解密后 rawExt 仍记 'xm'）。 */
  rawExt?: string;
}

/** 从已解密的音频 Blob 组装 DecryptResult：解析元信息 + 封面 + 标题/歌手 + 生成下载链接。 */
export async function assembleDecryptResultFromBlob(
  audioBlob: Blob,
  rawFilename: string,
  ext: string,
  options: AssembleOptions = {},
): Promise<DecryptResult> {
  const mime = AudioMimeType[ext] || '';
  const meta = await metaParseBlob(audioBlob);
  if (options.adjustMeta) options.adjustMeta(meta);
  const artist = options.artist ? options.artist(meta.common) : String(meta.common.artists || meta.common.artist || '');
  const { title, artist: filenameArtist } = GetMetaFromFile(rawFilename, meta.common.title, artist, options.separator);
  return {
    title,
    artist: filenameArtist,
    ext,
    album: meta.common.album,
    picture: options.picture ? options.picture(meta) : GetCoverFromFile(meta),
    file: URL.createObjectURL(audioBlob),
    blob: audioBlob,
    mime,
    rawExt: options.rawExt,
  };
}

/** 从已解密的音频字节组装 DecryptResult（最常见的“嗅探 + 解析元信息 + 组装”收尾）。 */
export async function assembleDecryptResult(
  audioData: Uint8Array,
  rawFilename: string,
  ext: string,
  options: AssembleOptions = {},
): Promise<DecryptResult> {
  const mime = AudioMimeType[ext] || '';
  return assembleDecryptResultFromBlob(new Blob([audioData], { type: mime }), rawFilename, ext, options);
}

/** WASM 分块解密循环需要的最小接口（qmc_wasm 与 kgm_wasm 共用）。 */
export interface WasmChunkModule {
  _malloc(size: number): number;
  _free(ptr: number): void;
  writeArrayToMemory(data: Uint8Array, ptr: number): void;
  HEAPU8: Uint8Array;
  // qmc 的 decBlob 返回解密长度，kgm 的 decBlob 返回 void（用块大小代替），两者都要兼容。
  decBlob(ptr: number, size: number, offset: number): number | void;
}

/** WASM 解密每次处理的数据量（2MB），与原来两个 wasm 模块一致。 */
export const WASM_CHUNK_SIZE = 2 * 1024 * 1024;

/**
 * 用 WASM 分块解密 data，返回解密后的完整数据。
 *
 * 直接把每块解密结果从 WASM 堆（HEAPU8 的子视图，不拷贝）写入预分配的输出缓冲，
 * 不经过“每块先 slice 拷贝、最后再 MergeUint8Array 全量拷贝”的两轮拷贝。
 * decodedLength 把 decBlob 的返回值换算成本块实际解密出的字节数：
 * qmc 返回的就是解密长度，kgm 忽略返回值、用块大小。
 * 异常长度（负数或超过块大小）直接抛错，避免静默产出损坏数据。
 */
export function decryptWasmChunks(
  wasm: WasmChunkModule,
  data: Uint8Array,
  ptr: number,
  decodedLength: (decBlobReturn: number | void, blockSize: number) => number,
): Uint8Array {
  const out = new Uint8Array(data.length);
  let offset = 0;
  let cursor = 0;
  while (offset < data.length) {
    const blockSize = Math.min(data.length - offset, WASM_CHUNK_SIZE);
    wasm.writeArrayToMemory(data.subarray(offset, offset + blockSize), ptr);
    const n = decodedLength(wasm.decBlob(ptr, blockSize, offset), blockSize);
    if (n < 0 || n > blockSize) {
      throw new DecryptError('wasm-decrypt-failed', 'WASM 解密返回了异常长度');
    }
    out.set(wasm.HEAPU8.subarray(ptr, ptr + n), cursor);
    cursor += n;
    offset += blockSize;
  }
  return cursor === out.length ? out : out.slice(0, cursor);
}
