import { Decrypt } from '../index';

describe('decrypt entry', () => {
  it('should reject JOOX files with an explicit unsupported message', async () => {
    const file = {
      status: 'ready',
      name: 'test.ofl_en',
      size: 4,
      percentage: 0,
      uid: 1,
      raw: new Blob([Buffer.from('E!04')]),
    } as any;
    await expect(Decrypt(file, {})).rejects.toThrow('不支持JOOX加密');
  });

  it('should reject unknown formats', async () => {
    const file = {
      status: 'ready',
      name: 'test.zzz_unknown',
      size: 4,
      percentage: 0,
      uid: 1,
      raw: new Blob([Buffer.from('test')]),
    } as any;
    await expect(Decrypt(file, {})).rejects.toThrow('不支持此文件格式');
  });
});
