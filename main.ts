// SPDX-License-Identifier: MIT
// Nonogram solver: constraint propagation over lines (dynamic-programming
// line solver) plus depth-first search with single-cell branching.
//
// Input:  /input/<id>/puzzle.txt — "W H", then H row clues, then W column
//         clues; each clue is space-separated block lengths, "0" for empty.
// Output: /output/<id>/solution.txt — H lines of W '#' / '.' characters.
//
// The search budget is counted in line-solver calls, never in wall-clock
// time, so two executions on the same input write identical bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = -1;
const EMPTY = 0;
const FILLED = 1;

// Total line-solver calls allowed across the whole set, and per puzzle.
// Counted work only: no clock is read anywhere in this program.
const GLOBAL_WORK_LIMIT = 600000;
const PER_PUZZLE_WORK_LIMIT = 60000;

function parsePuzzle(text) {
  const lines = text.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
  const [width, height] = lines[0].split(/\s+/).map(Number);
  const readClue = (line) => {
    const parts = line.split(/\s+/).filter((s) => s.length > 0).map(Number);
    if (parts.length === 1 && parts[0] === 0) return [];
    return parts;
  };
  const rows = [];
  for (let r = 0; r < height; r++) rows.push(readClue(lines[1 + r]));
  const cols = [];
  for (let c = 0; c < width; c++) cols.push(readClue(lines[1 + height + c]));
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Line solver.
//
// Given a line of length n, its block clue, and the cells already known,
// decide for every cell whether it can be filled and whether it can be
// empty in some placement of the blocks consistent with the known cells.
// Returns null when no placement is consistent (contradiction), otherwise
// { canFill, canEmpty } as Uint8Array(0/1) per cell.
//
// Method: forward DP pref[i][j] = the first j blocks fit in the first i
// cells; backward DP suff[i][j] = the last j blocks fit in cells i..n-1.
// A cell can be empty when some split of the blocks around it is feasible;
// it can be filled when some block covering it fits with a feasible prefix
// before the block and a feasible suffix after it. Scratch buffers are
// reused across calls; block-clear tests use a prefix sum, so every step
// is O(1).
// ---------------------------------------------------------------------------
class LineSolver {
  constructor(maxN, maxK) {
    this.maxK = maxK;
    const W = maxK + 1;
    this.pref = new Uint8Array((maxN + 1) * W);
    this.suff = new Uint8Array((maxN + 1) * W);
    this.canFill = new Uint8Array(maxN);
    this.canEmpty = new Uint8Array(maxN);
    this.emptyPrefix = new Int32Array(maxN + 1);
  }

  solve(n, clue, known) {
    const k = clue.length;
    const W = this.maxK + 1;
    const pref = this.pref;
    const suff = this.suff;
    const canFill = this.canFill;
    const canEmpty = this.canEmpty;
    const emptyPrefix = this.emptyPrefix;
    emptyPrefix[0] = 0;
    for (let i = 0; i < n; i++) emptyPrefix[i + 1] = emptyPrefix[i] + (known[i] === EMPTY ? 1 : 0);
    const blockClear = (s, e) => emptyPrefix[e] - emptyPrefix[s] === 0;

    pref.fill(0, 0, (n + 1) * W);
    suff.fill(0, 0, (n + 1) * W);
    canFill.fill(0, 0, n);
    canEmpty.fill(0, 0, n);

    pref[0] = 1;
    for (let i = 1; i <= n; i++) {
      pref[i * W] = pref[(i - 1) * W] && known[i - 1] !== FILLED ? 1 : 0;
    }
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      for (let i = 0; i <= n; i++) {
        let ok = 0;
        if (i > 0 && known[i - 1] !== FILLED && pref[(i - 1) * W + j]) ok = 1;
        if (!ok && i >= len && blockClear(i - len, i)) {
          if (i - len === 0) {
            if (pref[j - 1]) ok = 1;
          } else if (known[i - len - 1] !== FILLED && pref[(i - len - 1) * W + j - 1]) {
            ok = 1;
          }
        }
        pref[i * W + j] = ok;
      }
    }
    suff[n * W] = 1;
    for (let i = n - 1; i >= 0; i--) {
      suff[i * W] = suff[(i + 1) * W] && known[i] !== FILLED ? 1 : 0;
    }
    for (let j = 1; j <= k; j++) {
      const len = clue[k - j];
      for (let i = n; i >= 0; i--) {
        let ok = 0;
        if (i < n && known[i] !== FILLED && suff[(i + 1) * W + j]) ok = 1;
        if (!ok && i + len <= n && blockClear(i, i + len)) {
          if (i + len === n) {
            if (suff[n * W + j - 1]) ok = 1;
          } else if (known[i + len] !== FILLED && suff[(i + len + 1) * W + j - 1]) {
            ok = 1;
          }
        }
        suff[i * W + j] = ok;
      }
    }
    if (!pref[n * W + k]) return null;

    for (let p = 0; p < n; p++) {
      if (known[p] !== FILLED) {
        for (let j = 0; j <= k; j++) {
          if (pref[p * W + j] && suff[(p + 1) * W + (k - j)]) { canEmpty[p] = 1; break; }
        }
      }
    }
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= n; s++) {
        if (!blockClear(s, s + len)) continue;
        const preOk = s === 0 ? pref[j] : (known[s - 1] !== FILLED && pref[(s - 1) * W + j]);
        if (!preOk) continue;
        const e = s + len;
        const sufOk = e === n
          ? suff[n * W + (k - j - 1)]
          : (known[e] !== FILLED && suff[(e + 1) * W + (k - j - 1)]);
        if (!sufOk) continue;
        for (let t = s; t < e; t++) canFill[t] = 1;
      }
    }
    return { canFill, canEmpty };
  }
}

// ---------------------------------------------------------------------------
// Puzzle solver: propagation queue + DFS.
// ---------------------------------------------------------------------------
class Puzzle {
  constructor(width, height, rows, cols) {
    this.width = width;
    this.height = height;
    this.rows = rows;
    this.cols = cols;
    this.work = 0;
    let maxK = 0;
    for (const c of rows) maxK = Math.max(maxK, c.length);
    for (const c of cols) maxK = Math.max(maxK, c.length);
    this.lineSolver = new LineSolver(Math.max(width, height), maxK);
    this.lineBuf = new Int8Array(Math.max(width, height));
  }

  // Propagate forced cells in grid (Int8Array, -1/0/1) starting from the
  // queued lines. `seeds` lists line ids: 0..H-1 rows, H..H+W-1 columns.
  // Returns false on contradiction, true when a fixed point is reached.
  propagate(grid, seeds) {
    const { width: W, height: H } = this;
    const queue = seeds.slice();
    const inQueue = new Uint8Array(H + W);
    for (const id of queue) inQueue[id] = 1;
    let head = 0;
    while (head < queue.length) {
      const id = queue[head++];
      inQueue[id] = 0;
      const isRow = id < H;
      const idx = isRow ? id : id - H;
      const n = isRow ? W : H;
      const clue = isRow ? this.rows[idx] : this.cols[idx];
      const line = this.lineBuf;
      for (let p = 0; p < n; p++) {
        line[p] = isRow ? grid[idx * W + p] : grid[p * W + idx];
      }
      this.work++;
      const res = this.lineSolver.solve(n, clue, line);
      if (res === null) return false;
      const { canFill, canEmpty } = res;
      for (let p = 0; p < n; p++) {
        const at = isRow ? idx * W + p : p * W + idx;
        if (grid[at] !== UNKNOWN) continue;
        let value = UNKNOWN;
        if (canFill[p] && !canEmpty[p]) value = FILLED;
        else if (canEmpty[p] && !canFill[p]) value = EMPTY;
        if (value === UNKNOWN) continue;
        grid[at] = value;
        const rowId = isRow ? idx : p;
        const colId = H + (isRow ? p : idx);
        if (!inQueue[rowId]) { queue.push(rowId); inQueue[rowId] = 1; }
        if (!inQueue[colId]) { queue.push(colId); inQueue[colId] = 1; }
      }
    }
    return true;
  }

  // Pick the unknown cell whose row + column together have the fewest
  // unknown cells (most constrained), lowest index on ties.
  chooseBranch(grid) {
    const { width: W, height: H } = this;
    const rowLeft = new Int32Array(H);
    const colLeft = new Int32Array(W);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        if (grid[r * W + c] === UNKNOWN) { rowLeft[r]++; colLeft[c]++; }
      }
    }
    let best = -1;
    let bestScore = Infinity;
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        if (grid[r * W + c] !== UNKNOWN) continue;
        const score = rowLeft[r] + colLeft[c];
        if (score < bestScore) { bestScore = score; best = r * W + c; }
      }
    }
    return best;
  }

  // Depth-first search from a grid that is already at a fixed point except
  // for the seeded lines. Returns a solved grid, or null when this branch
  // fails or the work budget is exhausted.
  dfs(grid, seeds, ctx) {
    const { width: W, height: H } = this;
    if (!this.propagate(grid, seeds)) return null;
    let unknowns = 0;
    for (let i = 0; i < W * H; i++) if (grid[i] === UNKNOWN) unknowns++;
    if (unknowns === 0) return grid;
    if (this.work > ctx.limit) { ctx.aborted = true; return null; }
    const cell = this.chooseBranch(grid);
    if (cell < 0) return grid;
    const seeds2 = [Math.floor(cell / W), H + (cell % W)];
    for (const value of [FILLED, EMPTY]) {
      const next = grid.slice();
      next[cell] = value;
      const solved = this.dfs(next, seeds2, ctx);
      if (solved) return solved;
      if (ctx.aborted) return null;
    }
    return null;
  }
}

function solvePuzzle(puzzle, globalCtx) {
  const { width: W, height: H } = puzzle;
  const limit = Math.min(PER_PUZZLE_WORK_LIMIT, globalCtx.limit - globalCtx.used);
  const ctx = { limit, aborted: false };
  const startWork = puzzle.work;
  const grid = new Int8Array(W * H).fill(UNKNOWN);
  const allLines = Array.from({ length: H + W }, (_, i) => i);
  let solved = puzzle.dfs(grid, allLines, ctx);
  globalCtx.used += puzzle.work - startWork;
  if (!solved) {
    // Fallback: keep whatever propagation forced, leave the rest empty.
    // The output stays in the stated format (answered, even if unscored).
    const fallback = new Int8Array(W * H).fill(UNKNOWN);
    puzzle.propagate(fallback, allLines);
    for (let i = 0; i < W * H; i++) if (fallback[i] === UNKNOWN) fallback[i] = EMPTY;
    solved = fallback;
  }
  return solved;
}

function gridText(grid, width, height) {
  const out = [];
  for (let r = 0; r < height; r++) {
    let line = '';
    for (let c = 0; c < width; c++) line += grid[r * width + c] === FILLED ? '#' : '.';
    out.push(line);
  }
  return out.join('\n') + '\n';
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const globalCtx = { limit: GLOBAL_WORK_LIMIT, used: 0 };
  const ids = readdirSync(inputDir).sort().filter((id) => {
    try { return readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8').length > 0; }
    catch { return false; }
  });
  for (const id of ids) {
    const text = readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8');
    const { width, height, rows, cols } = parsePuzzle(text);
    const puzzle = new Puzzle(width, height, rows, cols);
    const solved = solvePuzzle(puzzle, globalCtx);
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), gridText(solved, width, height));
  }
}

main();
