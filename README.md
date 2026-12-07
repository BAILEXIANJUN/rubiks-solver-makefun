# Rubik's Cube Solver — make.fun entry

Entry for the make.fun bounty **rubiks-cube-solver-01-run-20261206**.

## Method

An original implementation of Kociemba's two-phase algorithm, extended with
three-axis conjugation views (UD / RL / FB, each searched forward and on the
inverse cube): every view runs improvement passes against one shared
incumbent and the shortest valid solution wins. All lookup tables are built
at startup; the repository ships no precomputed tables. Search budgets are
counted in nodes, never by the clock, so two runs on the same input write
byte-identical output.

Measured with the official competition kit (local Node, single core):
practice set 683,493; self-drawn 100-cube independent set 705,745
(mean solution length 19.11 HTM, 100% solved, worst batch ≈19 s of the
60 s budget) — about 19.9% above the kit's house two-phase baseline on the
independent set.

## Run

The grader runs the entry as `node /bot/main.ts` (Node 22). Locally:

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<dir with i001…i010/cube.txt> MAKEFUN_OUTPUT_DIR=out node main.ts
```

For each instance directory in `MAKEFUN_INPUT_DIR` the solver writes
`<MAKEFUN_OUTPUT_DIR>/<id>/solution.txt` containing the solution as a
space-separated HTM move sequence.

## License

MIT — see `LICENSE`.
