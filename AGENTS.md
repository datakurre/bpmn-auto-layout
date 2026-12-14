# Agent Guide: bpmn-auto-layout Architecture & Development Standards

This repository provides a deterministic BPMN 2.0 auto-layout engine (`bpmn-auto-layout`) and a Nix development shell containing Node.js, npm, and [`bpmn-to-image`](https://github.com/datakurre/bpmn-to-image) on `PATH`.

---

## Project Overview & Public API

`bpmn-auto-layout` deterministically generates BPMN 2.0 Diagram Interchange (`bpmndi:*`) for BPMN XML using a layered orthogonal Sugiyama-inspired layout engine built on `bpmn-moddle`.

### Public Exports (`src/index.ts`)

- `layoutProcess(xml, options?)`: Async entry point returning layouted BPMN 2.0 XML.
- `layoutProcessWithDiagnostics(xml, options?)`: Same as `layoutProcess`, returning `{ xml, warnings }`.
- `LayoutEngine`: Class orchestrating parsing, validation, layout, routing, label placement, DI emission, and diagnostics.
- `BpmnBuilder`: Fluent API for constructing DI-free BPMN 2.0 XML programmatically.
- `scoreDiagram(xml)`, `segmentCrossesBox(p1, p2, box)`, `boxesOverlap(a, b)`: Layout quality scoring and geometry helpers.
- `BpmnModdle`, `BpmnViewer`: Re-exported from `bpmn-moddle` and `bpmn-js`.
- Types (`src/types.ts`): `AutoLayoutOptions`, `Bounds`, `Point`, `DiagramQualityScore`, `HardViolations`, `QualityMetrics`, `CompactnessMetrics`, `ContainerCompactness`, `LayoutWarning`, `LayoutWarningCode`.

### Key `AutoLayoutOptions` (`src/types.ts`)

- `gridSpacing` (default `60`): Horizontal channel spacing between rank columns.
- `lenientFlowValidation` (default `false`): When `false`, throws on unresolved or cross-container sequence flows; when `true`, records `LayoutWarning` entries instead.
- `widthBudget`: Optional maximum row width before wrapping flow nodes onto additional rows (ignored when lanes are present; auto-computed for high-aspect-ratio subprocesses).
- `alignEndEvents` (default `false`): Aligns all terminal end events in a scope to the scope's maximum rank.
- `fitActivityLabels` (default `false`): When `false`, activities stay at the bpmn-js default size (`100x80`) and are never stretched. When `true`, activities may grow to fit long labels.
- `normalizeActivitySizes` (default `true`): When `fitActivityLabels` is `true`, sizes every task/call activity uniformly to the smallest box fitting the longest activity label across all processes (or each activity to its own label when `false`). Has no effect when `fitActivityLabels` is `false`. (Internally resolved by `LayoutEngine` into `activityDimensions`.)
- `moddleExtensions`: Additional `bpmn-moddle` extensions to register.

### CLI (`src/cli.ts` -> `dist/cli.js`)

```bash
bpmn-auto-layout [options] [input] [output]
```

- `-i, --in-place`: Overwrite the input file in place.
- `-s, --spacing <number>`: Set `gridSpacing` (default `60`).
- `--fit-activity-labels`: Allow stretching activities beyond `100x80` to fit long labels.
- `--no-normalize-sizes`: With `--fit-activity-labels`, set `normalizeActivitySizes: false` (size each activity to its own label).
- `-v, --version`: Print version (`0.1.0`).
- `-h, --help`: Show usage text.

---

## Architecture & End-to-End Pipeline

`LayoutEngine.layoutWithDiagnostics(xml)` executes the following deterministic pipeline:

```text
BPMN 2.0 XML
  └─► 1. Parse via bpmn-moddle & validateFlowContainers (strict or lenient)
  └─► 2. resolveOptions: computeUniformActivityDimensions (when fitActivityLabels is true and normalizeActivitySizes !== false)
  └─► 3. DiGenerator.ensureDiagram (capture existing participant Y order, then clear planeElement)
  └─► 4. Branch on Collaboration vs. Standalone Processes:
        │
        ├─► [Standalone: layoutSingleProcesses]
        │     For each bpmn:Process:
        │       ├─► layoutScope() ──► alignIntraProcessBranches() ──► ensureBoundariesAttached()
        │       ├─► routeScope() once over final relative coordinates
        │       ├─► Translate subsequent processes downward (INTER_ELEMENT_GAP_Y = 60)
        │       ├─► layoutProcessLanes() (if laneSets exist)
        │       └─► layoutAllLabels()
        │
        └─► [Collaboration: layoutCollaboration]
              ├─► orderCollaborationParticipants() (preserve existing Y if present)
              ├─► For each participant: layoutParticipant()
              │     ├─► Black-box pool (no processRef): layoutBlackBoxPool()
              │     └─► White-box pool: layoutScope() ─► provisional routeScope() for Y extents
              │           ─► translate to currentY ─► createPoolAndLanes() (discard provisional edges)
              ├─► alignVerticallyStackedPaths()
              │     (alignIntraProcessBranches per process ─► alignCollaborationPaths ─► unifyCollaborationPoolWidths)
              ├─► ensureBoundariesAttached()
              ├─► routeScope() once per process over final post-alignment absolute bounds
              ├─► routeAllMessageFlows() (with pool/target port spreading)
              └─► layoutAllLabels() (with message-flow gap snapping)
  └─► 5. DiGenerator.addShape / addEdge ──► normalizePlaneOrigin (margin = 20)
  └─► 6. collectPlaneDiagnostics ──► moddle.toXML({ format: true })
```

### Per-Scope Placement (`layoutScope` in `src/hierarchy/subprocess-layout.ts`)

1. **Bottom-up child subprocesses (`layoutChildSubProcesses`)**: Recursively calls `layoutScope` (memoized via `scopeCache`) for each `bpmn:SubProcess` / `bpmn:AdHocSubProcess`. If a child's `width / height > 6`, re-runs it with a calculated `widthBudget` targeting aspect ratio `2`.
2. **Element partitioning (`partitionScopeElements`)**: Splits `flowElements` and `artifacts` into `regularNodes`, `boundaryEvents`, `sequenceFlows`, `eventSubProcesses`, `compensationHandlers` (`isForCompensation === true`), `allArtifacts`, and `allAssociations` (including task `dataInputAssociations`/`dataOutputAssociations`), while filtering non-visual `bpmn:DataObject`.
3. **Graph construction (`buildScopeGraph`)**: Builds a deterministic `DirectedGraph` (`src/graph/graph.ts`) with regular nodes, boundary events, `sequence` edges, and synthetic `#attach:` edges from host to boundary event.
4. **Layered Sugiyama pipeline (`layoutRegularFlowNodes`)**:
   - `findFeedbackEdges`: Deterministic DFS back-edge detection.
   - `assignLayers`: Kahn longest-path topological ranking ignoring feedback edges.
   - `alignReturnPathLayers`: Pulls return-only gateways and return-only upstream chains onto reversed right-to-left ranks between loop source and target, updating `feedbackEdges`.
   - `alignTerminalBoundaryRanks` & `clearMergeCorridorObstacles` & optional `alignScopeEndEvents`.
   - `insertDummyNodes`: Splits forward edges spanning `> 1` rank into virtual `__dummy__` nodes.
   - `assignCoordinates`: Computes column widths/X (with optional lane-free `widthBudget` row wrapping), assigns flat tracks (with 2-pass dummy barycenter sweeps) or lane-aware stacked tracks, and converts abstract tracks into pixel Y via dynamic half-height extents (`computeTrackYPositions`).
   - `placeBoundaries`: Docks boundary events along host bottom perimeters, sorted by target Y descending to reduce crossings.
   - `offsetAndCollectChildren`: Translates nested subprocess child shapes into parent coordinates.
5. **Artifacts & disconnected elements (`layoutRemainingArtifacts`)**: Places connected artifacts around their host (`layoutConnectedArtifacts`). If event subprocesses, compensation handlers, or unconnected artifacts remain, runs a throwaway provisional `routeScopeEdges` pass solely to measure channel extents (`computeCurrentDiagramBounds`), then row-packs them below the diagram (`layoutDisconnectedElements`).

### Single Final Routing Pass (`routeScope` in `src/hierarchy/subprocess-layout.ts`)

`routeScope` walks each process and every nested subprocess top-down after all placement, translation, and alignment passes have finished moving nodes:

- Narrows `boundsMap` to the current scope's own `regularNodes` and `boundaryEvents` (so sibling scopes, artifacts, event subprocesses, and compensation handlers never act as sequence-flow obstacles).
- Routes sequence flows in order via `routeScopeEdges`: gateway outgoing (`routeGatewayOutgoingEdges`), gateway incoming (`routeGatewayIncomingEdges`), boundary exits (`routeBoundaryExit`), return-path intermediate flows, and general orthogonal edges (`routeOrthogonalEdge`).
- Expands the local bounds map to include artifacts, event subprocesses, and compensation handlers, then routes associations (`routeAssociations`).

---

## Directory & Module Map

### Top-Level `src/` & `src/validation/`

| File                                | Responsibility                                                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                      | Public library exports (`layoutProcess`, `layoutProcessWithDiagnostics`, `LayoutEngine`, `BpmnBuilder`, `scoreDiagram`, types).                                      |
| `src/layout-engine.ts`              | Top-level orchestration (`LayoutEngine`), single-process stacking, collaboration layout, pool port spreading, and participant ordering.                              |
| `src/di-constants.ts`               | Centralized default dimensions, margins, pool/lane/grid constants, subprocess paddings, and `isSubProcessType` / `getElementDimensions`.                             |
| `src/di-generator.ts`               | Moddle wrapper creating `bpmndi:BPMNDiagram`, `BPMNPlane`, `BPMNShape`, `BPMNEdge`, and `BPMNLabel`.                                                                 |
| `src/plane-normalization.ts`        | Shifts all shapes, labels, and waypoints by the minimum positive delta needed so `minX >= 20` and `minY >= 20`.                                                      |
| `src/validation/bpmn-validation.ts` | Validates sequence flow endpoint resolution and container boundaries (`validateFlowContainers`).                                                                     |
| `src/layout-warnings.ts`            | Post-layout plane diagnostics (`collectPlaneDiagnostics`): shape overlaps, container overflow, non-orthogonal edges, edge-shape crossings, detached boundary events. |
| `src/layout-metrics.ts`             | Quality scorer (`scoreDiagram`) computing hard violations, bends/length/crossings, and compactness/density ratios.                                                   |
| `src/bpmn-builder.ts`               | Fluent BPMN 2.0 XML builder (`BpmnBuilder`) for tests and programmatic model construction.                                                                           |
| `src/cli.ts`                        | CLI argument parsing and execution (`runCli`, `CliIo`).                                                                                                              |
| `src/types.ts`                      | Shared TypeScript interfaces (`AutoLayoutOptions`, `Bounds`, `Point`, `DiagramQualityScore`, etc.).                                                                  |

### `src/hierarchy/`

| File                                   | Responsibility                                                                                                                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/hierarchy/subprocess-layout.ts`   | Recursive scope placement (`layoutScope`), aspect-ratio `widthBudget` re-layout with `scopeCache`, merge port selection (`assignMergeIncomingPorts`), and final per-scope routing (`routeScope`, `routeScopeEdges`). |
| `src/hierarchy/path-alignment.ts`      | Post-placement, pre-routing horizontal alignment: `alignIntraProcessBranches`, `alignCollaborationPaths` (up to 10 passes), `unifyCollaborationPoolWidths`, `alignVerticallyStackedPaths`.                           |
| `src/hierarchy/swimlane-layout.ts`     | Lane divider sizing (`layoutProcessLanes`) and orthogonal inter-pool `routeMessageFlow` with corridor obstacle checks.                                                                                               |
| `src/hierarchy/boundary-events.ts`     | Boundary `#attach:` graph edges, host bottom-perimeter docking (`placeBoundaries`), post-alignment re-snapping (`ensureBoundariesAttached`), and `routeBoundaryExit`.                                                |
| `src/hierarchy/artifact-layout.ts`     | Artifact classification, task data-association extraction, host-relative placement (`layoutConnectedArtifacts`), and orthogonal `routeAssociationEdge`.                                                              |
| `src/hierarchy/disconnected-layout.ts` | Row-packing of event subprocesses, compensation handlers, and unconnected artifacts below diagram/channel bounds (`layoutDisconnectedElements`).                                                                     |

### `src/graph/`

| File                                 | Responsibility                                                                                                                                                                                                    |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/graph/graph.ts`                 | Deterministic `DirectedGraph` (`sequence`, `attach`, `dummy` edges) sorted by `order` then `id`.                                                                                                                  |
| `src/graph/cycle-removal.ts`         | Deterministic DFS back-edge detection (`findFeedbackEdges`).                                                                                                                                                      |
| `src/graph/layer-assignment.ts`      | Kahn longest-path topological rank assignment (`assignLayers`) ignoring feedback edges.                                                                                                                           |
| `src/graph/return-path-layout.ts`    | Detects return gateways and return-only upstream chains (`alignReturnPathLayers`) and assigns reversed right-to-left ranks.                                                                                       |
| `src/graph/dummy-nodes.ts`           | Splits multi-rank forward edges (`rankDiff > 1`) into `__dummy__` nodes (`insertDummyNodes`) and averages merge tracks (`alignMergeNodeTrack`).                                                                   |
| `src/graph/coordinate-assignment.ts` | Maps `(rank, track)` to pixel `Bounds` (`assignCoordinates`): column widths/X, optional `widthBudget` row wrapping, flat tracks + 2-pass dummy barycenter sweeps, lane-aware tracks, and dynamic track Y extents. |
| `src/graph/obstacles.ts`             | Shared open-interval orthogonal segment/box collision helpers (`verticalSegmentHitsBox`, `horizontalSegmentHitsBox`, etc.).                                                                                       |
| `src/graph/orthogonal-router.ts`     | General orthogonal edge router (`routeOrthogonalEdge`) handling vertical collinear, forward straight/detour/S-bend, upward/downward feedback loops, and wrapped rows.                                             |
| `src/graph/gateway-router.ts`        | Gateway fan-out/fan-in port allocator and router (`routeGatewayOutgoingEdges`, `routeGatewayIncomingEdges`) with staggered step offsets and return-path docks.                                                    |
| `src/graph/label-layout.ts`          | External label wrapping, collision-free placement for events/gateways/artifacts/flows (`layoutAllLabels`), and inter-pool gap snapping for message flows.                                                         |
| `src/graph/text-fit.ts`              | `bpmn-js`-faithful greedy text wrap estimator (`countWrappedLines`, `computeNodeDimensions`, `computeUniformActivityDimensions`, `computeHeaderLabelLength`).                                                     |

### `test/` & `scripts/`

- `test/01-*.test.ts` through `test/25-*.test.ts`: Progressive iteration test suites covering single elements through label fitting and multi-pool collaborations, plus targeted unit/e2e tests (`test/*.test.ts`).
- `test/snapshots/*.bpmn` & `test/snapshots/*.png`: Deterministic BPMN XML baselines and rendered PNG artifacts.
- `test/helpers/`: `snapshot-helper.ts`, `scale-motifs.ts`, `label-fit-metrics.ts`.
- `test/benchmarks/`: `scale-benchmark.test.ts` and `label-fit-benchmark.test.ts` (skipped unless `BENCHMARK=1`).
- `scripts/render-snapshots.mjs` & `scripts/generate-gallery.mjs`: Batch snapshot renderer and GitHub Pages gallery generator.

---

## Key Architectural Invariants & Gotchas

1. **Bitwise Determinism**: Every graph traversal and tie-break sort uses explicit deterministic keys (`order`, then `localeCompare` on `id`). Never introduce `Set`/object iteration order dependencies or OS-dependent logic.
2. **Two-Phase Placement vs. Single Final Routing**: `layoutScope` places shapes and collects flattened `childAnalysis`; `routeScope` routes every scope's edges once over final post-alignment absolute bounds. Provisional routing passes (for disconnected-element bounds or collaboration pool sizing) are intentionally discarded.
3. **Coordinate System & Tracks**: Y increases downward. Abstract `track` indices (which may be negative or fractional, e.g. `±0.5`) map to pixel Y via dynamic half-height extents (`computeTrackYPositions`). `normalizePlaneOrigin` only shifts coordinates when `minX < 20` or `minY < 20`.
4. **Per-Scope Obstacle Isolation**: `routeScope` restricts sequence-flow obstacles to the scope's own `regularNodes` and `boundaryEvents` (excluding artifacts, event subprocesses, compensation handlers, and sibling scopes), then adds artifacts/disconnected items only for `routeAssociations`.
5. **Boundary Events**: Coupled to hosts via synthetic `#attach:` edges (`isAttachEdge`) in `DirectedGraph`; docked along host bottom perimeters (`placeBoundaries`) and re-snapped after alignment shifts (`ensureBoundariesAttached`).
6. **Dummy Nodes & Unwired Corridor Routing**: `insertDummyNodes` splits multi-rank forward edges (`rankDiff > 1`) into zero-size `__dummy__` nodes to reserve corridor tracks; `routeEdgeThroughDummyChain` is intentionally unwired (see comment in `src/graph/dummy-nodes.ts`).
7. **In-Place Label Mutation**: `layoutAllLabels` writes wrapped `\n` line breaks back into `element.name` on moddle objects.
8. **Default Fixed Activity Sizing & Opt-In Label Fitting**: By default (`fitActivityLabels: false`), tasks and call activities never stretch beyond bpmn-js's default `100x80` box. Opting in with `fitActivityLabels: true` stretches activities uniformly via `LayoutEngine.resolveOptions` (scanning all processes in `definitions` for one shared `activityDimensions` box) or per-activity when `normalizeActivitySizes: false`.
9. **Untyped `bpmn-moddle` Boundary**: `@typescript-eslint/no-explicit-any` is disabled; element references may be either moddle objects or raw string IDs, so always resolve IDs via `getRefId(ref)` or `ref?.id || ref`.

---

## Environment Setup & Available Scripts

Always run commands non-interactively within the flake development shell:

```bash
nix develop --command <command>
```

Key executables available on `PATH` inside the shell:

- `bpmn-to-image`: CLI for rendering BPMN 2.0 XML to static images and animated executions.
- `node`: Node.js runtime.
- `npm`: Node package manager.

To verify the tools:

```bash
nix develop --command sh -c "bpmn-to-image --version && node --version && npm --version"
```

### `package.json` Scripts

| Script                                    | Purpose                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                           | Bundle ESM (`dist/index.js`), CJS (`dist/index.cjs`), CLI (`dist/cli.js`) via esbuild + emit `.d.ts` via `tsconfig.build.json`. |
| `npm run typecheck`                       | Run `tsc --noEmit`.                                                                                                             |
| `npm test`                                | Run Vitest suite with 100% v8 coverage enforcement across `src/`.                                                               |
| `npm run test:coverage`                   | Run Vitest with explicit coverage report output.                                                                                |
| `npm run lint` / `npm run lint:fix`       | Run ESLint across `src/` and `test/`.                                                                                           |
| `npm run format` / `npm run format:check` | Format or verify formatting with Prettier.                                                                                      |
| `npm run snapshots:update`                | Run tests with `UPDATE_SNAPSHOTS=true` to regenerate `.bpmn` and `.png` snapshots.                                              |
| `npm run snapshots:render`                | Render all `test/snapshots/*.png` from `test/snapshots/*.bpmn` via `bpmn-to-image`.                                             |
| `npm run benchmark:scale`                 | Run scale benchmark up to the ~5,000-node `"extreme"` tier.                                                                     |
| `npm run benchmark:scale:extreme`         | Run scale benchmark including the ~12,500-node `"breaking-point"` tier.                                                         |
| `npm run benchmark:labels`                | Run `test/benchmarks/label-fit-benchmark.test.ts` (optionally set `BENCHMARK_FILE=<path>`).                                     |
| `npm run gallery`                         | Build the static gallery in `public/`.                                                                                          |

### GitHub Releases Distribution (`.github/workflows/release.yml`)

Pushing a `v*` tag matching `package.json` `version` (or triggering `workflow_dispatch`) verifies all checks, packs `dist/`, `package.json`, `README.md`, and `LICENSE` into an importable `.tgz` tarball, smoke-tests ESM/CJS/type declarations/CLI from the packed archive, and attaches `bpmn-auto-layout-<version>.tgz`, `bpmn-auto-layout.tgz`, and `SHA256SUMS.txt` to the GitHub Release.

---

## Codebase Standards & Agent Guardrails

To keep the codebase lean, robust, and maintainable, this repository strictly enforces ESLint rules and 100% test coverage.

### 1. 100% Test Coverage Requirement

Vitest is configured with `v8` coverage thresholds set to **100%** for:

- **Lines**: 100%
- **Statements**: 100%
- **Functions**: 100%
- **Branches**: 100%

Running `npm test` automatically calculates coverage across all files in `src/`. If any line or branch is uncovered, the test suite will fail. Ensure every new function, option, and branch has corresponding unit tests.

### 2. ESLint Rules for Lean & Maintainable Code

The ESLint configuration enforces:

- **Complexity limits**: `complexity` (max 15), `max-depth` (max 4), `max-params` (max 3), `max-nested-callbacks` (max 3), `max-lines-per-function` (warn at max 80 in `src/`). Keep functions short, focused, and avoid deep nesting.
- **Anti-bloat / early returns**: `no-else-return`, `no-lonely-if`, `no-useless-return`, `no-useless-concat`, `no-unneeded-ternary`, `curly: ['error', 'all']`.
- **Modern syntax**: `object-shorthand`, `prefer-template`, `prefer-arrow-callback`, `prefer-const`, `no-var`.
- **TypeScript hygiene**: `@typescript-eslint/consistent-type-imports`, `@typescript-eslint/no-unused-vars` (error on unused args/vars/errors unless `_` prefixed), `@typescript-eslint/no-shadow`.
- **Unicorn rules**: `unicorn/prefer-node-protocol`, `unicorn/prefer-export-from`, `unicorn/no-useless-spread`, `unicorn/prefer-array-find`, `unicorn/prefer-includes`, `unicorn/filename-case` (`kebabCase`), etc.

### 3. Snapshot Testing: BPMN XML Ground Truth & Visual PNGs

- **Ground Truth**: Regression test assertions compare normalized BPMN 2.0 XML with Diagram Interchange (`test/snapshots/*.bpmn`). This guarantees 100% deterministic testing across development containers and CI runners without OS-level rasterization font discrepancies.
- **Visual Artifacts**: Every snapshot maintains an accompanying `test/snapshots/*.png`. When running `UPDATE_SNAPSHOTS=true npm test` or when a PNG snapshot is missing, `test/helpers/snapshot-helper.ts` automatically renders it via `bpmn-to-image`.
- **Batch Rendering**: Run `nix develop --command npm run snapshots:render` to regenerate all `test/snapshots/*.png` files directly from their BPMN XML sources.
- **Agent Visual Inspection**: Agents can inspect rendered PNG snapshots (`test/snapshots/<name>.png`) directly with a file-viewing tool to visually verify layout quality.

### 4. Agent Verification Checklist

Before reporting work complete, always run:

```bash
nix develop --command sh -c "npm run typecheck && npm run build && npm test && npm run lint && npm run format:check"
```

### 5. Scale & Label-Fit Benchmarking

- **Scale Benchmark** (`test/benchmarks/scale-benchmark.test.ts`): Composes the same motifs proven in iterations 01-24 (chains, branch/join, cycles, boundary events, subprocesses) into progressively bigger diagrams to find where layout correctness or performance breaks down. Skipped during normal `npm test` runs; run explicitly:

  ```bash
  nix develop --command npm run benchmark:scale          # up to ~5,000-node "extreme" tier
  nix develop --command npm run benchmark:scale:extreme  # also runs the ~12,500-node "breaking-point" tier
  ```

  The run prints a size/time/quality table and flags the first tier with hard violations or a super-linear time jump. Rendered PNGs, BPMN XML, and a `results.json` for the two smallest tiers land in the gitignored `test/benchmarks/output/` for visual inspection. CI runs `benchmark:scale` as part of the Pages workflow's `test` job and uploads that output as a `benchmark-gallery` artifact, which the `deploy` job downloads so `scripts/generate-gallery.mjs` can publish a "Scale Benchmarks" section (calibration/medium diagrams) plus a full results table for every tier, published to https://datakurre.github.io/bpmn-auto-layout/.

- **Label-Fit Benchmark** (`test/benchmarks/label-fit-benchmark.test.ts`): Verifies pool/lane headers, task boxes, and element labels fit their text on `test/fixtures/grant-review-collaboration.bpmn` (and an optional `BENCHMARK_FILE` path). Run via `nix develop --command npm run benchmark:labels`.

---

## Visual Inspection with `bpmn-to-image`

`bpmn-to-image` renders BPMN 2.0 XML diagrams headlessly using `bpmn-js` in a JSDOM environment and rasterizes them with `@resvg/resvg-js`. It requires no browser or canvas build dependencies, and comes wrapped with `ffmpeg` for advanced animations.

It is particularly useful for:

- Rendering generated or layouted BPMN diagrams into SVG or PNG for visual inspection and artifacts.
- Verifying layout correctness after applying automated layout algorithms.
- Creating step-by-step animations (GIF, APNG, MP4, WebP) or frame sequences of token simulations.

### CLI Reference

```bash
bpmn-to-image [options] [input] [output]
```

- `input`: Path to a `.bpmn` or `.xml` file. Omit or use `-` to read from `stdin`.
- `output`: Path for the rendered output. Omit or use `-` to write to `stdout`.

| Flag                       | Description                                                             | Default                                                       |
| -------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| `-f, --format <fmt>`       | Output format: `svg`, `png`, `gif`, `apng`, `mp4`, `webp`.              | Inferred from output extension (defaults to `svg` for stdout) |
| `-s, --scale <number>`     | Scale multiplier for raster formats (PNG or animations).                | `2`                                                           |
| `-b, --background <color>` | Background CSS color string (e.g., `white`, `#ffffff`).                 | Transparent for SVG/PNG/GIF/APNG/WebP; `white` for MP4        |
| `--scenario <file>`        | Path to a TOML scenario file steering token simulation paths.           | Diagram default path                                          |
| `--export-scenario`        | Generate a scenario TOML scaffold for the diagram.                      | Off                                                           |
| `--frames <dir>`           | Export individual frames into a directory (`frame-0000.svg` or `.png`). | None                                                          |
| `--fps <number>`           | Animation frame rate.                                                   | `12`                                                          |
| `--smooth`                 | Shortcut for smoother animation (30 fps).                               | Off                                                           |
| `--encoder <encoder>`      | GIF encoder: `auto`, `ffmpeg`, or `gifenc`.                             | `auto` (uses `ffmpeg` when present)                           |

### Common Workflows & Examples

1. **Render BPMN to SVG**:

   ```bash
   nix develop --command bpmn-to-image diagram.bpmn diagram.svg
   cat diagram.bpmn | nix develop --command bpmn-to-image --format svg - > diagram.svg
   ```

2. **Render BPMN to PNG** (use `--background white` for readability against dark UI viewers):

   ```bash
   nix develop --command bpmn-to-image --background white --scale 2 diagram.bpmn diagram.png
   ```

3. **Generate Scenario Template & Animations**:

   ```bash
   nix develop --command bpmn-to-image --export-scenario diagram.bpmn scenario.toml
   nix develop --command bpmn-to-image --scenario scenario.toml diagram.bpmn diagram.gif
   nix develop --command bpmn-to-image --scenario scenario.toml --frames ./frames --format png diagram.bpmn
   ```

### Best Practices for Agents

1. **Non-Interactive Execution**: Always invoke via `nix develop --command <command>`. Do not start a bare `nix develop` shell.
2. **Background Color**: Default background is transparent for SVG/PNG. When generating image artifacts for visual inspection, add `--background white` for readability.
3. **Piping & Automation**: When building layout scripts, you can pipe BPMN XML directly into `bpmn-to-image - diagram.svg` to check layout output without creating intermediate files.
4. **Git Tracking**: When adding new files to be seen by Nix (like new flake inputs, package derivations, or test fixtures), remember to run `git add <file>` first.
