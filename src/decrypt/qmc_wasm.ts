import { QmcCrypto } from '@xhacker/qmcwasm/QmcWasmBundle';
import QmcCryptoModule from '@xhacker/qmcwasm/QmcWasmBundle';
import { WASM_CHUNK_SIZE, decryptWasmChunks } from '@/decrypt/common';

// 每次可以处理 2M 的数据
const DECRYPTION_BUF_SIZE = WASM_CHUNK_SIZE;

export interface QMCDecryptionResult {
  success: boolean;
  data: Uint8Array;
  songId: string | number;
  error: string;
}

/**
 * 解密一个 QMC 加密的文件。
 *
 * 如果检测并解密成功，返回解密后的 Uint8Array 数据。
 * @param  {ArrayBuffer} qmcBlob 读入的文件 Blob
 */
export async function DecryptQmcWasm(qmcBlob: ArrayBuffer, ext: string): Promise<QMCDecryptionResult> {
  const result: QMCDecryptionResult = { success: false, data: new Uint8Array(), songId: 0, error: '' };

  // 初始化模组
  let QmcCryptoObj: QmcCrypto;

  try {
    QmcCryptoObj = await QmcCryptoModule();
  } catch (err: unknown) {
    result.error = err instanceof Error ? err.message : 'wasm 加载失败';
    return result;
  }
  if (!QmcCryptoObj) {
    result.error = 'wasm 加载失败';
    return result;
  }

  // 申请内存块，并文件末端数据到 WASM 的内存堆
  const qmcBuf = new Uint8Array(qmcBlob);
  const pQmcBuf = QmcCryptoObj._malloc(DECRYPTION_BUF_SIZE);
  if (!pQmcBuf) {
    result.error = 'wasm 内存分配失败';
    return result;
  }
  try {
    const preDecDataSize = Math.min(DECRYPTION_BUF_SIZE, qmcBlob.byteLength); // 初始化缓冲区大小
    QmcCryptoObj.writeArrayToMemory(qmcBuf.subarray(qmcBuf.length - preDecDataSize), pQmcBuf);

    // 进行解密初始化
    ext = '.' + ext;
    const tailSize = QmcCryptoObj.preDec(pQmcBuf, preDecDataSize, ext);
    if (tailSize < 0 || tailSize > qmcBuf.length) {
      result.error = QmcCryptoObj.getErr();
      return result;
    } else {
      result.songId = QmcCryptoObj.getSongId();
      result.songId = result.songId == '0' ? 0 : result.songId;
    }

    result.data = decryptWasmChunks(
      QmcCryptoObj,
      qmcBuf.subarray(0, qmcBuf.length - tailSize),
      pQmcBuf,
      (decBlobReturn) => {
        // qmc 的 decBlob 应返回解密长度；返回 void 说明 WASM 接口异常，不要静默产出空数据。
        if (typeof decBlobReturn !== 'number') throw new Error('qmc wasm 解密未返回长度');
        return decBlobReturn;
      },
    );
    result.success = true;
  } finally {
    QmcCryptoObj._free(pQmcBuf);
  }

  return result;
}
