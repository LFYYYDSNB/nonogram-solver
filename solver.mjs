// Nonogram solver core — written from scratch for the make.fun
// nonogram-solver-01 bounty. Pure functions, no I/O, no clock, no
// randomness: the same input always produces the same output.
//
// Grid cells: 0 = unknown, 1 = filled, 2 = empty. Row-major.
//
// Method: exact line solving (forward/backward DP over the block
// placements, every arrangement weighed, cells all arrangements agree
// on are forced), propagated to a fixed point over rows and columns,
// then depth-first search over the line with the fewest unknown cells,
// branching filled-first (planted density is ~0.5-0.66, so filled is
// the likelier value). Work is counted in line solves, never in wall
// time, so runs are deterministic.

export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

/** Parse puzzle.txt text into { width, height, rows, cols }. */
export function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

/** The block lengths of one line of filled/empty cells. */
export function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

const sameClue = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Whether a fully known grid satisfies every clue. */
export function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  for (let y = 0; y < H; y++) {
    if (!sameClue(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const col = new Array(H);
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!sameClue(lineClue(col), cols[x])) return false;
  }
  return true;
}

// Scratch buffers reused by solveLine so the hot path allocates nothing.
class Scratch {
  constructor() {
    this.fwd = new Uint8Array(0);
    this.bwd = new Uint8Array(0);
    this.emptyBefore = new Int32Array(0);
    this.filledBefore = new Int32Array(0);
    this.canEmpty = new Uint8Array(0);
    this.fillCover = new Int32Array(0);
  }
  ensure(L, k) {
    const needF = (k + 1) * (L + 1);
    const needB = (k + 1) * (L + 2);
    if (this.fwd.length < needF) this.fwd = new Uint8Array(needF * 2);
    if (this.bwd.length < needB) this.bwd = new Uint8Array(needB * 2);
    if (this.emptyBefore.length < L + 1) {
      this.emptyBefore = new Int32Array((L + 1) * 2);
      this.filledBefore = new Int32Array((L + 1) * 2);
    }
    if (this.canEmpty.length < L) this.canEmpty = new Uint8Array(L * 2);
    if (this.fillCover.length < L + 1) this.fillCover = new Int32Array((L + 1) * 2);
  }
}
const scratch = new Scratch();

/**
 * Solve one line exactly. `line` holds UNKNOWN/FILLED/EMPTY cells,
 * `clue` its block lengths. Writes every cell all consistent
 * arrangements agree on into `out` (UNKNOWN where they disagree).
 * Returns false when no arrangement fits (contradiction).
 */
export function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  scratch.ensure(L, k);
  const { fwd, bwd, emptyBefore, filledBefore, canEmpty, fillCover } = scratch;
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;

  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0, i).
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  // Boundary the DP reads but never writes (scratch buffers are reused,
  // so they must be reset, not left holding a previous line's values):
  // no block fits in an empty prefix, so fwd[j][0] = 0 for j >= 1.
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      if (!ok) {
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (j === 1) ok = fwd[s] === 1;
          else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
        }
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // bwd[j*(L+2)+i]: blocks j..k-1 fit in [i, L).
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  // Same boundary reset: no remaining block fits in an empty suffix,
  // so bwd[j][L] = 0 for j < k.
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      if (!ok) {
        const e = i + len;
        if (e <= L && noEmpty(i, e)) {
          if (j === k - 1) ok = bwd[k * W2 + e] === 1;
          else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
        }
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }

  // A cell can be empty iff some split (j blocks before, rest after) works.
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) {
      canEmpty[c] = 0;
      continue;
    }
    let e = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        e = 1;
        break;
      }
    }
    canEmpty[c] = e;
  }

  // A cell can be filled iff some feasible placement of some block covers it.
  fillCover.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left =
        j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1
          ? bwd[k * W2 + e] === 1
          : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillCover[s]++;
      fillCover[e]--;
    }
  }

  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillCover[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

/**
 * Propagate line solving to a fixed point on `grid` (changed in place).
 * Returns { status: 'solved' | 'stuck' | 'contradiction', work } where
 * work counts line solves. `budget` caps the line solves; hitting it
 * returns 'stuck'. `dirtyRows`/`dirtyCols` optionally restrict the
 * first pass to the lines that changed (used by probing trials).
 */
export function propagate(puzzle, grid, budget = Infinity, dirtyRows = null, dirtyCols = null) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      for (let x = 0; x < W; x++) rowBuf[x] = grid[y * W + x];
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, rows[y], rowOut)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      for (let y = 0; y < H; y++) colBuf[y] = grid[y * W + x];
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, cols[x], colOut)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction', work };
}

/**
 * One probing pass on `grid` (changed in place): every unknown cell is
 * tried filled and empty with propagation; a value that contradicts is
 * ruled out, and cells both trials agree on are set. Repeats while a
 * pass moves anything. Returns { status, work }. `budget` caps total
 * line solves; hitting it returns 'stuck' with the grid as it stands.
 */
export function probe(puzzle, grid, budget = Infinity) {
  const { width: W, height: H } = puzzle;
  let work = 0;
  let r = propagate(puzzle, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      // Trial FILLED.
      const gF = grid.slice();
      gF[cell] = FILLED;
      const drF = new Uint8Array(H);
      const dcF = new Uint8Array(W);
      drF[(cell / W) | 0] = 1;
      dcF[cell % W] = 1;
      const a = propagate(puzzle, gF, budget - work, drF, dcF);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(gF);
        return { status: 'solved', work };
      }
      if (work > budget) return { status: 'stuck', work };
      // Trial EMPTY.
      const gE = grid.slice();
      gE[cell] = EMPTY;
      const drE = new Uint8Array(H);
      const dcE = new Uint8Array(W);
      drE[(cell / W) | 0] = 1;
      dcE[cell % W] = 1;
      const b = propagate(puzzle, gE, budget - work, drE, dcE);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return { status: 'contradiction', work };
      }
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(gE);
        return { status: 'solved', work };
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(gE);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(gF);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && gF[i] !== UNKNOWN && gF[i] === gE[i]) {
            grid[i] = gF[i];
            changed = true;
          }
        }
        if (changed) {
          r = propagate(puzzle, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
          if (work > budget) return { status: 'stuck', work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

/** The unknown cell to branch on: first unknown cell of the line (row or column) with the fewest unknown cells. */
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/**
 * Solve one puzzle. Options:
 *   workBudget: max line solves for the whole search (default Infinity).
 *   probing:    run a probing pass at every search node (default true).
 *               Probing is what cracks the mid-size, low-density puzzles:
 *               plain propagation + DFS burns the whole budget on them,
 *               while probing at each node collapses the tree.
 *   nodeProbeBudget: max line solves spent on one node's probing pass.
 *   lookahead:  choose the branch cell by trialling both values on
 *               candidate cells and picking the most constraining one
 *               (default true). A trial that contradicts forces the cell.
 * Returns { grid, solved, work, nodes, probed }.
 * The returned grid is always full-length; unsolved cells stay UNKNOWN.
 */
export function solvePuzzle(
  puzzle,
  { workBudget = Infinity, probing = true, nodeProbeBudget = 100000, lookahead = true } = {},
) {
  const { width: W, height: H } = puzzle;
  const grid = new Int8Array(W * H);
  let work = 0;
  let nodes = 0;
  let solution = null;

  const settle = (g, budget) => {
    const r = probing ? probe(puzzle, g, budget) : propagate(puzzle, g, budget);
    work += r.work;
    return r.status;
  };

  // One trial: set cell to value on a copy and propagate from it.
  const trial = (g, cell, value, budget) => {
    const copy = g.slice();
    copy[cell] = value;
    const dr = new Uint8Array(H);
    const dc = new Uint8Array(W);
    dr[(cell / W) | 0] = 1;
    dc[cell % W] = 1;
    const r = propagate(puzzle, copy, budget, dr, dc);
    work += r.work;
    return { grid: copy, status: r.status };
  };

  const countSet = (a, b) => {
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== UNKNOWN && b[i] === UNKNOWN) n++;
    return n;
  };

  // Pick the branch cell by lookahead. Returns { solved, grid } when a
  // trial solves the puzzle, { forced: true } when a trial contradicts
  // (the cell is set in g to the other value), or { cell, order }.
  const chooseBranch = (g) => {
    // Candidate cells: first unknown cell of the most constrained lines.
    const lineStats = [];
    for (let y = 0; y < H; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < W; x++) {
        if (g[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0) lineStats.push({ n, first });
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < H; y++) {
        if (g[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0) lineStats.push({ n, first });
    }
    lineStats.sort((a, b) => a.n - b.n);
    const cands = [];
    const seen = new Set();
    for (const s of lineStats.slice(0, 16)) {
      if (!seen.has(s.first)) {
        seen.add(s.first);
        cands.push(s.first);
      }
    }
    let best = null;
    for (const cell of cands) {
      if (work >= workBudget) break;
      const f = trial(g, cell, FILLED, workBudget - work);
      if (f.status === 'solved') return { solved: true, grid: f.grid };
      if (f.status === 'contradiction') {
        g[cell] = EMPTY;
        return { forced: true };
      }
      if (work >= workBudget) break;
      const e = trial(g, cell, EMPTY, workBudget - work);
      if (e.status === 'solved') return { solved: true, grid: e.grid };
      if (e.status === 'contradiction') {
        g[cell] = FILLED;
        return { forced: true };
      }
      const setF = countSet(f.grid, g);
      const setE = countSet(e.grid, g);
      const score = setF + setE;
      if (!best || score > best.score) {
        best = { cell, score, order: setF >= setE ? [FILLED, EMPTY] : [EMPTY, FILLED] };
      }
    }
    if (!best) return { cell: branchCell(puzzle, g), order: [FILLED, EMPTY] };
    return { cell: best.cell, order: best.order };
  };

  const visit = (g) => {
    if (solution) return true;
    if (work >= workBudget) return false;
    nodes++;
    for (;;) {
      const status = settle(g, Math.min(nodeProbeBudget, workBudget - work));
      if (work >= workBudget) return false;
      if (status === 'contradiction') return false;
      if (status === 'solved') {
        solution = g;
        return true;
      }
      if (!lookahead) break;
      const pick = chooseBranch(g);
      if (pick.solved) {
        solution = pick.grid;
        return true;
      }
      if (pick.forced) continue; // a cell was forced; settle again
      // Branch on the chosen cell.
      for (const v of pick.order) {
        const next = g.slice();
        next[pick.cell] = v;
        if (visit(next)) return true;
        if (solution || work >= workBudget) return false;
      }
      return false;
    }
    // No lookahead: branch on the fewest-unknown line's first unknown cell.
    const cell = branchCell(puzzle, g);
    if (cell < 0) return false;
    for (const v of [FILLED, EMPTY]) {
      const next = g.slice();
      next[cell] = v;
      if (visit(next)) return true;
      if (solution || work >= workBudget) return false;
    }
    return false;
  };

  const ok = visit(grid);
  return { grid: solution ?? grid, solved: ok, work, nodes, probed: probing };
}

/** Render a grid as solution.txt text. */
export function gridText(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += grid[y * W + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}
