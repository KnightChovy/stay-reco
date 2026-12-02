/**
 * An .xlsx file is a ZIP archive. Before a library inflates it, read the archive's own directory: a few kilobytes
 * can claim gigabytes once inflated (a "zip bomb"). Returns the problem, or null when the archive is within the
 * limits. Only the central directory is read; nothing is inflated.
 */
export function zipProblem(
  file: Buffer,
  limits: { maxEntries: number; maxUncompressedBytes: number },
): string | null {
  // The end-of-central-directory record is in the last 22 bytes plus an optional comment of up to 65,535 bytes.
  const from = Math.max(0, file.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = file.length - 22; i >= from; i--) {
    if (file.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return 'not a ZIP archive';
  const entries = file.readUInt16LE(eocd + 10);
  const directoryOffset = file.readUInt32LE(eocd + 16);
  if (entries === 0xffff || directoryOffset === 0xffffffff) {
    return 'ZIP64 archives are not accepted';
  }
  if (entries > limits.maxEntries)
    return `more than ${limits.maxEntries} files inside`;

  let at = directoryOffset;
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (at + 46 > file.length || file.readUInt32LE(at) !== 0x02014b50) {
      return 'damaged ZIP directory';
    }
    const uncompressed = file.readUInt32LE(at + 24);
    if (uncompressed === 0xffffffff) return 'ZIP64 archives are not accepted';
    total += uncompressed;
    if (total > limits.maxUncompressedBytes) {
      return `more than ${Math.round(limits.maxUncompressedBytes / 1024 / 1024)} MB once unpacked`;
    }
    at +=
      46 +
      file.readUInt16LE(at + 28) +
      file.readUInt16LE(at + 30) +
      file.readUInt16LE(at + 32);
  }
  return null;
}
