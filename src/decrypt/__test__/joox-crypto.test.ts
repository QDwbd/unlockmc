import fs from 'fs';

import jooxFactory from '../joox-crypto';
import { MergeUint8Array } from '@/utils/MergeUint8Array';

const TEST_UUID_ZEROS = ''.padStart(32, '0');
const encryptedFile1 = fs.readFileSync(__dirname + '/fixture/joox_1.bin');

describe('decrypt/joox-crypto (local implementation)', () => {
  it('decrypts the v4 sample file to "Hello World"', () => {
    const fileBuffer = new Uint8Array(encryptedFile1);
    const decryptor = jooxFactory(fileBuffer, TEST_UUID_ZEROS);
    expect(decryptor).not.toBeNull();
    const decoded = MergeUint8Array(decryptor!.decryptFile(fileBuffer));
    expect(Buffer.from(decoded).toString('utf-8')).toBe('Hello World');
  });

  it('returns null for E!99 files', () => {
    const fileBuffer = new Uint8Array(Buffer.from('E!99....'));
    expect(jooxFactory(fileBuffer, TEST_UUID_ZEROS)).toBeNull();
  });

  it('returns null for empty files', () => {
    expect(jooxFactory(new Uint8Array(0), TEST_UUID_ZEROS)).toBeNull();
  });

  it('returns null for files shorter than the magic', () => {
    const fileBuffer = new Uint8Array(Buffer.from('E!0'));
    expect(jooxFactory(fileBuffer, TEST_UUID_ZEROS)).toBeNull();
  });
});
