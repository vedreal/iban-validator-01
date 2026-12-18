// Fastest bulk IBAN checksum validator (ISO 13616 mod-97), Node 22.
//
// One pass over the input bytes. A 256-entry class table maps each byte to
// 0-9 for digits, 10-35 for letters (either case), 36 for space, 37 for
// newline and 38 for anything else (punctuation, UTF-8 bytes of non-ASCII
// letters, ...). The body after the first four characters is reduced with a
// transition table TRANS[remainder][class]: a digit d sends r to
// (10r + d) mod 97 and a letter v sends r to (3r + v) mod 97, because a
// letter expands to two digits and 100 = 3 (mod 97). No regex, no BigInt,
// no division and no per-line allocation in the hot loop.
//
// The rearranged number is body * 10^6 + head, where head is the expanded
// first four characters (two letters and two check digits, six digits), and
// 10^6 = 27 (mod 97), so the line is valid iff (bodyMod * 27 + head) % 97
// is 1, the stripped length is 15..34 and the pattern holds. The pattern is
// enforced structurally: the header parse requires letter, letter, digit,
// digit, and the body loop accepts only digits and letters. As soon as a
// line is known to be XX INVALID or CC INVALID the rest of the line is
// skipped with the native Buffer.indexOf memchr.
//
// Everything runs inside main(fs) so the hot loop works on locals. The
// dispatch at the bottom uses require when it exists (the CommonJS default
// for a repo with no package.json, which also avoids the ES module loader
// on the timed path) and falls back to a dynamic import if the file is
// ever run as an ES module.

function main(fs) {
  const { readdirSync, readFileSync, writeFileSync } = fs;
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const name = readdirSync(inDir)[0];
  let buf = readFileSync(inDir + '/' + name);
  // The spec ends every line with LF; append one if missing so the scans
  // below always terminate on a newline byte.
  if (buf.length && buf[buf.length - 1] !== 10) {
    buf = Buffer.concat([buf, Buffer.from([10])]);
  }

  const CLS = new Uint8Array(256).fill(38);
  for (let d = 0; d < 10; d++) CLS[48 + d] = d;
  for (let l = 0; l < 26; l++) {
    CLS[65 + l] = 10 + l;
    CLS[97 + l] = 10 + l;
  }
  CLS[32] = 36;
  CLS[10] = 37;

  const TRANS = new Uint8Array(97 * 64);
  for (let a = 0; a < 97; a++) {
    for (let c = 0; c < 36; c++) {
      TRANS[(a << 6) + c] = c < 10 ? (a * 10 + c) % 97 : (a * 3 + c) % 97;
    }
  }

  const n = buf.length;
  // Answers are 9 or 11 bytes for lines that are usually far longer, so
  // half the input size is ample for typical mixes; the buffer doubles
  // when an input dominated by empty lines needs more.
  let out = Buffer.allocUnsafe((n >> 1) + 1024);
  let o = 0;
  let i = 0;

  while (i < n) {
    if (o + 11 > out.length) {
      const nb = Buffer.allocUnsafe(out.length * 2);
      out.copy(nb);
      out = nb;
    }
    // Header: letter, letter, digit, digit, spaces allowed between them.
    // Fast path first: the common compact header needs no space skipping.
    let c0 = CLS[buf[i]];
    let c1 = CLS[buf[i + 1]];
    let c2 = CLS[buf[i + 2]];
    let c3 = CLS[buf[i + 3]];
    let head;
    if (c0 >= 10 && c0 < 36 && c1 >= 10 && c1 < 36 && c2 < 10 && c3 < 10) {
      i += 4;
      head = c0 * 10000 + c1 * 100 + c2 * 10 + c3;
    } else {
      while (buf[i] === 32) i++;
      c0 = CLS[buf[i]];
      if (c0 < 10 || c0 >= 36) {
        i = buf.indexOf(10, i) + 1;
        out[o++] = 88; out[o++] = 88; out[o++] = 32;
        out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
        out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        continue;
      }
      i++;
      while (buf[i] === 32) i++;
      c1 = CLS[buf[i]];
      if (c1 < 10 || c1 >= 36) {
        i = buf.indexOf(10, i) + 1;
        out[o++] = 88; out[o++] = 88; out[o++] = 32;
        out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
        out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        continue;
      }
      i++;
      while (buf[i] === 32) i++;
      c2 = CLS[buf[i]];
      if (c2 >= 10) {
        i = buf.indexOf(10, i) + 1;
        out[o++] = c0 + 55; out[o++] = c1 + 55; out[o++] = 32;
        out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
        out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        continue;
      }
      i++;
      while (buf[i] === 32) i++;
      c3 = CLS[buf[i]];
      if (c3 >= 10) {
        i = buf.indexOf(10, i) + 1;
        out[o++] = c0 + 55; out[o++] = c1 + 55; out[o++] = 32;
        out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
        out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        continue;
      }
      i++;
      head = c0 * 10000 + c1 * 100 + c2 * 10 + c3;
    }

    // Body: digits and letters only, spaces skipped, at most 30 of them
    // (total length at most 34); anything else makes the line invalid.
    let count = 0;
    let acc = 0;
    let bad = 0;
    for (;;) {
      const c = CLS[buf[i++]];
      if (c < 36) {
        acc = TRANS[(acc << 6) + c];
        if (++count > 30) {
          bad = 1;
          i = buf.indexOf(10, i) + 1;
          break;
        }
      } else if (c === 36) {
        continue;
      } else if (c === 37) {
        break;
      } else {
        bad = 1;
        i = buf.indexOf(10, i) + 1;
        break;
      }
    }

    if (!bad && count >= 11 && (acc * 27 + head) % 97 === 1) {
      out[o++] = c0 + 55; out[o++] = c1 + 55; out[o++] = 32;
      out[o++] = 86; out[o++] = 65; out[o++] = 76; out[o++] = 73;
      out[o++] = 68; out[o++] = 10;
    } else {
      out[o++] = c0 + 55; out[o++] = c1 + 55; out[o++] = 32;
      out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
      out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    }
  }

  writeFileSync(
    outDir + '/' + (name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out'),
    out.subarray(0, o),
  );
}

if (typeof require !== 'undefined') {
  main(require('node:fs'));
} else {
  import('node:fs').then(main);
}
