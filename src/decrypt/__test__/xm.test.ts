import { XmFileTypeMap, Decrypt as decryptXm } from '../xm';
import { AudioMimeType } from '../utils';
import { GetDownloadFilename } from '@/utils/utils';
import { parseBlob as metaParseBlobOrig } from 'music-metadata-browser';

jest.mock('music-metadata-browser', () => ({
  parseBlob: jest.fn(),
}));

const metaParseBlob = metaParseBlobOrig as jest.MockedFunction<typeof metaParseBlobOrig>;

/** 造一个最小合法 WAV（44 字节头 + 8 字节静音数据）。 */
function makeWav(): Buffer {
  const buf = Buffer.alloc(52, 0);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(44, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 0x10);
  buf.writeUInt16LE(1, 0x14);
  buf.writeUInt16LE(1, 0x16);
  buf.writeUInt32LE(8000, 0x18);
  buf.writeUInt32LE(16000, 0x1c);
  buf.writeUInt16LE(2, 0x20);
  buf.writeUInt16LE(16, 0x22);
  buf.write('data', 0x24);
  buf.writeUInt32LE(8, 0x28);
  return buf;
}

/** 按 xm 加密方式包一层：头 16 字节 + 从 dataOffset 起每字节 (plain ^ 0xff) + key。 */
function makeXmFile(plainWav: Buffer, key: number, typeText: string): Buffer {
  const out = Buffer.alloc(0x10 + plainWav.length, 0);
  out.write('ifmt', 0);
  out.write(typeText, 4, 'ascii');
  out[8] = 0xfe;
  out[9] = 0xfe;
  out[10] = 0xfe;
  out[11] = 0xfe;
  out[0xc] = 0; // dataOffset = 0：整段音频都加密
  out[0xd] = 0;
  out[0xe] = 0;
  out[0xf] = key;
  for (let i = 0; i < plainWav.length; i++) {
    out[0x10 + i] = ((plainWav[i] ^ 0xff) + key) & 0xff;
  }
  return out;
}

describe('decrypt/xm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    metaParseBlob.mockResolvedValue({
      common: { title: '', artist: '', album: '' },
      native: {},
      format: {},
      quality: {},
    } as never);
  });

  it('FileTypeMap values have no leading dot', () => {
    for (const [typeText, ext] of Object.entries(XmFileTypeMap)) {
      expect(ext.startsWith('.')).toBe(false);
      expect(AudioMimeType[ext]).toBeTruthy();
    }
    expect(XmFileTypeMap[' WAV']).toBe('wav');
    expect(XmFileTypeMap['FLAC']).toBe('flac');
    expect(XmFileTypeMap[' MP3']).toBe('mp3');
    expect(XmFileTypeMap[' A4M']).toBe('m4a');
  });

  it('mime lookup works for every xm type', () => {
    expect(AudioMimeType[XmFileTypeMap[' WAV']]).toBe('audio/x-wav');
    expect(AudioMimeType[XmFileTypeMap['FLAC']]).toBe('audio/flac');
    expect(AudioMimeType[XmFileTypeMap[' MP3']]).toBe('audio/mpeg');
    expect(AudioMimeType[XmFileTypeMap[' A4M']]).toBe('audio/mp4');
  });

  it('decrypts a synthetic xm wav file and returns ext without a dot', async () => {
    const wav = makeWav();
    const xm = makeXmFile(wav, 0x10, ' WAV');
    const result = await decryptXm(new Blob([xm]) as File, 'Singer - Song', 'xm');
    expect(result.ext).toBe('wav');
    expect(result.mime).toBe('audio/x-wav');
    expect(result.rawExt).toBe('xm');
    const out = Buffer.from(await result.blob.arrayBuffer());
    expect(out).toEqual(wav);
  });

  it('download filename has exactly one dot before the ext', async () => {
    const wav = makeWav();
    const xm = makeXmFile(wav, 0x10, ' WAV');
    const result = await decryptXm(new Blob([xm]) as File, 'Singer - Song', 'xm');
    // 直接调 decryptXm 时 rawFilename 未填；实际走 index.ts 解密时会按原文件名填上，
    // 这里补上以覆盖“原文件名只换后缀”的真实行为。
    const filename = GetDownloadFilename({ ...result, rawFilename: 'Singer - Song' });
    expect(filename).toBe('Singer - Song.wav');
    expect(filename).not.toContain('..');
  });

  it('rejects a damaged xm file', async () => {
    const garbage = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])]);
    await expect(decryptXm(garbage as File, 'test', 'xm')).rejects.toThrow('此xm文件已损坏');
  });

  it('rejects an unknown xm type', async () => {
    const wav = makeWav();
    const xm = makeXmFile(wav, 0x10, ' XXX');
    await expect(decryptXm(new Blob([xm]) as File, 'test', 'xm')).rejects.toThrow('未知的.xm文件类型');
  });
});
