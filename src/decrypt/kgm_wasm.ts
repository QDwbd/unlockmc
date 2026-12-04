import { KgmCrypto } from '@xhacker/kgmwasm/KgmWasmBundle';
import KgmCryptoModule from '@xhacker/kgmwasm/KgmWasmBundle';
import { WASM_CHUNK_SIZE, decryptWasmChunks } from '@/decrypt/common';

// 每次可以处理 2M 的数据
const DECRYPTION_BUF_SIZE = WASM_CHUNK_SIZE;

export interface KGMDecryptionResult {
  success: boolean;
  data: Uint8Array;
  error: string;
}

/**
 * 解密一个 KGM 加密的文件。
 *
 * 如果检测并解密成功，返回解密后的 Uint8Array 数据。
 * @param  {ArrayBuffer} kgmBlob 读入的文件 Blob
 */
export async function DecryptKgmWasm(kgmBlob: ArrayBuffer, ext: string): Promise<KGMDecryptionResult> {
  const result: KGMDecryptionResult = { success: false, data: new Uint8Array(), error: '' };

  // 初始化模组
  let KgmCryptoObj: KgmCrypto;

  try {
    KgmCryptoObj = await KgmCryptoModule();
  } catch (err: unknown) {
    result.error = err instanceof Error ? err.message : 'wasm 加载失败';
    return result;
  }
  if (!KgmCryptoObj) {
    result.error = 'wasm 加载失败';
    return result;
  }

  // 申请内存块，并文件末端数据到 WASM 的内存堆
  const kgmBuf = new Uint8Array(kgmBlob);
  const pKgmBuf = KgmCryptoObj._malloc(DECRYPTION_BUF_SIZE);
  if (!pKgmBuf) {
    result.error = 'wasm 内存分配失败';
    return result;
  }
  try {
    const preDecDataSize = Math.min(DECRYPTION_BUF_SIZE, kgmBlob.byteLength); // 初始化缓冲区大小
    KgmCryptoObj.writeArrayToMemory(kgmBuf.subarray(0, preDecDataSize), pKgmBuf);

    // 进行解密初始化
    const headerSize = KgmCryptoObj.preDec(pKgmBuf, preDecDataSize, ext);
    if (headerSize < 0 || headerSize > kgmBuf.length) {
      result.error = 'kgm 解密初始化失败';
      return result;
    }

    result.data = decryptWasmChunks(
      KgmCryptoObj,
      kgmBuf.subarray(headerSize),
      pKgmBuf,
      (_decBlobReturn, blockSize) => blockSize,
    );
    result.success = true;
  } finally {
    KgmCryptoObj._free(pKgmBuf);
  }

  return result;
}
