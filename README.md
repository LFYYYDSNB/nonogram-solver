[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/LFYYYDSNB/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/LFYYYDSNB/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram solver

Entry for the [make.fun bounty "Build the best nonogram solver, 2 December 2026"](https://make.fun/bounty/nonogram-solver-01-run-20261202)
($150, 50 places). One program answers all 10 puzzles of a set in a single
run of at most 60 seconds.

## How to run

Node 22 runs `node main.ts` (plain JavaScript, no dependencies, Node built-ins
only). It reads `/input/<id>/puzzle.txt` for `i001`–`i010` and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).
For local testing the kit's convention works too:

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Method

Exact solver (`solver.mjs`, written from scratch, no kit code copied):

- **Line solving** — forward/backward dynamic programming over the block
  placements of a line: every arrangement consistent with the clue is
  weighed, and the cells all arrangements agree on are forced.
- **Propagation** — line solving to a fixed point over rows and columns,
  with dirty-line tracking.
- **Probing** — at every search node, each unknown cell is tried filled and
  empty with propagation; a value that contradicts is ruled out, and cells
  both trials agree on are set. This is what cracks the mid-size puzzles:
  plain propagation + DFS burns its whole budget on them, while probing at
  each node collapses the tree (the 44×43 practice puzzle: 6 nodes).
- **Search** — depth-first search branching on the line with the fewest
  unknown cells; the branch cell is chosen by lookahead (both values are
  trialled, the most constraining cell wins, and a contradicting trial
  forces the cell outright).
- **Budgeting by work, not by clock** — the search counts line solves, never
  reads the wall clock, and uses no randomness, so two runs on the same set
  write byte-identical outputs (verified). Work budgets are set by puzzle
  size in `main.ts`.

## Results (kit practice set, verified with the kit checker)

| set | solved | score | wall (this machine) |
| --- | --- | --- | --- |
| practice | 6/10 | **600,000** | ~5 s |
| 6 freshly generated sets (kit generator) | 4–6/10 | 400,000–600,000 | 3–8 s |

The house baseline (line-guess 1.0.0) scores **200,000** on the practice set
(2/10), so this entry beats it by 2–3× on every set tested. The four 60–70
puzzles at ~0.51 density are out of reach of this exact search (they burn
millions of line solves without solving — the kit's own reference search
fails them too), so they get a small token budget and are answered with
their partial grid; that keeps the whole set well inside the 60-second wall.

## Files

- `main.ts` — entry point: reads the set, solves each puzzle, writes answers.
- `solver.mjs` — the solver core (parsing, line DP, propagation, probing, search).
- `LICENSE` — MIT.

## Known limits

- The 60–70 puzzles are not solved (see above). A simulated-annealing
  fallback was prototyped during development (`dev/anneal.mjs`): after
  1.6M moves its column cost plateaus around 160 flips from a solution, so
  it is **not** part of this entry.
- No recorded build session was used: the kit's `bundle` command only reads
  session logs from harnesses such as Claude Code / Codex / Cursor, and this
  environment (Muse) is not among them, so no verifiable recording path
  exists here. This bounty's `competition.yaml` sets `min_authored_coverage: 0`.
