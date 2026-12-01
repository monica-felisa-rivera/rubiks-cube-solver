// Rubik's Cube solver for make.fun bounty
// "Build the best Rubik's Cube solver, 29 November 2026"
// slug: rubiks-cube-solver-01-run-20261129
// https://make.fun/bounty/rubiks-cube-solver-01-run-20261129
//
// Graded entry point: Node 22 runs `node /bot/main.ts`.
//   Input : /input/i001..i010/cube.txt — a 54-letter facelet string in
//           Kociemba order, faces U, R, F, D, L, B, nine facelets each.
//           Solved cube: UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB.
//   Output: /output/<id>/solution.txt — moves separated by white space,
//           each U/R/F/D/L/B alone (clockwise quarter), with 2 (half) or
//           ' (counter-clockwise quarter). Half-turn metric: each token
//           counts as one move. At most 1,024 bytes per file.
//   Limits: one run answers all 10 cubes in at most 60 s total, 1 CPU,
//           512 MB, no network, deterministic (two runs must match
//           byte for byte). Repository at most 1 MiB.
//   Scoring (per cube): 0 if unsolved; otherwise
//           200 + 800 * min(1, par/moves)^2, par = scramble length - 2
//           (14..16). Score = 1000 * mean(points) over 10 cubes.
//           House baseline (two-phase 1.0.0) scores 564,967 on the
//           practice set (21-22 moves per cube); beating it needs
//           shorter solutions, about 20 moves on average.
//
// Design: Kociemba two-phase search, written from scratch in this file,
// Node built-ins only, nothing installed. Pruning tables are generated
// at run time (so the repository stays far under 1 MiB), the search is
// cut off by a fixed NODE budget, never by the wall clock, so two runs
// are identical. Phase 1 solves corner twist, edge flip and the UD
// slice; phase 2 solves corner/edge permutations using only
// U, D, U2, D2, R2, L2, F2, B2. Several phase-1 solutions are tried
// and the shortest total (<= 22 moves) is kept; a second attempt with
// a different move order runs when the first is longer than 20 moves.
//
// The face-turn definitions below are the standard cube model
// (Kociemba / cubejs): the six face turns as cubie permutations and
// orientation changes, faces in U, R, F, D, L, B order, corners
// URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges
// UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
// This is the same cube definition the bounty kit itself uses
// (generator/subject/cube.mjs); it is the definition of the puzzle,
// not an entry's solution code.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const FACE_COUNT = 6;
// move number: face * 3 + power, power 0 = quarter clockwise,
// 1 = half turn, 2 = counter-clockwise quarter.
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of each face
const ALL_MOVES = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) ALL_MOVES.push(f * 3 + p);
// Phase-2 moves only: U, U', U2, D, D', D2, R2, L2, F2, B2.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

// ---- Cubie model -------------------------------------------------------
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function solvedState() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

function applyFace(s, face) {
  const m = BASIC[face];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = s.cp[m.cp[i]]; co[i] = (s.co[m.cp[i]] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = s.ep[m.ep[i]]; eo[i] = (s.eo[m.ep[i]] + m.eo[i]) % 2; }
  return { cp, co, ep, eo };
}

function applyMove(s, move) {
  let r = s;
  const face = (move / 3) | 0;
  const times = (move % 3) + 1;
  for (let k = 0; k < times; k++) r = applyFace(r, face);
  return r;
}

function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// Facelet positions (Kociemba order, faces U,R,F,D,L,B).
const fIdx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fIdx('U', 9), fIdx('R', 1), fIdx('F', 3)], [fIdx('U', 7), fIdx('F', 1), fIdx('L', 3)],
  [fIdx('U', 1), fIdx('L', 1), fIdx('B', 3)], [fIdx('U', 3), fIdx('B', 1), fIdx('R', 3)],
  [fIdx('D', 3), fIdx('F', 9), fIdx('R', 7)], [fIdx('D', 1), fIdx('L', 9), fIdx('F', 7)],
  [fIdx('D', 7), fIdx('B', 9), fIdx('L', 7)], [fIdx('D', 9), fIdx('R', 9), fIdx('B', 7)],
];
const EDGE_FACELET = [
  [fIdx('U', 6), fIdx('R', 2)], [fIdx('U', 8), fIdx('F', 2)], [fIdx('U', 4), fIdx('L', 2)], [fIdx('U', 2), fIdx('B', 2)],
  [fIdx('D', 6), fIdx('R', 8)], [fIdx('D', 2), fIdx('F', 8)], [fIdx('D', 4), fIdx('L', 8)], [fIdx('D', 8), fIdx('B', 8)],
  [fIdx('F', 6), fIdx('R', 4)], [fIdx('F', 4), fIdx('L', 6)], [fIdx('B', 6), fIdx('L', 4)], [fIdx('B', 4), fIdx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(str) {
  const s = str.trim();
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

// ---- Coordinates -------------------------------------------------------
// twist: corner orientation, 3^7 = 2187 (co[0..6] base-3, co[7] implied)
// flip:  edge orientation, 2^11 = 2048 (eo[0..10] base-2, eo[11] implied)
// slice: positions of the 4 middle-layer edges (FR,FL,BL,BR = ep 8..11)
//        among the 12 edge slots, combinatorial rank 0..494
// cornerPerm: permutation of 8 corners, factorial number system, 0..40319
// edgePerm:   permutation of the 8 U/D edges, 0..40319
// middlePerm: permutation of the 4 middle edges, 0..23
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const C = [];
for (let n = 0; n <= 12; n++) { C[n] = []; for (let k = 0; k <= 12; k++) C[n][k] = (k === 0 || k === n) ? 1 : (k > n ? 0 : C[n - 1][k - 1] + C[n - 1][k]); }

function twistIdx(s) { let x = 0; for (let i = 6; i >= 0; i--) x = x * 3 + s.co[i]; return x; }
function flipIdx(s) { let x = 0; for (let i = 10; i >= 0; i--) x = x * 2 + s.eo[i]; return x; }
function sliceIdx(s) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (s.ep[i] >= 8) pos.push(i);
  // Rank of the middle-edge positions, reversed so the solved cube is 0:
  // solved positions are 8,9,10,11, whose raw rank is 494.
  return 494 - (C[pos[0]][1] + C[pos[1]][2] + C[pos[2]][3] + C[pos[3]][4]);
}
function permIdx(arr, n) {
  let x = 0;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++; x += c * FACT[n - 1 - i]; }
  return x;
}
function cornerPermIdx(s) { return permIdx(s.cp, 8); }
function edgePermIdx(s) { return permIdx(s.ep.slice(0, 8), 8); }
function middlePermIdx(s) { return permIdx(s.ep.slice(8, 12).map((v) => v - 8), 4); }

// Decoders: a coordinate value -> a cubie state with everything else solved.
function twistDecode(idx) {
  const s = solvedState();
  let sum = 0;
  for (let i = 0; i < 7; i++) { s.co[i] = idx % 3; sum += s.co[i]; idx = (idx / 3) | 0; }
  s.co[7] = (3 - (sum % 3)) % 3;
  return s;
}
function flipDecode(idx) {
  const s = solvedState();
  let sum = 0;
  for (let i = 0; i < 11; i++) { s.eo[i] = idx % 2; sum += s.eo[i]; idx = (idx / 2) | 0; }
  s.eo[11] = sum % 2;
  return s;
}
function sliceDecode(idx) {
  const s = solvedState();
  const pos = [0, 0, 0, 0];
  let r = 494 - idx;
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (C[p + 1][k + 1] <= r) p++;
    pos[k] = p; r -= C[p][k + 1];
  }
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  const mid = [8, 9, 10, 11];
  for (let i = 0, mi = 0, ri = 0; i < 12; i++) {
    if (pos.includes(i)) s.ep[i] = mid[mi++];
    else s.ep[i] = rest[ri++];
  }
  return s;
}
function permDecode(idx, n, base) {
  // Lehmer unranking for a permutation of 0..n-1, offset by base.
  const items = [];
  for (let i = 0; i < n; i++) items.push(i);
  const perm = [];
  let x = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (x / f) | 0; x %= f;
    perm.push(items.splice(q, 1)[0]);
  }
  return perm.map((v) => v + base);
}
function cornerPermDecode(idx) { const s = solvedState(); s.cp = permDecode(idx, 8, 0); return s; }
function edgePermDecode(idx) { const s = solvedState(); s.ep = [...permDecode(idx, 8, 0), 8, 9, 10, 11]; return s; }
function middlePermDecode(idx) { const s = solvedState(); s.ep = [0, 1, 2, 3, 4, 5, 6, 7, ...permDecode(idx, 4, 8)]; return s; }

// ---- Move tables (generated at run time) -------------------------------
function buildMoveTable(n, decode, encode, moves) {
  const table = new Uint16Array(n * moves.length);
  for (let i = 0; i < n; i++) {
    const base = decode(i);
    for (let mi = 0; mi < moves.length; mi++) {
      table[i * moves.length + mi] = encode(applyMove(base, moves[mi]));
    }
  }
  return table;
}

const twistMove = buildMoveTable(2187, twistDecode, twistIdx, ALL_MOVES);
const flipMove = buildMoveTable(2048, flipDecode, flipIdx, ALL_MOVES);
const sliceMove = buildMoveTable(495, sliceDecode, sliceIdx, ALL_MOVES);
const cornerMove = buildMoveTable(40320, cornerPermDecode, cornerPermIdx, PHASE2_MOVES);
const edgeMove = buildMoveTable(40320, edgePermDecode, edgePermIdx, PHASE2_MOVES);
const middleMove = buildMoveTable(24, middlePermDecode, middlePermIdx, PHASE2_MOVES);

// ---- Pruning tables (BFS from the solved coordinate) -------------------
function buildPrune(n, moveTable, moveCount) {
  const depth = new Int8Array(n).fill(-1);
  depth[0] = 0;
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = depth[cur];
    const base = cur * moveCount;
    for (let m = 0; m < moveCount; m++) {
      const nxt = moveTable[base + m];
      if (depth[nxt] < 0) { depth[nxt] = d + 1; queue[tail++] = nxt; }
    }
  }
  return depth;
}

function buildPrune2(n1, n2, move1, move2, moveCount) {
  // Combined table over (coord1, coord2): index = coord1 * n2 + coord2.
  const n = n1 * n2;
  const depth = new Int8Array(n).fill(-1);
  depth[0] = 0;
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = depth[cur];
    const c1 = (cur / n2) | 0, c2 = cur % n2;
    for (let m = 0; m < moveCount; m++) {
      const nxt = move1[c1 * moveCount + m] * n2 + move2[c2 * moveCount + m];
      if (depth[nxt] < 0) { depth[nxt] = d + 1; queue[tail++] = nxt; }
    }
  }
  return depth;
}

const twistSlicePrune = buildPrune2(2187, 495, twistMove, sliceMove, 18);
const flipSlicePrune = buildPrune2(2048, 495, flipMove, sliceMove, 18);
const cornerPrune = buildPrune(40320, cornerMove, 10);
const edgePrune = buildPrune(40320, edgeMove, 10);
const middlePrune = buildPrune(24, middleMove, 10);
const cornerMiddlePrune = buildPrune2(40320, 24, cornerMove, middleMove, 10);
const edgeMiddlePrune = buildPrune2(40320, 24, edgeMove, middleMove, 10);



// ---- Search ------------------------------------------------------------
// Deterministic node-budgeted IDA* two-phase search. No wall clock is
// read anywhere, so two runs produce identical output. The search tracks
// coordinates, not cubie arrays: a node is a few table lookups.
//
// Strategy, in two passes over each cube:
//   1. Guarantee: phase-1 solutions are enumerated in order of increasing
//      depth, and for each, phase 2 is searched from its lower bound up
//      to what is left of 22 moves. The first solution found is kept.
//      A single phase-2 search can legitimately need hundreds of
//      thousands of nodes, so this pass gets a large slice of the budget.
//   2. Improve: with the remaining budget, more phase-1 candidates are
//      tried (deeper phase-1 depths first, then other move orders) and
//      phase 2 is searched only for a total shorter than the best so
//      far. It stops when the best is 19 moves or the budget is spent.
// A phase-1 solution whose last move is itself a phase-2 move is skipped:
// the same solution with that move counted in phase 2 is already covered
// at a shorter phase-1 depth. The first phase-2 move also respects the
// move restriction against the last phase-1 move's face.
const NODE_BUDGET_PER_CUBE = 4000000;
const MAX_TOTAL = 22;
const MAX_PHASE1 = 12;
let nodes = 0;
let budgetExceeded = false;

function allowedMove(face, prevFace) {
  if (face === prevFace) return false;
  if (prevFace >= 0 && OPP[face] === prevFace && face < prevFace) return false;
  return true;
}

// Is move m a phase-2 move (U/D quarter or half, or R2/L2/F2/B2)?
function isPhase2Move(m) {
  const face = (m / 3) | 0;
  return face === 0 || face === 3 || (m % 3) === 1;
}

function phase1HeuristicIdx(tw, fl, sl) {
  const a = twistSlicePrune[tw * 495 + sl];
  const b = flipSlicePrune[fl * 495 + sl];
  return a > b ? a : b;
}
function phase2HeuristicIdx(cp, ep, mp) {
  const a = cornerMiddlePrune[cp * 24 + mp];
  const b = edgeMiddlePrune[ep * 24 + mp];
  return a > b ? a : b;
}

// Phase-2 IDA* over coordinates. Returns the move list, or null. If the
// attempt runs out of its node slice, sets attemptAborted and returns null.
let attemptAborted = false;
let attemptStartNodes = 0;
const PHASE2_SLICE = 500000;

function phase2Search(cp, ep, mp, cap, lastFace) {
  const h0 = phase2HeuristicIdx(cp, ep, mp);
  if (h0 > cap) return null;
  attemptStartNodes = nodes;
  attemptAborted = false;
  for (let depth = h0; depth <= cap; depth++) {
    const path = [];
    const found = phase2DFS(cp, ep, mp, depth, lastFace, path);
    if (found) return found;
    if (budgetExceeded || attemptAborted) return null;
  }
  return null;
}

function phase2DFS(cp, ep, mp, remaining, prevFace, path) {
  if (budgetExceeded || attemptAborted) return null;
  nodes++;
  if (nodes > NODE_BUDGET_PER_CUBE) { budgetExceeded = true; return null; }
  if (nodes - attemptStartNodes > PHASE2_SLICE) { attemptAborted = true; return null; }
  if (remaining === 0) return (cp === 0 && ep === 0 && mp === 0) ? [...path] : null;
  if (phase2HeuristicIdx(cp, ep, mp) > remaining) return null;
  for (let mi = 0; mi < PHASE2_MOVES.length; mi++) {
    const move = PHASE2_MOVES[mi];
    const face = (move / 3) | 0;
    if (!allowedMove(face, prevFace)) continue;
    const ncp = cornerMove[cp * 10 + mi];
    const nep = edgeMove[ep * 10 + mi];
    const nmp = middleMove[mp * 10 + mi];
    path.push(move);
    const r = phase2DFS(ncp, nep, nmp, remaining - 1, face, path);
    path.pop();
    if (r) return r;
    if (budgetExceeded || attemptAborted) return null;
  }
  return null;
}

// Enumerate phase-1 solutions at exactly `depth`, calling `onFound` for
// each; `onFound` returns true to stop. Coordinates are tracked by index.
function phase1AtDepth(tw, fl, sl, depth, moveOrder, onFound) {
  if (phase1HeuristicIdx(tw, fl, sl) > depth) return false;
  const path = [];
  return phase1DFS(tw, fl, sl, depth, -1, path, moveOrder, onFound);
}

function phase1DFS(tw, fl, sl, remaining, prevFace, path, moveOrder, onFound) {
  if (budgetExceeded) return false;
  nodes++;
  if (nodes > NODE_BUDGET_PER_CUBE) { budgetExceeded = true; return false; }
  if (remaining === 0) {
    if (tw === 0 && fl === 0 && sl === 0) {
      const lastMove = path.length ? path[path.length - 1] : -1;
      if (lastMove >= 0 && isPhase2Move(lastMove)) return false; // duplicate
      return onFound([...path]);
    }
    return false;
  }
  if (phase1HeuristicIdx(tw, fl, sl) > remaining) return false;
  for (let mi = 0; mi < moveOrder.length; mi++) {
    const move = moveOrder[mi];
    const face = (move / 3) | 0;
    if (!allowedMove(face, prevFace)) continue;
    const ntw = twistMove[tw * 18 + move];
    const nfl = flipMove[fl * 18 + move];
    const nsl = sliceMove[sl * 18 + move];
    path.push(move);
    const stop = phase1DFS(ntw, nfl, nsl, remaining - 1, face, path, moveOrder, onFound);
    path.pop();
    if (stop) return true;
    if (budgetExceeded) return false;
  }
  return false;
}

function solveOne(start) {
  if (isSolved(start)) return [];
  const tw0 = twistIdx(start), fl0 = flipIdx(start), sl0 = sliceIdx(start);
  if (process.env.SOLVER_DEBUG) {
    console.error('debug: twist', tw0, 'flip', fl0, 'slice', sl0, 'h1', phase1HeuristicIdx(tw0, fl0, sl0),
      'h2', phase2HeuristicIdx(cornerPermIdx(start), edgePermIdx(start), middlePermIdx(start)));
  }
  const moveOrders = [
    ALL_MOVES,
    [...ALL_MOVES].reverse(),
    [6, 7, 8, 15, 16, 17, 0, 1, 2, 9, 10, 11, 3, 4, 5, 12, 13, 14], // F/B first
  ];
  let best = null;
  let bestLen = MAX_TOTAL + 1;
  nodes = 0;
  budgetExceeded = false;

  const tryCandidate = (p1) => {
    const after = p1.reduce((st, mv) => applyMove(st, mv), start);
    const cap = Math.min(MAX_TOTAL, bestLen - 1) - p1.length;
    if (cap < 0) return false;
    const lastFace = p1.length ? (p1[p1.length - 1] / 3) | 0 : -1;
    const p2 = phase2Search(cornerPermIdx(after), edgePermIdx(after), middlePermIdx(after), cap, lastFace);
    if (process.env.SOLVER_DEBUG) console.error('debug:   p1', p1.map(moveName).join(' '), '-> p2', p2 ? p2.map(moveName).join(' ') : null, 'aborted', attemptAborted, 'nodes', nodes);
    if (p2) {
      const total = [...p1, ...p2];
      if (total.length < bestLen) { best = total; bestLen = total.length; }
      return true;
    }
    return false;
  };

  // Pass 1 — guarantee a solution of at most 22 moves: phase-1 depths
  // in increasing order, first solution wins.
  for (let depth = phase1HeuristicIdx(tw0, fl0, sl0); depth <= MAX_PHASE1 && !best && !budgetExceeded; depth++) {
    phase1AtDepth(tw0, fl0, sl0, depth, moveOrders[0], (p1) => {
      if (tryCandidate(p1)) return true;
      return false;
    });
  }

  // Pass 2 — improve: deeper phase-1 depths first, then other move
  // orders, phase 2 only for a total shorter than the best so far.
  if (best && bestLen > 19 && !budgetExceeded) {
    const depths = [];
    for (let d = MAX_PHASE1; d >= 0; d--) depths.push(d);
    depths.push(MAX_PHASE1 + 1);
    for (let attempt = 0; attempt < moveOrders.length && bestLen > 19 && !budgetExceeded; attempt++) {
      for (const depth of depths) {
        if (bestLen <= 19 || budgetExceeded) break;
        let tried = 0;
        phase1AtDepth(tw0, fl0, sl0, depth, moveOrders[attempt], (p1) => {
          tried++;
          tryCandidate(p1);
          if (tried >= 25) return true;
          return false;
        });
      }
    }
  }
  return best;
}

// ---- Main: /input/<id>/cube.txt -> /output/<id>/solution.txt -----------
function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  let ids = [];
  try { ids = readdirSync(inputDir).filter((d) => /^[a-zA-Z0-9_-]+$/.test(d)).sort(); } catch { ids = []; }
  for (const id of ids) {
    let cube = null;
    try { cube = fromFacelets(readFileSync(join(inputDir, id, 'cube.txt'), 'utf8')); } catch { cube = null; }
    let moves = [];
    if (cube) {
      try { moves = solveOne(cube) || []; } catch { moves = []; }
    }
    const outDir = join(outputDir, id);
    try { mkdirSync(outDir, { recursive: true }); } catch {}
    writeFileSync(join(outDir, 'solution.txt'), moves.map(moveName).join(' ') + (moves.length ? '\n' : ''), 'utf8');
  }
}

main();
