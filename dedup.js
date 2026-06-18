'use strict';

const fs = require('fs');

// Upper bound of the ID range. Defines the size of the bitsets.
const MAX_ID = 5_000_000;
// Block reads: the file is never loaded whole into memory.
const CHUNK = 1 << 18; // 256 KB
const DEFAULT_INPUT = 'ids.bin';
const OUTPUT = 'duplicates.txt';

// Scans the stream and marks each ID as seen or duplicate. Returns the duplicate bitset.
function findDuplicates(path) {
  const seen = new Uint8Array((MAX_ID >> 3) + 1);
  const duplicate = new Uint8Array((MAX_ID >> 3) + 1);

  const fd = fs.openSync(path, 'r');
  const buf = Buffer.allocUnsafe(CHUNK);
  let carry = 0;

  try {
    let bytes;
    while ((bytes = fs.readSync(fd, buf, carry, CHUNK - carry, null)) > 0) {
      const total = carry + bytes;
      const whole = total - (total % 4);

      for (let i = 0; i < whole; i += 4) {
        const id = buf.readUInt32LE(i);
        if (id < 1 || id > MAX_ID) continue;

        const byte = id >> 3;
        const mask = 1 << (id & 7);
        if (seen[byte] & mask) duplicate[byte] |= mask;
        else seen[byte] |= mask;
      }

      carry = total - whole;
      if (carry) buf.copyWithin(0, whole, total);
    }
  } finally {
    fs.closeSync(fd);
  }

  return duplicate;
}

// Writes the duplicate IDs (ascending, one per line) in batches to avoid holding the whole output in memory. Returns the total written.
function writeDuplicates(duplicate, path) {
  const fd = fs.openSync(path, 'w');
  let batch = '';
  let count = 0;

  try {
    for (let id = 1; id <= MAX_ID; id++) {
      if (duplicate[id >> 3] & (1 << (id & 7))) {
        batch += id + '\n';
        count++;
        if (batch.length >= 1 << 16) {
          fs.writeSync(fd, batch);
          batch = '';
        }
      }
    }
    if (batch) fs.writeSync(fd, batch);
  } finally {
    fs.closeSync(fd);
  }

  return count;
}

function main() {
  const input = process.argv[2] || DEFAULT_INPUT;
  if (!fs.existsSync(input)) {
    console.error(`File not found: ${input}`);
    process.exit(1);
  }

  const start = process.hrtime.bigint();

  const duplicate = findDuplicates(input);
  const count = writeDuplicates(duplicate, OUTPUT);

  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  const workingBytes = 2 * ((MAX_ID >> 3) + 1) + CHUNK;

  console.log(`Unique duplicate IDs: ${count}`);
  console.log(`Output: ${OUTPUT}`);
  console.log(`Time: ${ms.toFixed(1)} ms`);
  console.log(`Working memory: ${(workingBytes / 1024 / 1024).toFixed(2)} MB`);
}

main();
