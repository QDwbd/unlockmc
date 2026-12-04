import fs from 'fs';
import path from 'path';
import { SniffAudioExt } from '../utils';
import { decryptQmcV1 } from '../qmc';

const testdataDir = path.join(__dirname, '..', '..', '..', 'testdata');

function readFixture(name: string): Buffer {
  return fs.readFileSync(path.join(testdataDir, name));
}

describe('testdata fixtures', () => {
  describe('QMC v2 targets are real audio (sniffable)', () => {
    it.each([
      ['mflac_rc4', 'flac'],
      ['mflac_map', 'flac'],
      ['mflac0_rc4', 'flac'],
      ['mgg_map', 'ogg'],
    ])('%s target sniffs as %s', (prefix, expectedExt) => {
      const target = new Uint8Array(readFixture(`${prefix}_target.bin`));
      expect(SniffAudioExt(target, '')).toBe(expectedExt);
    });

    it('encrypted raw files do not sniff as their target format', () => {
      for (const prefix of ['mflac_rc4', 'mflac_map', 'mflac0_rc4', 'mgg_map']) {
        const raw = new Uint8Array(readFixture(`${prefix}_raw.bin`));
        const target = new Uint8Array(readFixture(`${prefix}_target.bin`));
        expect(SniffAudioExt(raw, '')).not.toBe(SniffAudioExt(target, ''));
      }
    });
  });

  describe('QMC v2 tail grammar', () => {
    it.each(['mflac_rc4', 'mflac_map', 'mgg_map'])(
      '%s (desktop): suffix is key + little-endian key length',
      (prefix) => {
        const keyRaw = readFixture(`${prefix}_key_raw.bin`);
        const suffix = readFixture(`${prefix}_suffix.bin`);
        expect(suffix.length).toBe(keyRaw.length + 4);
        expect(suffix.slice(0, keyRaw.length)).toEqual(keyRaw);
        expect(suffix.readUInt32LE(suffix.length - 4)).toBe(keyRaw.length);
      },
    );

    it('mflac0_rc4 (mobile): suffix is key + song id + QTag marker', () => {
      const keyRaw = readFixture('mflac0_rc4_key_raw.bin');
      const suffix = readFixture('mflac0_rc4_suffix.bin');
      expect(suffix.slice(0, keyRaw.length)).toEqual(keyRaw);
      expect(suffix.slice(-4).toString('ascii')).toBe('QTag');
      expect(suffix.slice(keyRaw.length, -4).toString('ascii')).toContain('309058164');
    });
  });

  describe('QMC v1 static cipher fixture', () => {
    it('qmc0_static target sniffs as mp3', () => {
      const target = new Uint8Array(readFixture('qmc0_static_target.bin'));
      expect(SniffAudioExt(target, '')).toBe('mp3');
    });

    it('decryptQmcV1 turns qmc0_static_raw into qmc0_static_target byte for byte', () => {
      const raw = new Uint8Array(readFixture('qmc0_static_raw.bin'));
      const target = readFixture('qmc0_static_target.bin');
      const out = decryptQmcV1(raw);
      expect(Buffer.from(out)).toEqual(target);
    });
  });
});
