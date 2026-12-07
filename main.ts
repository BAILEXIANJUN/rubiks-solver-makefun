// Rubik's Cube solver entry for make.fun (program/v1, Node 22).
// Original implementation of Kociemba's two-phase algorithm:
//   phase 1 brings orientations to zero and the four slice edges into the
//   middle layer (subgroup H = <U, D, R2, F2, L2, B2>);
//   phase 2 solves the remaining permutations with H moves only.
// All lookup tables are built at startup (the repository ships no tables).
// The search is budgeted by node counts, never by the clock, so two runs
// on the same input write byte-identical output. After a first solution
// is secured, the search keeps improving it (more phase-1 completions,
// growing phase-1 depth, and the inverse cube) inside a fixed node
// budget, and the shortest solution found wins.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cubie cube ----------
// corners: 0 URF 1 UFL 2 ULB 3 UBR 4 DFR 5 DLF 6 DBL 7 DRB
// edges:   0 UR 1 UF 2 UL 3 UB 4 DR 5 DF 6 DL 7 DB 8 FR 9 FL 10 BL 11 BR
const CMOVE = [
  [[3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0]], // U
  [[4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2]], // R
  [[1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0]], // F
  [[0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0]], // D
  [[0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0]], // L
  [[0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1]], // B
];
const EMOVE = [
  [[3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], // U
  [[8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], // R
  [[0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]], // F
  [[0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], // D
  [[0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], // L
  [[0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]], // B
];
// facelet index of each corner/edge cubie's stickers, primary first
const CFACE = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EFACE = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const FACE_CH = 'URFDLB';

function newCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
const MOVE_CUBES = [];
for (let f = 0; f < 6; f++) {
  const c = newCube();
  c.cp = CMOVE[f][0].slice(); c.co = CMOVE[f][1].slice();
  c.ep = EMOVE[f][0].slice(); c.eo = EMOVE[f][1].slice();
  MOVE_CUBES.push(c);
}
function multiply(a, b) { // a*b (apply a, then b)
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = a.cp[b.cp[i]]; co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = a.ep[b.ep[i]]; eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
function applyMoves(cube, moves) {
  let c = cube;
  for (const [f, p] of moves) for (let k = 0; k < p; k++) c = multiply(c, MOVE_CUBES[f]);
  return c;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function fromFacelets(s) {
  if (s.length !== 54) return null;
  const cube = newCube();
  const home = (table, cubie) => table[cubie].map(ix => FACE_CH[(ix / 9) | 0]);
  for (let i = 0; i < 8; i++) {
    const colors = CFACE[i].map(ix => s[ix]);
    let found = -1;
    for (let cubie = 0; cubie < 8; cubie++) {
      const h = home(CFACE, cubie);
      if ([...colors].sort().join() === [...h].sort().join()) { found = cubie; cube.co[i] = colors.indexOf(h[0]); break; }
    }
    if (found < 0) return null;
    cube.cp[i] = found;
  }
  for (let i = 0; i < 12; i++) {
    const colors = EFACE[i].map(ix => s[ix]);
    let found = -1;
    for (let cubie = 0; cubie < 12; cubie++) {
      const h = home(EFACE, cubie);
      if ([...colors].sort().join() === [...h].sort().join()) { found = cubie; cube.eo[i] = colors[0] === h[0] ? 0 : 1; break; }
    }
    if (found < 0) return null;
    cube.ep[i] = found;
  }
  return cube;
}
function inverseCube(c) {
  const inv = newCube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}

// ---------- coordinates ----------
function twistCoord(c) { let v = 0; for (let i = 0; i < 7; i++) v = v * 3 + c.co[i]; return v; }
function setTwist(c, v) { let p = 0; for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; p += c.co[i]; v = (v / 3) | 0; } c.co[7] = (3 - p % 3) % 3; }
function flipCoord(c) { let v = 0; for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i]; return v; }
function setFlip(c, v) { let p = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; p += c.eo[i]; v = (v / 2) | 0; } c.eo[11] = p % 2; }
const SLICE_COMBOS = [];
for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let d = b + 1; d < 12; d++) for (let e = d + 1; e < 12; e++) SLICE_COMBOS.push([a, b, d, e]);
const SLICE_INDEX = new Map(SLICE_COMBOS.map((c, i) => [c.join(','), i]));
function sliceCoord(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return SLICE_INDEX.get(pos.join(','));
}
function setSlice(c, v) {
  const pos = SLICE_COMBOS[v], ep = new Array(12).fill(-1);
  pos.forEach((p, j) => ep[p] = 8 + j);
  let nxt = 0;
  for (let i = 0; i < 12; i++) if (ep[i] < 0) ep[i] = nxt++;
  c.ep = ep;
}
function permCoord(perm) {
  let v = 0;
  for (let i = 0; i < perm.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < perm.length; j++) if (perm[j] < perm[i]) smaller++;
    v = v * (perm.length - i) + smaller;
  }
  return v;
}
function setPerm(n, v) {
  const digits = [];
  for (let k = 1; k <= n; k++) { digits.push(v % k); v = (v / k) | 0; }
  digits.reverse();
  const avail = Array.from({ length: n }, (_, i) => i), perm = [];
  for (const d of digits) perm.push(avail.splice(d, 1)[0]);
  return perm;
}
const cpermCoord = c => permCoord(c.cp);
const setCperm = (c, v) => { c.cp = setPerm(8, v); };
const udepermCoord = c => permCoord(c.ep.slice(0, 8));
const setUdeperm = (c, v) => { c.ep = setPerm(8, v).concat([8, 9, 10, 11]); };
const slicepermCoord = c => permCoord(c.ep.slice(8, 12).map(x => x - 8));
const setSliceperm = (c, v) => { c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(setPerm(4, v).map(x => x + 8)); };

// ---------- move + pruning tables (built once at startup) ----------
const ALL_MOVES = [];
for (let f = 0; f < 6; f++) for (const p of [1, 2, 3]) ALL_MOVES.push([f, p]);
const P2_MOVES = [[0, 1], [0, 2], [0, 3], [3, 1], [3, 2], [3, 3], [1, 2], [2, 2], [4, 2], [5, 2]];
const P2_IDX = P2_MOVES.map(m => ALL_MOVES.findIndex(a => a[0] === m[0] && a[1] === m[1]));

const _tcp = new Array(8), _tco = new Array(8), _tep = new Array(12), _teo = new Array(12);
function applyQuarterInPlace(c, f) {
  const b = MOVE_CUBES[f];
  for (let i = 0; i < 8; i++) { _tcp[i] = c.cp[b.cp[i]]; _tco[i] = (c.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { _tep[i] = c.ep[b.ep[i]]; _teo[i] = (c.eo[b.ep[i]] + b.eo[i]) % 2; }
  for (let i = 0; i < 8; i++) { c.cp[i] = _tcp[i]; c.co[i] = _tco[i]; }
  for (let i = 0; i < 12; i++) { c.ep[i] = _tep[i]; c.eo[i] = _teo[i]; }
}
function buildMoveTable(size, get, set) {
  const table = new Array(size);
  for (let v = 0; v < size; v++) {
    const row = new Uint16Array(18);
    for (let f = 0; f < 6; f++) {
      const c = newCube();
      set(c, v);
      applyQuarterInPlace(c, f);
      row[f * 3] = get(c);
      applyQuarterInPlace(c, f);
      row[f * 3 + 1] = get(c);
      applyQuarterInPlace(c, f);
      row[f * 3 + 2] = get(c);
    }
    table[v] = row;
  }
  return table;
}
function bfs2(n1, n2, move1, move2, moveIdx, startB) {
  const dist = new Uint8Array(n1 * n2).fill(255);
  dist[startB] = 0;
  const queue = [startB];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const a = (cur / n2) | 0, b = cur % n2, d = dist[cur] + 1;
    for (const mi of moveIdx) {
      const nxt = move1[a][mi] * n2 + move2[b][mi];
      if (dist[nxt] === 255) { dist[nxt] = d; queue.push(nxt); }
    }
  }
  return dist;
}
let T = null;
function initTables() {
  const twistMove = buildMoveTable(2187, twistCoord, setTwist);
  const flipMove = buildMoveTable(2048, flipCoord, setFlip);
  const sliceMove = buildMoveTable(495, sliceCoord, setSlice);
  const cpermMove = buildMoveTable(40320, cpermCoord, setCperm);
  const udepermMove = buildMoveTable(40320, udepermCoord, setUdeperm);
  const slicepermMove = buildMoveTable(24, slicepermCoord, setSliceperm);
  const allIdx = ALL_MOVES.map((_, i) => i);
  const solvedSlice = SLICE_INDEX.get('8,9,10,11');
  T = {
    twistMove, flipMove, sliceMove, cpermMove, udepermMove, slicepermMove,
    pruneTS: bfs2(2187, 495, twistMove, sliceMove, allIdx, solvedSlice),
    pruneFS: bfs2(2048, 495, flipMove, sliceMove, allIdx, solvedSlice),
    pruneCS: bfs2(40320, 24, cpermMove, slicepermMove, P2_IDX, 0),
    pruneUS: bfs2(40320, 24, udepermMove, slicepermMove, P2_IDX, 0),
  };
}

// ---------- search ----------
function simplify(moves) {
  const out = [];
  for (const [f, p] of moves) {
    if (out.length && out[out.length - 1][0] === f) {
      const sum = (out[out.length - 1][1] + p) % 4;
      out.pop();
      if (sum) out.push([f, sum]);
    } else out.push([f, p]);
  }
  return out;
}
function invertMoves(moves) {
  return moves.slice().reverse().map(([f, p]) => [f, (4 - p) % 4]);
}

// ---------- experiment config (env-overridable; defaults = baseline) ----------
const CFG = {
  budget: Number(process.env.CFG_BUDGET ?? 20000000),
  p2Secure: Number(process.env.CFG_P2SECURE ?? 600000),
  p2Improve: Number(process.env.CFG_P2IMPROVE ?? 450000),
  exitLen: Number(process.env.CFG_EXITLEN ?? 14),
  passCap: Number(process.env.CFG_PASSCAP ?? Number.MAX_SAFE_INTEGER),
  passCapId: Number(process.env.CFG_PASSCAPID ?? 8000000),
  passCapRot: Number(process.env.CFG_PASSCAPROT ?? 4000000),
  rotations: process.env.CFG_ROT !== '0',
  completionsCap: Number(process.env.CFG_COMPCAP ?? 600),
  maxDepth1: Number(process.env.CFG_DEPTH1 ?? 13),
};

// ---------- whole-cube rotations (multi-axis views) ----------
// Facelet geometry in the kit's numbering (verified against CFACE for all 24
// corner stickers). A rotation conjugates the cube: solve the rotated cube,
// map the solution's faces back through the inverse rotation.
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function faceletGeom() {
  const g = [];
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    let p;
    if (f === 0) p = [c - 1, 1, r - 1];
    else if (f === 1) p = [1, 1 - r, 1 - c];
    else if (f === 2) p = [c - 1, 1 - r, 1];
    else if (f === 3) p = [c - 1, -1, 1 - r];
    else if (f === 4) p = [-1, 1 - r, c - 1];
    else p = [1 - c, 1 - r, -1];
    g.push({ p, n: FACE_NORMALS[f] });
  }
  return g;
}
const GEOM = faceletGeom();
const GEOM_KEY = new Map(GEOM.map((g, i) => [g.p.join(',') + '|' + g.n.join(','), i]));
function rotationPerm(fn) {
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const j = GEOM_KEY.get(fn(GEOM[i].p).join(',') + '|' + fn(GEOM[i].n).join(','));
    if (j === undefined) throw new Error('rotation is not a facelet permutation');
    perm[i] = j;
  }
  return perm;
}
function rotationFaceMap(fn) { // rotated-frame face g -> original face o
  const map = new Array(6);
  for (let o = 0; o < 6; o++) {
    const n = fn(FACE_NORMALS[o]);
    map[FACE_NORMALS.findIndex(m => m[0] === n[0] && m[1] === n[1] && m[2] === n[2])] = o;
  }
  return map;
}
const ROTATIONS = [
  ([x, y, z]) => [x, y, z],        // phase axis = UD
  ([x, y, z]) => [y, -x, z],       // phase axis = RL
  ([x, y, z]) => [x, -z, y],       // phase axis = FB
];
function buildVariants(s) {
  const out = [];
  const rots = CFG.rotations ? ROTATIONS : [ROTATIONS[0]];
  for (const fn of rots) {
    const perm = rotationPerm(fn);
    const rs = new Array(54);
    for (let i = 0; i < 54; i++) rs[perm[i]] = s[i];
    // Conjugation, not physical rotation: the protocol fixes the centers, so
    // after permuting the stickers, relabel the colors by the same rotation
    // (color of face o becomes the color of face R(o)); centers land home.
    const fwd = new Array(6);
    for (let o = 0; o < 6; o++) {
      const n = fn(FACE_NORMALS[o]);
      fwd[o] = FACE_NORMALS.findIndex(m => m[0] === n[0] && m[1] === n[1] && m[2] === n[2]);
    }
    const str = rs.map(ch => FACE_CH[fwd[FACE_CH.indexOf(ch)]]).join('');
    for (let f = 0; f < 6; f++) if (str[9 * f + 4] !== FACE_CH[f]) throw new Error('conjugation moved a center');
    const cube = fromFacelets(str);
    if (!cube) throw new Error('rotation produced an invalid cube');
    const fm = rotationFaceMap(fn);
    out.push({ cube, map: moves => moves.map(([f, p]) => [fm[f], p]) });
  }
  return out;
}

function solve(variants, nodeBudget) {
  const cube = variants[0].cube;
  if (isSolved(cube)) return [];
  let best = null, nodes = 0;
  let passLimit = nodeBudget;
  const outOfBudget = () => nodes > Math.min(nodeBudget, passLimit);

  function phase2(cp, ude, sp, maxDepth, lastFace, attemptCap) {
    const startNodes = nodes;
    const outOfAttempt = () => outOfBudget() || nodes - startNodes > attemptCap;
    const path = [];
    function dfs(cp2, ude2, sp2, bound, lastFace2) {
      if (outOfAttempt()) return null;
      nodes++;
      const h = Math.max(T.pruneCS[cp2 * 24 + sp2], T.pruneUS[ude2 * 24 + sp2]);
      if (h === 0) return path.slice();
      if (path.length + h > bound) return null;
      for (let k = 0; k < P2_MOVES.length; k++) {
        const [f, p] = P2_MOVES[k];
        if (f === lastFace2) continue;
        if (lastFace2 >= 0 && f === (lastFace2 + 3) % 6 && f < lastFace2) continue;
        const mi = P2_IDX[k];
        path.push(P2_MOVES[k]);
        const r = dfs(T.cpermMove[cp2][mi], T.udepermMove[ude2][mi], T.slicepermMove[sp2][mi], bound, f);
        if (r) return r;
        path.pop();
        if (outOfAttempt()) return null;
      }
      return null;
    }
    const lb = Math.max(T.pruneCS[cp * 24 + sp], T.pruneUS[ude * 24 + sp]);
    for (let bound = lb; bound <= maxDepth; bound++) {
      const r = dfs(cp, ude, sp, bound, lastFace);
      if (r) return r;
      if (outOfAttempt()) return null;
    }
    return null;
  }

  // One pass over a cube variant. improveOnly=false secures a first solution
  // (generous phase-2 depth); improveOnly=true only accepts totals shorter
  // than the incumbent best. Phase-1 completions of each depth are collected
  // and tried in order of their phase-2 lower bound, each with its own node
  // sub-budget, so one hard completion cannot starve the rest.
  function searchVariant(variant, toOriginal, improveOnly) {
    const twist = twistCoord(variant), flip = flipCoord(variant), sl = sliceCoord(variant);
    const lb1 = Math.max(T.pruneTS[twist * 495 + sl], T.pruneFS[flip * 495 + sl]);
    const path = [];
    let completions = [];
    function dfs1(tw, fl, sl2, bound, lastFace) {
      if (outOfBudget() || completions.length >= CFG.completionsCap) return;
      nodes++;
      const h = Math.max(T.pruneTS[tw * 495 + sl2], T.pruneFS[fl * 495 + sl2]);
      if (h === 0) {
        const c2 = applyMoves(variant, path);
        const cp = cpermCoord(c2), ude = udepermCoord(c2), sp = slicepermCoord(c2);
        const lb2 = Math.max(T.pruneCS[cp * 24 + sp], T.pruneUS[ude * 24 + sp]);
        completions.push({ moves: path.slice(), cp, ude, sp, lb2 });
        return;
      }
      if (path.length + h > bound) return;
      for (let mi = 0; mi < 18; mi++) {
        const [f, p] = ALL_MOVES[mi];
        if (f === lastFace) continue;
        if (lastFace >= 0 && f === (lastFace + 3) % 6 && f < lastFace) continue;
        path.push(ALL_MOVES[mi]);
        dfs1(T.twistMove[tw][mi], T.flipMove[fl][mi], T.sliceMove[sl2][mi], bound, f);
        path.pop();
        if (outOfBudget() || completions.length >= CFG.completionsCap) return;
      }
    }
    const maxDepth1 = CFG.maxDepth1;
    for (let depth1 = lb1; depth1 <= maxDepth1 && !outOfBudget(); depth1++) {
      completions = [];
      dfs1(twist, flip, sl, depth1, -1);
      completions.sort((a, b) => (a.lb2 + a.moves.length) - (b.lb2 + b.moves.length) || a.lb2 - b.lb2);
      for (const comp of completions) {
        if (outOfBudget()) break;
        const cap = improveOnly ? (best.length - comp.moves.length - 1) : (24 - comp.moves.length);
        if (comp.lb2 > cap) continue;
        const r = phase2(comp.cp, comp.ude, comp.sp, cap,
          comp.moves.length ? comp.moves[comp.moves.length - 1][0] : -1,
          improveOnly ? CFG.p2Improve : CFG.p2Secure);
        if (r) {
          const total = simplify(toOriginal(comp.moves.concat(r)));
          if (!best || total.length < best.length) best = total;
          if (!improveOnly) return; // first solution secured
          if (best.length <= CFG.exitLen) return;
        }
      }
    }
  }

  // Pass 0 secures a solution on the identity view; improvement passes then
  // walk every view (forward and inverse, fixed order), each with its own
  // node cap. All budgets count nodes, never the clock: deterministic.
  passLimit = nodeBudget;
  searchVariant(variants[0].cube, variants[0].map, false);
  if (!best) return null;
  for (let vi = 0; vi < variants.length; vi++) {
    const v = variants[vi];
    const cap = Math.min(CFG.passCap, vi === 0 ? CFG.passCapId : CFG.passCapRot);
    if (outOfBudget() || best.length <= CFG.exitLen) break;
    passLimit = Math.min(nodeBudget, nodes + cap);
    searchVariant(v.cube, v.map, true);
    if (outOfBudget() || best.length <= CFG.exitLen) break;
    passLimit = Math.min(nodeBudget, nodes + cap);
    searchVariant(inverseCube(v.cube), m => v.map(invertMoves(m)), true);
  }
  if (process.env.CFG_DEBUG) console.error('nodes=' + nodes + ' best=' + (best && best.length));
  return best;
}

// ---------- harness ----------
const MOVE_NAME = m => FACE_CH[m[0]] + (m[1] === 1 ? '' : m[1] === 2 ? '2' : "'");
function main() {
  initTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    if (fromFacelets(facelets) === null) throw new Error(id + '/cube.txt names no cube');
    const sol = solve(buildVariants(facelets), CFG.budget);
    if (sol === null) throw new Error(id + ': no solution within budget');
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), sol.map(MOVE_NAME).join(' ') + '\n');
  }
}
main();
