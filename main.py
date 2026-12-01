#!/usr/bin/env python3
"""Rubik's Cube solver for make.fun bounty
"Build the best Rubik's Cube solver, 29 November 2026"
slug: rubiks-cube-solver-01-run-20261129
https://make.fun/bounty/rubiks-cube-solver-01-run-20261129

LOCAL TEST MIRROR ONLY. The graded entry is main.ts (Node 22 runs
`node /bot/main.ts`); this Python file is NOT run by the grader. It is a
faithful port of the same Kociemba two-phase algorithm, provided so the
solver can be run and inspected with only a Python interpreter, and so
the algorithm can be tested locally without Node. It reads and writes
the same format as main.ts:

    MAKEFUN_INPUT_DIR=.../practice/input MAKEFUN_OUTPUT_DIR=.../out \
        python3 main.py

  Input : <input>/<id>/cube.txt — a 54-letter facelet string in Kociemba
          order, faces U, R, F, D, L, B, nine facelets each.
  Output: <output>/<id>/solution.txt — moves separated by white space,
          each U/R/F/D/L/B alone (clockwise quarter), with 2 (half) or
          ' (counter-clockwise quarter). Half-turn metric.

Because Python is far slower than Node at this search, the node budgets
here are smaller than in main.ts, so solutions may be a move or two
longer and the run slower. The tables are generated at run time (so the
repository stays far under 1 MiB) and the search is cut off by a fixed
NODE budget, never by the wall clock, so two runs are identical.

Design: Kociemba two-phase search. Phase 1 solves corner twist, edge
flip and the UD slice; phase 2 solves corner/edge permutations using
only U, D, U2, D2, R2, L2, F2, B2. Several phase-1 solutions are tried
and the shortest total (<= 22 moves) is kept.

The face-turn definitions are the standard cube model (Kociemba /
cubejs): the six face turns as cubie permutations and orientation
changes, faces in U, R, F, D, L, B order, corners
URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges
UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
"""

import os
import sys
from collections import deque

FACES = "URFDLB"
OPP = [3, 4, 5, 0, 1, 2]
ALL_MOVES = [f * 3 + p for f in range(6) for p in range(3)]
# Phase-2 moves only: U, U', U2, D, D', D2, R2, L2, F2, B2.
PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]


def move_name(m):
    return FACES[m // 3] + ["", "2", "'"][m % 3]


# ---------------------------------------------------------------- cubie model
BASIC = [
    {"cp": [3, 0, 1, 2, 4, 5, 6, 7], "co": [0, 0, 0, 0, 0, 0, 0, 0],
     "ep": [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], "eo": [0] * 12},
    {"cp": [4, 1, 2, 0, 7, 5, 6, 3], "co": [2, 0, 0, 1, 1, 0, 0, 2],
     "ep": [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], "eo": [0] * 12},
    {"cp": [1, 5, 2, 3, 0, 4, 6, 7], "co": [1, 2, 0, 0, 2, 1, 0, 0],
     "ep": [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], "eo": [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]},
    {"cp": [0, 1, 2, 3, 5, 6, 7, 4], "co": [0, 0, 0, 0, 0, 0, 0, 0],
     "ep": [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], "eo": [0] * 12},
    {"cp": [0, 2, 6, 3, 4, 1, 5, 7], "co": [0, 1, 2, 0, 0, 2, 1, 0],
     "ep": [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], "eo": [0] * 12},
    {"cp": [0, 1, 3, 7, 4, 5, 2, 6], "co": [0, 0, 1, 2, 0, 0, 2, 1],
     "ep": [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], "eo": [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]},
]


def solved_state():
    return ([0, 1, 2, 3, 4, 5, 6, 7], [0] * 8,
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0] * 12)


def apply_face(s, face):
    m = BASIC[face]
    cp, co, ep, eo = s
    return ([cp[m["cp"][i]] for i in range(8)],
            [(co[m["cp"][i]] + m["co"][i]) % 3 for i in range(8)],
            [ep[m["ep"][i]] for i in range(12)],
            [(eo[m["ep"][i]] + m["eo"][i]) % 2 for i in range(12)])


def apply_move(s, move):
    face, times = move // 3, move % 3 + 1
    for _ in range(times):
        s = apply_face(s, face)
    return s


def is_solved(s):
    cp, co, ep, eo = s
    return cp == list(range(8)) and not any(co) and ep == list(range(12)) and not any(eo)


def _f(face, n):
    return 9 * FACES.index(face) + n - 1


CORNER_FACELET = [
    [_f("U", 9), _f("R", 1), _f("F", 3)], [_f("U", 7), _f("F", 1), _f("L", 3)],
    [_f("U", 1), _f("L", 1), _f("B", 3)], [_f("U", 3), _f("B", 1), _f("R", 3)],
    [_f("D", 3), _f("F", 9), _f("R", 7)], [_f("D", 1), _f("L", 9), _f("F", 7)],
    [_f("D", 7), _f("B", 9), _f("L", 7)], [_f("D", 9), _f("R", 9), _f("B", 7)],
]
EDGE_FACELET = [
    [_f("U", 6), _f("R", 2)], [_f("U", 8), _f("F", 2)], [_f("U", 4), _f("L", 2)], [_f("U", 2), _f("B", 2)],
    [_f("D", 6), _f("R", 8)], [_f("D", 2), _f("F", 8)], [_f("D", 4), _f("L", 8)], [_f("D", 8), _f("B", 8)],
    [_f("F", 6), _f("R", 4)], [_f("F", 4), _f("L", 6)], [_f("B", 6), _f("L", 4)], [_f("B", 4), _f("R", 6)],
]
CORNER_COLOR = ["URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB"]
EDGE_COLOR = ["UR", "UF", "UL", "UB", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR"]


def from_facelets(s):
    s = s.strip()
    if len(s) != 54 or any(c not in FACES for c in s):
        return None
    for i in range(6):
        if s[9 * i + 4] != FACES[i]:
            return None
    cp, co, ep, eo = solved_state()
    seen_c = set()
    for i in range(8):
        ori = 0
        while ori < 3 and s[CORNER_FACELET[i][ori]] not in "UD":
            ori += 1
        if ori == 3:
            return None
        col1 = s[CORNER_FACELET[i][(ori + 1) % 3]]
        col2 = s[CORNER_FACELET[i][(ori + 2) % 3]]
        try:
            j = CORNER_COLOR.index(s[CORNER_FACELET[i][ori]] + col1 + col2)
        except ValueError:
            return None
        if j in seen_c:
            return None
        seen_c.add(j)
        cp[i], co[i] = j, ori
    seen_e = set()
    for i in range(12):
        a, b = s[EDGE_FACELET[i][0]], s[EDGE_FACELET[i][1]]
        if a + b in EDGE_COLOR:
            j, o = EDGE_COLOR.index(a + b), 0
        elif b + a in EDGE_COLOR:
            j, o = EDGE_COLOR.index(b + a), 1
        else:
            return None
        if j in seen_e:
            return None
        seen_e.add(j)
        ep[i], eo[i] = j, o
    return (cp, co, ep, eo)


# ---------------------------------------------------------------- coordinates
FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320]
C = [[0] * 13 for _ in range(13)]
for n in range(13):
    for k in range(13):
        C[n][k] = 1 if k == 0 or k == n else (0 if k > n else C[n - 1][k - 1] + C[n - 1][k])


def twist_idx(s):
    x = 0
    for i in range(6, -1, -1):
        x = x * 3 + s[1][i]
    return x


def flip_idx(s):
    x = 0
    for i in range(10, -1, -1):
        x = x * 2 + s[3][i]
    return x


def slice_idx(s):
    pos = [i for i in range(12) if s[2][i] >= 8]
    # Reversed so the solved cube is 0 (solved positions 8,9,10,11
    # have raw rank 494).
    return 494 - (C[pos[0]][1] + C[pos[1]][2] + C[pos[2]][3] + C[pos[3]][4])


def perm_idx(arr, n):
    x = 0
    for i in range(n):
        c = sum(1 for j in range(i + 1, n) if arr[j] < arr[i])
        x += c * FACT[n - 1 - i]
    return x


def corner_perm_idx(s):
    return perm_idx(s[0], 8)


def edge_perm_idx(s):
    return perm_idx(s[2][:8], 8)


def middle_perm_idx(s):
    return perm_idx([v - 8 for v in s[2][8:12]], 4)


def twist_decode(idx):
    s = solved_state()
    total = 0
    for i in range(7):
        s[1][i] = idx % 3
        total += s[1][i]
        idx //= 3
    s[1][7] = (3 - total % 3) % 3
    return s


def flip_decode(idx):
    s = solved_state()
    total = 0
    for i in range(11):
        s[3][i] = idx % 2
        total += s[3][i]
        idx //= 2
    s[3][11] = total % 2
    return s


def slice_decode(idx):
    s = solved_state()
    pos = [0, 0, 0, 0]
    r = 494 - idx
    for k in range(3, -1, -1):
        p = k
        while C[p + 1][k + 1] <= r:
            p += 1
        pos[k] = p
        r -= C[p][k + 1]
    rest, mid = [0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11]
    mi = ri = 0
    for i in range(12):
        if i in pos:
            s[2][i] = mid[mi]
            mi += 1
        else:
            s[2][i] = rest[ri]
            ri += 1
    return s


def perm_decode(idx, n, base):
    items = list(range(n))
    perm = []
    for i in range(n):
        f = FACT[n - 1 - i]
        q, idx = divmod(idx, f)
        perm.append(items.pop(q))
    return [v + base for v in perm]


def corner_perm_decode(idx):
    s = solved_state()
    s[0][:] = perm_decode(idx, 8, 0)
    return s


def edge_perm_decode(idx):
    s = solved_state()
    s[2][:] = perm_decode(idx, 8, 0) + [8, 9, 10, 11]
    return s


def middle_perm_decode(idx):
    s = solved_state()
    s[2][:] = [0, 1, 2, 3, 4, 5, 6, 7] + perm_decode(idx, 4, 8)
    return s


# ------------------------------------------------- move tables (run time)
def build_move_table(n, decode, encode, moves):
    table = [0] * (n * len(moves))
    for i in range(n):
        base = decode(i)
        for mi, mv in enumerate(moves):
            table[i * len(moves) + mi] = encode(apply_move(base, mv))
    return table


def build_prune(n, move_table, move_count):
    depth = [-1] * n
    depth[0] = 0
    q = deque([0])
    while q:
        cur = q.popleft()
        d = depth[cur]
        base = cur * move_count
        for m in range(move_count):
            nxt = move_table[base + m]
            if depth[nxt] < 0:
                depth[nxt] = d + 1
                q.append(nxt)
    return depth


def build_prune2(n1, n2, move1, move2, move_count):
    n = n1 * n2
    depth = [-1] * n
    depth[0] = 0
    q = deque([0])
    while q:
        cur = q.popleft()
        d = depth[cur]
        c1, c2 = divmod(cur, n2)
        for m in range(move_count):
            nxt = move1[c1 * move_count + m] * n2 + move2[c2 * move_count + m]
            if depth[nxt] < 0:
                depth[nxt] = d + 1
                q.append(nxt)
    return depth


print("building tables...", file=sys.stderr)
TWIST_MOVE = build_move_table(2187, twist_decode, twist_idx, ALL_MOVES)
FLIP_MOVE = build_move_table(2048, flip_decode, flip_idx, ALL_MOVES)
SLICE_MOVE = build_move_table(495, slice_decode, slice_idx, ALL_MOVES)
CORNER_MOVE = build_move_table(40320, corner_perm_decode, corner_perm_idx, PHASE2_MOVES)
EDGE_MOVE = build_move_table(40320, edge_perm_decode, edge_perm_idx, PHASE2_MOVES)
MIDDLE_MOVE = build_move_table(24, middle_perm_decode, middle_perm_idx, PHASE2_MOVES)
TWIST_SLICE_PRUNE = build_prune2(2187, 495, TWIST_MOVE, SLICE_MOVE, 18)
FLIP_SLICE_PRUNE = build_prune2(2048, 495, FLIP_MOVE, SLICE_MOVE, 18)
CORNER_MIDDLE_PRUNE = build_prune2(40320, 24, CORNER_MOVE, MIDDLE_MOVE, 10)
EDGE_MIDDLE_PRUNE = build_prune2(40320, 24, EDGE_MOVE, MIDDLE_MOVE, 10)
print("tables built.", file=sys.stderr)


def phase1_h(tw, fl, sl):
    a = TWIST_SLICE_PRUNE[tw * 495 + sl]
    b = FLIP_SLICE_PRUNE[fl * 495 + sl]
    return a if a > b else b


def phase2_h(cp, ep, mp):
    a = CORNER_MIDDLE_PRUNE[cp * 24 + mp]
    b = EDGE_MIDDLE_PRUNE[ep * 24 + mp]
    return a if a > b else b


# ------------------------------------------------------------------- search
# Smaller budgets than main.ts: Python is far slower per node.
NODE_BUDGET_PER_CUBE = 4000000
PHASE2_SLICE = 500000
MAX_TOTAL = 22
MAX_PHASE1 = 12
nodes = 0
budget_exceeded = False
attempt_aborted = False
attempt_start_nodes = 0


def allowed_move(face, prev_face):
    if face == prev_face:
        return False
    if prev_face >= 0 and OPP[face] == prev_face and face < prev_face:
        return False
    return True


def is_phase2_move(m):
    face = m // 3
    return face == 0 or face == 3 or m % 3 == 1


def phase2_search(cp, ep, mp, cap, last_face):
    global attempt_aborted, attempt_start_nodes
    h0 = phase2_h(cp, ep, mp)
    if h0 > cap:
        return None
    attempt_start_nodes = nodes
    attempt_aborted = False
    for depth in range(h0, cap + 1):
        found = phase2_dfs(cp, ep, mp, depth, last_face, [])
        if found is not None:
            return found
        if budget_exceeded or attempt_aborted:
            return None
    return None


def phase2_dfs(cp, ep, mp, remaining, prev_face, path):
    global nodes, budget_exceeded, attempt_aborted
    if budget_exceeded or attempt_aborted:
        return None
    nodes += 1
    if nodes > NODE_BUDGET_PER_CUBE:
        budget_exceeded = True
        return None
    if nodes - attempt_start_nodes > PHASE2_SLICE:
        attempt_aborted = True
        return None
    if remaining == 0:
        return list(path) if (cp == 0 and ep == 0 and mp == 0) else None
    if phase2_h(cp, ep, mp) > remaining:
        return None
    for mi, move in enumerate(PHASE2_MOVES):
        face = move // 3
        if not allowed_move(face, prev_face):
            continue
        path.append(move)
        r = phase2_dfs(CORNER_MOVE[cp * 10 + mi], EDGE_MOVE[ep * 10 + mi],
                       MIDDLE_MOVE[mp * 10 + mi], remaining - 1, face, path)
        path.pop()
        if r is not None:
            return r
        if budget_exceeded or attempt_aborted:
            return None
    return None


def phase1_at_depth(tw, fl, sl, depth, move_order, on_found):
    if phase1_h(tw, fl, sl) > depth:
        return False
    return phase1_dfs(tw, fl, sl, depth, -1, [], move_order, on_found)


def phase1_dfs(tw, fl, sl, remaining, prev_face, path, move_order, on_found):
    global nodes, budget_exceeded
    if budget_exceeded:
        return False
    nodes += 1
    if nodes > NODE_BUDGET_PER_CUBE:
        budget_exceeded = True
        return False
    if remaining == 0:
        if tw == 0 and fl == 0 and sl == 0:
            if path and is_phase2_move(path[-1]):
                return False  # duplicate of a shorter phase-1 solution
            return on_found(list(path))
        return False
    if phase1_h(tw, fl, sl) > remaining:
        return False
    for move in move_order:
        face = move // 3
        if not allowed_move(face, prev_face):
            continue
        path.append(move)
        stop = phase1_dfs(TWIST_MOVE[tw * 18 + move], FLIP_MOVE[fl * 18 + move],
                          SLICE_MOVE[sl * 18 + move], remaining - 1, face,
                          path, move_order, on_found)
        path.pop()
        if stop:
            return True
        if budget_exceeded:
            return False
    return False


def solve_one(start):
    global nodes, budget_exceeded
    if is_solved(start):
        return []
    tw0, fl0, sl0 = twist_idx(start), flip_idx(start), slice_idx(start)
    move_orders = [
        ALL_MOVES,
        list(reversed(ALL_MOVES)),
        [6, 7, 8, 15, 16, 17, 0, 1, 2, 9, 10, 11, 3, 4, 5, 12, 13, 14],
    ]
    best = None
    best_len = MAX_TOTAL + 1
    nodes = 0
    budget_exceeded = False

    def try_candidate(p1):
        nonlocal best, best_len
        after = start
        for mv in p1:
            after = apply_move(after, mv)
        cap = min(MAX_TOTAL, best_len - 1) - len(p1)
        if cap < 0:
            return False
        last_face = (p1[-1] // 3) if p1 else -1
        p2 = phase2_search(corner_perm_idx(after), edge_perm_idx(after),
                           middle_perm_idx(after), cap, last_face)
        if p2 is not None:
            total = p1 + p2
            if len(total) < best_len:
                best, best_len = total, len(total)
            return True
        return False

    # Pass 1 — guarantee a solution of at most 22 moves.
    depth = phase1_h(tw0, fl0, sl0)
    while depth <= MAX_PHASE1 and best is None and not budget_exceeded:
        phase1_at_depth(tw0, fl0, sl0, depth, move_orders[0],
                        lambda p1: try_candidate(p1))
        depth += 1

    # Pass 2 — improve, deeper phase-1 depths first, then other orders.
    if best is not None and best_len > 19 and not budget_exceeded:
        depths = list(range(MAX_PHASE1, -1, -1)) + [MAX_PHASE1 + 1]
        for attempt in range(len(move_orders)):
            if best_len <= 19 or budget_exceeded:
                break
            for d in depths:
                if best_len <= 19 or budget_exceeded:
                    break
                tried = [0]

                def on_found(p1, tried=tried):
                    tried[0] += 1
                    try_candidate(p1)
                    return tried[0] >= 25

                phase1_at_depth(tw0, fl0, sl0, d, move_orders[attempt], on_found)
    return best


def main():
    input_dir = os.environ.get("MAKEFUN_INPUT_DIR", "/input")
    output_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    try:
        ids = sorted(d for d in os.listdir(input_dir)
                     if all(c.isalnum() or c in "_-" for c in d))
    except OSError:
        ids = []
    for cube_id in ids:
        cube = None
        try:
            with open(os.path.join(input_dir, cube_id, "cube.txt"), encoding="utf-8") as f:
                cube = from_facelets(f.read())
        except OSError:
            cube = None
        moves = []
        if cube is not None:
            try:
                moves = solve_one(cube) or []
            except Exception:
                moves = []
        out_dir = os.path.join(output_dir, cube_id)
        os.makedirs(out_dir, exist_ok=True)
        with open(os.path.join(out_dir, "solution.txt"), "w", encoding="utf-8") as f:
            f.write(" ".join(move_name(m) for m in moves) + ("\n" if moves else ""))


if __name__ == "__main__":
    main()
