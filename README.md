# Fastest Bulk IBAN Checksum Validator in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/vedreal/iban-validator-01/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/vedreal/iban-validator-01/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Validates bulk IBAN candidates with the ISO 13616 mod-97 checksum in pure
Node 22 (standard library only), one candidate per line. For each line it
writes `<CC> VALID` or `<CC> INVALID`, or `XX INVALID` when the line has
fewer than two leading ASCII letters after spaces are removed. Spaces are
stripped and letters upper-cased; a line is valid exactly when its stripped
length is 15 to 34, it matches `^[A-Z]{2}[0-9]{2}[A-Z0-9]+$`, and the
rearranged, letter-expanded number is 1 mod 97. No country list or country
lengths are checked, and check digits 00, 01 and 99 are accepted when the
checksum passes.

The program is `main.ts` at the repository root, run as `node main.ts`. It
reads the only file in `/input` (`MAKEFUN_INPUT_DIR` overrides the
directory) and writes the matching `.out` file in `/output`
(`MAKEFUN_OUTPUT_DIR` overrides).

## Method

One pass over the input bytes, no regular expression, no BigInt and no
per-line allocation:

- A 256-entry class table maps each byte to 0-9 (digits), 10-35 (letters,
  either case), 36 (space), 37 (newline) or 38 (anything else, including
  punctuation and the UTF-8 bytes of non-ASCII letters).
- The header (letter, letter, digit, digit, spaces allowed between) is
  parsed structurally, with a fast path for the common compact header.
  Lines that are already known to be `XX INVALID` or `CC INVALID` skip to
  the next newline with the native `Buffer.indexOf` memchr.
- The body is reduced mod 97 through a transition table
  `TRANS[remainder][class]`: a digit `d` sends `r` to `(10r + d) mod 97`,
  and a letter `v` sends `r` to `(3r + v) mod 97`, because a letter expands
  to two digits and `100 = 3 (mod 97)`. The hot loop is two table lookups
  and a counter check per character, with no division at all.
- The rearranged number is `body * 10^6 + head`, where `head` is the
  expanded first four characters (six digits) and `10^6 = 27 (mod 97)`, so
  validity is `(bodyMod * 27 + head) % 97 === 1` plus the length and
  pattern checks.
- Answers are written as bytes into one preallocated buffer (half the
  input size, grown by doubling only for inputs dominated by empty lines)
  and written with a single `writeFileSync`.
- Everything runs inside `main(fs)` so the hot loop works on locals. The
  dispatch uses `require` when it exists (the CommonJS default for a repo
  with no `package.json`, which also keeps the ES module loader off the
  timed path) and falls back to a dynamic `import` if the file is ever run
  as an ES module; both paths were tested and produce identical bytes.

See `NOTES.md` for the variants benchmarked, the fuzzing against a BigInt
reference implementation, and the measured timings.
