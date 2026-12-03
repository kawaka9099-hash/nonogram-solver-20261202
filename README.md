# Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/kawaka9099-hash/nonogram-solver-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/kawaka9099-hash/nonogram-solver-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A fast, deterministic nonogram (paint-by-numbers) solver written in plain
JavaScript for Node 22, built for the
[make.fun bounty "Build the best nonogram solver, 2 December 2026"](https://make.fun/bounty/nonogram-solver-01-run-20261202).

## How it works

- **Line solver** — for each row/column, a forward/backward dynamic program
  over the block clues computes exactly which cells can be filled and which
  can be empty in some placement consistent with the cells already known.
  Scratch buffers are reused and block-clear tests use prefix sums, so each
  line solve is O(length x blocks).
- **Propagation** — forced cells are applied through a queue until every
  line is at a fixed point.
- **Search** — when propagation stalls, depth-first search branches on the
  most constrained unknown cell (fewest unknowns in its row + column),
  filled first. The search budget is counted in line-solver calls, never
  in wall-clock time, so two runs on the same input write identical bytes.
- **Fallback** — if a puzzle exhausts its work budget, the solver still
  writes a grid in the stated format (whatever propagation forced, the
  rest empty), so the instance stays answered.

## Input / output

The program reads `/input/<id>/puzzle.txt` for every instance (`W H`,
then the row clues, then the column clues) and writes
`/output/<id>/solution.txt` — one line per row of `#` / `.` characters.

## Local run (practice set)

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Practice-set result

| instance | size | result |
|----------|------|--------|
| i001 | 22x17 | solved |
| i002 | 23x20 | solved |
| i003 | 30x24 | solved |
| i004 | 26x21 | solved |
| i005 | 44x43 | not solved within budget |
| i006 | 49x40 | solved |
| i007 | 61x66 | not solved within budget |
| i008 | 60x67 | not solved within budget |
| i009 | 65x69 | not solved within budget |
| i010 | 65x68 | not solved within budget |

Score on the practice set: **500,000 / 1,000,000** (5 of 10), in about
9 seconds for the whole set — well inside the 60-second wall budget.
The house baseline (make.fun's line-guess 1.0.0) scores 200,000 on the
same set.

## License

MIT — see [LICENSE](LICENSE).
