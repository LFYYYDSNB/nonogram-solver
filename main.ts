// Nonogram solver entry for make.fun nonogram-solver-01.
//
// Reads every /input/<id>/puzzle.txt, writes /output/<id>/solution.txt.
// Node 22 runs this file as `node /bot/main.ts`; it is plain JavaScript
// (no TypeScript-only syntax) and uses only node:fs / node:path.
//
// Method (see solver.mjs): exact line solving by forward/backward DP,
// propagated to a fixed point, probing at every search node, and
// depth-first search with lookahead branch selection. Work is counted
// in line solves, never in wall time, and there is no randomness, so
// two runs on the same set write byte-identical outputs.
//
// Work budgets are set by puzzle size and calibrated on the practice
// set, where this entry scores 600,000 (6/10) in ~12 s: the small
// puzzles need under 1k line solves, the 44x43 needs ~77k. The 60-70
// puzzles at ~0.51 density are out of reach of this exact search (they
// burn millions of line solves without solving), so they get a small
// token budget and are answered with their partial grid; that keeps the
// whole set well inside the 60-second wall even on a slower machine.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePuzzle, solvePuzzle, gridText } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Exact-search work budget (line solves) by puzzle size.
function exactBudgetFor(puzzle) {
  const cells = puzzle.width * puzzle.height;
  if (cells <= 1000) return 20000;
  if (cells <= 2600) return 150000;
  return 20000; // big puzzles: token attempt only, answered partial
}

for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const r = solvePuzzle(puzzle, { workBudget: exactBudgetFor(puzzle) });
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, r.grid));
}
