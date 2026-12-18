# Notes

## Correctness

Fuzzed against an independent reference implementation written straight
from the brief (strip spaces, `toUpperCase`, the anchored pattern, length
15..34, rearranged number as a `BigInt` mod 97). Two seeds, 60,206 lines
each (about 1.7 MB), all lines matching exactly, and two runs of the
program producing identical bytes. The case mix includes:

- the public sample and its edge family: lower/mixed case, compact,
  grouped, extra/doubled/leading/trailing spaces, spaces inside the
  header, last digit changed, the DE IBAN with its correct check digits;
- checksum-passing strings of lengths 13, 14, 15, 16, 20, 33, 34, 35, 36,
  50 and 70 (so the 15 and 34 boundaries are accepted and 14/35 refused
  even though the checksum passes);
- valid IBANs with check digits 00, 01, 02, 97, 98 and 99, each with a
  broken twin, and a valid `XX` IBAN;
- empty lines, spaces-only lines, digit first/second, one letter, two
  letters, a letter in either check-digit position;
- every ASCII punctuation character in the body, first, second and in a
  check-digit position, including the range neighbours `[`, `{`, `` ` ``,
  `@`, `:` and `/`;
- non-ASCII letters (accented Latin, Greek, Cyrillic) first, second and
  inside the body;
- 60,000 random lines per seed: valid IBANs (digit and letter bodies,
  all layouts), single-character changes, neighbour swaps, changed check
  digits, long checksum-passing strings, random junk over an alphabet
  with spaces, punctuation and non-ASCII letters, and empty lines;
- small files: empty input, a single empty line, no final LF, spaces
  only with no LF, and the public sample.

The program was also run with `package.json` set to both `"type":
"module"` and `"type": "commonjs"` next to it; output bytes were
identical in both modes and to the no-`package.json` run.

## Variants benchmarked

Synthetic 100,000-line inputs (1.2-6.4 MB) modelled on the brief's test
mixes: mixed, mostly valid, letter-heavy bodies, space/case layouts,
many `XX INVALID` lines, and long checksum-passing lines. Variants, all
verified to produce identical output on every mix:

- transition table `TRANS[remainder][class]` (the shipped design);
- contribution table: precomputed `digit * inv10^position mod 97` terms
  summed per character, indexed by class and by raw byte;
- chunked float accumulation (`acc = acc * mult + class`, reduced mod 97
  only past `4e14`, with letter multiplier 3 instead of 100);
- reference-style arithmetic (`acc = acc * 10/100 + class`, reduced
  whenever it passes `1e7`);
- transition table indexed by raw byte (one lookup, 24 KB table);
- digit-pair transitions (two digits per step via a pair table);
- output by byte writes, by `Buffer.set` from 1,352 prebuilt answer
  templates (eager, lazy and single-buffer views), and by pushing
  prebuilt strings and joining;
- top-level module code vs everything inside a function (locals);
- `import` vs `require` for `node:fs`, and the shipped
  require-with-dynamic-import fallback;
- output buffer sized to the input vs half the input.

Findings: the transition table with byte-written answers was fastest or
tied fastest in steady state; the contribution table was close but its
extra table lookups and final reduction cost more; chunked float
accumulation was slowest (float arithmetic and threshold checks);
template `set` output helped in some cold runs but lost to byte writes
in steady state; digit pairs lost on letter/layout mixes. The largest
single cold-start win was avoiding the ES module loader: the same code
loaded with `require` instead of `import` was consistently about
25 ms per run faster on this machine, which is why the shipped dispatch
prefers `require` and only falls back to `import` when `require` does
not exist. Wrapping in a function and halving the output allocation were
small consistent wins; the fallback dispatch itself cost nothing
measurable.

## Timings

Cold runs (`node main.ts` per run, Node startup and file I/O included),
15 interleaved repetitions per mix on a shared, noisy machine, so the
minimum is the meaningful figure; medians were often far above the
minimum under load. Sum of per-mix minima over the six mixes:

| program | sum of minima |
| --- | ---: |
| shipped `main.ts` | 1,364 ms |
| reference-style arithmetic variant | 1,494 ms |
| do-nothing (read input, write empty output) | 1,135 ms |

Net of the do-nothing control that is about 229 ms vs 359 ms over the
six mixes, roughly 36% less CPU than the reference-style variant, which
itself already had the header fast path, byte-written answers and
`indexOf` line skipping. Per mix, the shipped program's minimum cold
run was 219-237 ms on this machine against 230-264 ms for the
reference-style variant. These are local figures on a loaded shared
CPU, not grader figures; they are recorded to show the relative order
of the variants, not as a prediction.
