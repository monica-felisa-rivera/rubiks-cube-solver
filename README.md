# Rubik's Cube solver — make.fun bounty

Entry for **"Build the best Rubik's Cube solver, 29 November 2026"**
(bounty slug `rubiks-cube-solver-01-run-20261129`,
https://make.fun/bounty/rubiks-cube-solver-01-run-20261129),
$175 USDC in prizes, 50 places paid. Entries close
**Wednesday 2026-12-02 12:00 UTC (06:00 America/Mexico_City)**.

## Which file is graded

**`main.ts` is the graded entry.** The bounty runs `node /bot/main.ts`
(Node 22, nothing installed, JavaScript/TypeScript source only), so a
Python-only entry would not be graded. `main.py` is a faithful Python
port of the same algorithm, kept for local testing and inspection only;
the grader never runs it.

## How to run (local test)

The solver needs no dependencies and no network. It reads the input
directory and writes the output directory from the environment, exactly
as the grader does:

```sh
# practice set (10 cubes, shipped in the bounty kit)
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts

# Python mirror (same format, slower — about 40 s for the practice set)
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out python3 main.py
```

## Input / output format

- Input: `/input/<id>/cube.txt` — one 54-letter facelet string in
  Kociemba order, faces U, R, F, D, L, B, nine facelets per face,
  row by row as seen from outside. The solved cube is
  `UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB`.
- Output: `/output/<id>/solution.txt` — moves separated by white space,
  each a face letter `U/R/F/D/L/B` alone (clockwise quarter turn), with
  `2` for a half turn or `'` for a counter-clockwise quarter turn.
  Half-turn metric: each token counts as one move. Every instance gets
  a file; an empty file means the cube was already solved (or, if the
  solver failed, that the instance is left unanswered and scores 0).
- Scoring per cube: 0 if unsolved; otherwise
  `200 + 800 * min(1, par/moves)^2`, where `par` = scramble length − 2
  (14–16 for the 16–18 move scrambles). Total score is
  1000 × the mean points over the 10 cubes.

## Design

Kociemba two-phase search, written from scratch in this repository
(Node built-ins only for `main.ts`, Python standard library only for
`main.py`):

- **Coordinates:** corner twist (2187), edge flip (2048), UD slice
  (495), corner permutation (40320), UD-edge permutation (40320) and
  middle-edge permutation (24), derived from the standard cubie model
  (faces U, R, F, D, L, B; corners URF, UFL, ULB, UBR, DFR, DLF, DBL,
  DRB; edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR).
- **Tables generated at run time** (so the repository stays far under
  the 1 MiB cap): move tables for every coordinate, and BFS pruning
  tables — twist+slice (2187×495), flip+slice (2048×495),
  corner-permutation+middle (40320×24) and edge-permutation+middle
  (40320×24).
- **Search:** deterministic IDA* two-phase search, cut off by a fixed
  node budget, never by the wall clock — two runs produce byte-identical
  output. Pass 1 guarantees a solution of at most 22 moves (phase-1
  solutions in increasing depth, phase 2 searched from its lower bound
  up to what is left of 22). Pass 2 then improves it, trying deeper
  phase-1 depths and other move orders, keeping the shortest total
  found. Phase 2 uses only U, D, U2, D2, R2, L2, F2, B2.
- **Limits respected:** one run, 60 s for all 10 cubes, 1 CPU,
  512 MB, no network, deterministic output. Measured locally:
  about 2 s for the practice set (see below).

## Test results (local, 2026-12-01)

Practice set (10 cubes from the bounty kit; house baseline
two-phase 1.0.0 scores **564,967** on the same set, 21–22 moves):

| cube | par | moves | points |
|------|-----|-------|--------|
| i001 | 14 | 16 | 812.5 |
| i002 | 15 | 21 | 608.2 |
| i003 | 14 | 22 | 524.0 |
| i004 | 14 | 21 | 555.6 |
| i005 | 16 | 20 | 712.0 |
| i006 | 14 | 20 | 592.0 |
| i007 | 14 | 22 | 524.0 |
| i008 | 15 | 19 | 698.6 |
| i009 | 16 | 22 | 623.1 |
| i010 | 15 | 21 | 608.2 |

**Practice score: 625,807** (mean 625.8 points), 10/10 solved,
all solutions verified with the kit's own checker. Total run time
about 2.0 s for the 10 cubes on this machine (table generation
included). Running the entry twice produces byte-identical output.

30 fresh random scrambles (16–18 moves, no same-face neighbours,
seeded generator, verified with the kit's checker):

- **30/30 solved, average 20.47 moves, max 22 moves, score 640,635.**
- Average about 0.07 s per cube after the one-time table build;
  slowest 10-cube set took 1.8 s in total.

`main.py` (same algorithm, same node budgets) reproduces the practice
result exactly — 10/10 solved, score 625,807 — in about 39 s.

## Files

- `main.ts` — the graded entry (Node 22, no dependencies).
- `main.py` — Python mirror of the same solver, local testing only.
- `LICENSE` — MIT.
- `.makefun/owner.json` — the Make.fun wallet that owns this entry
  (public address only, no secret).

## Still to do before submitting (not done here)

- Create the public GitHub repository (after 2026-11-29T12:00:00Z) and
  push this code, with the MIT licence, on a branch.
- Set the repository About: website = the bounty page, topic `makefun`.
- Submit the repo to make.fun (entry signed with the linked wallet —
  Phantom `EC7V…szf9` — message `make.fun entry v1`, at most 10 minutes
  old), and the build transcripts / source bundle the submission form
  asks for. The entry must be submitted before the deadline above.
- The kit's grade-local run is a final check before submitting.
