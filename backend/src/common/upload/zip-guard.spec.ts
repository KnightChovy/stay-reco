import ExcelJS from 'exceljs';
import { zipProblem } from './zip-guard';

const LIMITS = { maxEntries: 200, maxUncompressedBytes: 30 * 1024 * 1024 };

async function smallWorkbook(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Sheet').getCell('A1').value = 'x';
  return Buffer.from(await book.xlsx.writeBuffer());
}

describe('zipProblem', () => {
  it('accepts a normal workbook', async () => {
    expect(zipProblem(await smallWorkbook(), LIMITS)).toBeNull();
  });

  it('refuses too many entries or too much once unpacked, without inflating anything', async () => {
    const file = await smallWorkbook();
    expect(zipProblem(file, { ...LIMITS, maxEntries: 2 })).toBe(
      'more than 2 files inside',
    );
    expect(
      zipProblem(file, { ...LIMITS, maxUncompressedBytes: 2 * 1024 * 1024 }),
    ).toBeNull();
    const bomb = Buffer.from(file);
    // Claim 3 MB unpacked for the first directory entry.
    const directory = bomb.readUInt32LE(
      bomb.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 16,
    );
    bomb.writeUInt32LE(3 * 1024 * 1024, directory + 24);
    expect(
      zipProblem(bomb, { ...LIMITS, maxUncompressedBytes: 2 * 1024 * 1024 }),
    ).toBe('more than 2 MB once unpacked');
  });

  it('refuses what is not a ZIP archive, or a damaged one', async () => {
    expect(zipProblem(Buffer.from('hello'), LIMITS)).toBe('not a ZIP archive');

    const file = await smallWorkbook();
    const eocd = file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const damaged = Buffer.from(file);
    damaged.writeUInt32LE(5, eocd + 16); // the directory offset now points into the first entry
    expect(zipProblem(damaged, LIMITS)).toBe('damaged ZIP directory');
  });

  it('refuses ZIP64 archives', async () => {
    const file = Buffer.from(await smallWorkbook());
    const eocd = file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    file.writeUInt16LE(0xffff, eocd + 10);
    expect(zipProblem(file, LIMITS)).toBe('ZIP64 archives are not accepted');
  });
});
