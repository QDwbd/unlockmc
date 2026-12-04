/**
 * JOOX 加密文件（v4，魔数 "E!04"）的本地解密实现。
 *
 * 来源：按仓库自有旧构建产物（dist/js/*.worker.js）里编译进去的
 * 上游 joox-crypto 包的行为反推，并用仓库自带的 fixture
 * src/decrypt/__test__/fixture/joox_1.bin 验证：全零 UUID 解出 "Hello World"。
 * 该实现取代了原来只在上游私有 npm 源才有的那个包，仓库不再依赖任何
 * 外部私有源。
 *
 * 算法（与替身实现完全一致，原样保留）：
 *   文件头 4 字节为魔数 "E!04"，offset 4 起 8 字节为大端明文长度（本实现
 *   不使用该长度，直接解密到文件末尾，与原包行为一致），offset 12 起为
 *   AES-128-ECB 密文；密钥 = PBKDF2-SHA1(uuid, 盐 16 字节, 1000 次, 128 bit)。
 *   密文按 1MB 分块逐块解密。
 *
 * 局限：仅支持 E!04（v4）。上游包若还支持其他 JOOX 格式，本实现不包含，
 * 遇到未知格式时 factory 返回 null，调用方（src/decrypt/joox.ts）会抛
 * “不支持的 joox 加密格式”，不会静默产出空文件或错误文件。
 */
import CryptoJS from 'crypto-js';

const SALT_HEX = 'a40bc834d695f31323234323546383f3';
const CHUNK_SIZE = 1048576;
const MAGIC = [0x45, 0x21, 0x30, 0x34]; // "E!04"

export interface JooxDecryptor {
  decryptFile(fileBuffer: Uint8Array): Uint8Array[];
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return bytes;
}

class JooxV4 implements JooxDecryptor {
  private key: CryptoJS.lib.WordArray;

  constructor(uuid: string) {
    this.key = CryptoJS.PBKDF2(uuid, CryptoJS.enc.Hex.parse(SALT_HEX), {
      iterations: 1000,
      hasher: CryptoJS.algo.SHA1,
    });
  }

  static detect(fileBuffer: Uint8Array): boolean {
    if (fileBuffer.length < 4) return false;
    for (let i = 0; i < 4; i++) {
      if (fileBuffer[i] !== MAGIC[i]) return false;
    }
    return true;
  }

  decryptFile(fileBuffer: Uint8Array): Uint8Array[] {
    if (!JooxV4.detect(fileBuffer)) throw new Error('file is not using joox v4');
    const out: Uint8Array[] = [];
    let offset = 12;
    let remaining = fileBuffer.length - 12;
    while (remaining > 0) {
      const n = Math.min(CHUNK_SIZE, remaining);
      const chunk = fileBuffer.subarray(offset, offset + n);
      const plain = CryptoJS.AES.decrypt(
        { ciphertext: CryptoJS.enc.Hex.parse(bytesToHex(chunk)) } as CryptoJS.lib.CipherParams,
        this.key,
        { mode: CryptoJS.mode.ECB, padding: CryptoJS.pad.Pkcs7 },
      );
      out.push(hexToBytes(CryptoJS.enc.Hex.stringify(plain)));
      offset += n;
      remaining -= n;
    }
    return out;
  }
}

function jooxFactory(fileBuffer: Uint8Array, uuid: string): JooxDecryptor | null {
  if (JooxV4.detect(fileBuffer)) return new JooxV4(uuid);
  return null;
}

export default jooxFactory;
