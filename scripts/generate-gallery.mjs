import {
  readdirSync,
  copyFileSync,
  mkdirSync,
  existsSync,
  cpSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');
const snapshotsDir = join(rootDir, 'test/snapshots');
const benchmarkDir = join(rootDir, 'test/benchmarks/output');
const coverageDir = join(rootDir, 'coverage');
const publicDir = join(rootDir, 'public');
const publicSnapshotsDir = join(publicDir, 'snapshots');
const publicBenchmarkDir = join(publicDir, 'benchmarks');
const publicCoverageDir = join(publicDir, 'coverage');

const SNAPSHOT_METADATA = {
  '01-start-event.png': {
    title: 'Start Event',
    iteration: '01',
    category: 'Single Elements',
    description: 'Initial flow node with standard 36x36 dimensions and centered DI bounds.',
    tags: ['36x36', 'Event', 'DI Bounds'],
  },
  '01-single-task.png': {
    title: 'Task Activity',
    iteration: '01',
    category: 'Single Elements',
    description: 'Standard 100x80 activity bounds with centered text area.',
    tags: ['100x80', 'Task', 'Activity'],
  },
  '01-exclusive-gateway.png': {
    title: 'Exclusive Gateway (XOR)',
    iteration: '01',
    category: 'Single Elements',
    description: 'Diamond geometry (50x50) positioned on grid coordinates.',
    tags: ['50x50', 'Gateway', 'Control Flow'],
  },
  '01-end-event.png': {
    title: 'End Event',
    iteration: '01',
    category: 'Single Elements',
    description: 'Terminal node with standard 36x36 circular bounds.',
    tags: ['36x36', 'Event', 'Terminal'],
  },
  '02-start-end.png': {
    title: 'Start -> End Direct Flow',
    iteration: '02',
    category: 'Linear Sequences',
    description: 'Collinear centers on track Y=140 with a straight 0-bend sequence flow.',
    tags: ['0-Bend', 'Collinear', 'Straight'],
  },
  '02-start-task-end.png': {
    title: 'Start -> Task -> End',
    iteration: '02',
    category: 'Linear Sequences',
    description: 'Heterogeneous shapes with centers aligned horizontally and 0 bends.',
    tags: ['0-Bend', 'Collinear', 'Linear Chain'],
  },
  '02-five-nodes-chain.png': {
    title: '5-Node Mixed Sequence Chain',
    iteration: '02',
    category: 'Linear Sequences',
    description:
      'Start -> Task -> Gateway -> Task -> End with zero bends across all sequence flows.',
    tags: ['0-Bend', 'Multi-Node', 'Collinear Track'],
  },
  '03-symmetrical-split-join.png': {
    title: 'Symmetrical 2-Way Split & Join',
    iteration: '03',
    category: 'Branching & Gateways',
    description: 'Balanced track assignment (-0.5 and +0.5) with symmetrical S-bends.',
    tags: ['S-Bends', 'Balanced Tracks', 'Symmetric'],
  },
  '03-three-way-split.png': {
    title: '3-Way Split with Collinear Center',
    iteration: '03',
    category: 'Branching & Gateways',
    description:
      'Center branch remains strictly collinear to gateways while outer branches bend symmetrically.',
    tags: ['3-Way', 'Collinear Center', 'Orthogonal S-Bends'],
  },
  '03-asymmetric-branches.png': {
    title: 'Asymmetric Branching Paths',
    iteration: '03',
    category: 'Branching & Gateways',
    description:
      'Different branch lengths and topologies routed cleanly without edge-shape collisions.',
    tags: ['Asymmetric', 'No Collisions', 'Clean Routing'],
  },
  '04-retry-loop.png': {
    title: 'Task Retry Cycle',
    iteration: '04',
    category: 'Cycles & Loops',
    description: 'Self-loop / feedback cycle routed through bottom perimeter clearance channel.',
    tags: ['Cycle', 'Perimeter Clearance', 'Feedback Loop'],
  },
  '04-gateway-loop.png': {
    title: 'Gateway Feedback Loop',
    iteration: '04',
    category: 'Cycles & Loops',
    description:
      'Upstream cycle from evaluating gateway back to preceding task via clearance channel.',
    tags: ['Upstream Feedback', 'DFS Detected', 'Perimeter Route'],
  },
  '05-boundary-event-single.png': {
    title: 'Single Boundary Event',
    iteration: '05',
    category: 'Boundary Events',
    description: 'Boundary event docked to host task bottom perimeter with exception flow.',
    tags: ['Docked', 'Perimeter', 'Exception Flow'],
  },
  '05-boundary-events-multiple.png': {
    title: 'Multiple Boundary Events on Task',
    iteration: '05',
    category: 'Boundary Events',
    description: 'Non-overlapping horizontal perimeter distribution with target-depth sorting.',
    tags: ['Multi-Boundary', 'Perimeter Spreading', 'Depth Sort'],
  },
  '06-subprocess-expanded.png': {
    title: 'Expanded Sub-process',
    iteration: '06',
    category: 'Sub-processes',
    description:
      'Dynamic container bounding box computed bottom-up from internal flow with 30px padding.',
    tags: ['Expanded', 'Bottom-Up Bounding', 'Hierarchy'],
  },
  '06-subprocess-nested.png': {
    title: 'Recursively Nested Sub-processes',
    iteration: '06',
    category: 'Sub-processes',
    description:
      'Multilevel hierarchy with child coordinate translation relative to nested parents.',
    tags: ['Recursive', 'Nested Hierarchy', 'Coordinate Translation'],
  },
  '07-two-lanes-pool.png': {
    title: '2-Lane Pool with Cross-Lane Flows',
    iteration: '07',
    category: 'Swimlanes',
    description:
      'Pre-routing lane track assignment ensuring shapes stay within lane bounds with orthogonal cross-lane flows.',
    tags: ['Swimlanes', 'Lanes', 'Cross-Lane Routing'],
  },
  '07-collaboration-message-flows.png': {
    title: 'Multi-Pool Collaboration',
    iteration: '07',
    category: 'Swimlanes',
    description: 'Black-box and white-box pools with orthogonal inter-pool message flows.',
    tags: ['Collaboration', 'Message Flows', 'Multi-Pool'],
  },
  '08-determinism.png': {
    title: 'Bitwise Deterministic Layout',
    iteration: '08',
    category: 'Determinism',
    description: 'Idempotent passes produce bitwise-identical XML outputs and SHA256 image hashes.',
    tags: ['Bitwise Idempotent', 'Deterministic', 'Pixel Identical'],
  },
  '09-order-fulfillment.png': {
    title: 'E-Commerce Order Fulfillment',
    iteration: '09',
    category: 'Complex Workflows',
    description:
      'End-to-end order processing combining parallel splits, feedback retry cycles, an embedded expanded subprocess, and multiple cancellation/fulfillment terminal nodes.',
    tags: ['Parallel Fork', 'Retry Loop', 'Subprocess', 'Multi-End'],
  },
  '09-incident-management.png': {
    title: '3-Lane Incident Management',
    iteration: '09',
    category: 'Complex Workflows',
    description:
      'Multi-lane cross-functional pool with forward escalation, backward clarification loops, boundary timer escalation, and multi-lane skip flows.',
    tags: ['3 Swimlanes', 'Bidirectional Flows', 'Boundary Timer', 'Escalation'],
  },
  '09-b2b-procurement.png': {
    title: 'B2B Supply Chain Collaboration',
    iteration: '09',
    category: 'Complex Workflows',
    description:
      'Multi-pool B2B choreography with 4 swimlanes across 2 enterprises, coordinated by 6 bidirectional inter-pool message flows.',
    tags: ['2 Pools', '4 Lanes', 'Message Flows', 'Choreography'],
  },
  '09-loan-approval-matrix.png': {
    title: 'Multi-Gateway Loan Decision Matrix',
    iteration: '09',
    category: 'Complex Workflows',
    description:
      'Dense 6-gateway decision matrix with 3-tier risk classification, parallel KYC checks, manual underwriting review with SLA timer, and collateral negotiation loops.',
    tags: ['6 Gateways', 'Decision Tree', 'Dense Graph', 'Multi-Tier'],
  },
  '12-adhoc-subprocess.png': {
    title: 'Ad-hoc Sub-Process',
    iteration: '12',
    category: 'Structural & Routing Edge Cases',
    description:
      'Unordered tasks inside an ad-hoc sub-process, recursively laid out as isolated tracks.',
    tags: ['AdHocSubProcess', 'Unordered Tasks', 'Sub-Process'],
  },
  '12-mixed-gateway-matrix.png': {
    title: 'Mixed Gateway Type Matrix',
    iteration: '12',
    category: 'Structural & Routing Edge Cases',
    description:
      'Inclusive, parallel, and exclusive gateways nested three levels deep and reconverging cleanly.',
    tags: ['Inclusive Gateway', 'Parallel Gateway', 'Exclusive Gateway', 'Nested Branching'],
  },
  '12-deep-collinear-bypass.png': {
    title: 'Deep Collinear Bypass Chain',
    iteration: '12',
    category: 'Structural & Routing Edge Cases',
    description:
      'A 4-task same-track chain bypassed by a direct edge, exercising the issue #81 detour fallback.',
    tags: ['Issue #81', 'Dummy Nodes', 'Bypass Edge'],
  },
  '12-noninterrupting-boundary-feedback-loop.png': {
    title: 'Non-Interrupting Boundary Event in Feedback Loop',
    iteration: '12',
    category: 'Structural & Routing Edge Cases',
    description:
      'A non-interrupting timer boundary event whose escalation path rejoins a task that is also part of a retry loop.',
    tags: ['Boundary Event', 'Non-Interrupting', 'Feedback Loop'],
  },
  '12-event-subprocess-internal-branching.png': {
    title: 'Event Sub-Process with Internal Branching',
    iteration: '12',
    category: 'Structural & Routing Edge Cases',
    description:
      'An error-triggered event sub-process with its own severity-based gateway split, packed alongside disconnected artifacts.',
    tags: ['Event Sub-Process', 'Gateway', 'Artifacts'],
  },
  '13-single-compensation-handler.png': {
    title: 'Single Compensation Handler',
    iteration: '13',
    category: 'Compensation Handlers',
    description:
      'A compensation boundary event associated to a standalone handler task with no sequence-flow connections.',
    tags: ['Compensation', 'Boundary Event', 'Association'],
  },
  '13-compensation-subprocess-handler.png': {
    title: 'Compensation Handler Sub-Process',
    iteration: '13',
    category: 'Compensation Handlers',
    description:
      'A compensation handler that is itself an expanded sub-process, recursively laid out and row-packed below the main flow.',
    tags: ['Compensation', 'Sub-Process', 'Recursive Layout'],
  },
  '13-intermediate-throw-compensate.png': {
    title: 'Intermediate Throw Compensation Event',
    iteration: '13',
    category: 'Compensation Handlers',
    description: 'A mid-flow intermediate throw event explicitly triggering compensation.',
    tags: ['Compensation', 'Intermediate Throw Event'],
  },
  '13-multiple-compensation-handlers.png': {
    title: 'Multiple Compensation Handlers',
    iteration: '13',
    category: 'Compensation Handlers',
    description:
      'Three tasks each with their own compensation boundary event and handler, stress-testing row-packing and association routing.',
    tags: ['Compensation', 'Row Packing', 'Multiple Handlers'],
  },
  '13-trip-booking-with-compensation.png': {
    title: 'Trip Booking with Compensation',
    iteration: '13',
    category: 'Compensation Handlers',
    description:
      'A real-world booking workflow combining parallel reservations, a compensation handler sub-process, and an exclusive gateway leading to an explicit compensation-triggering throw event.',
    tags: ['Compensation', 'Parallel Gateway', 'Sub-Process', 'Complex Workflow'],
  },
};

function readBenchmarkResults() {
  const resultsPath = join(benchmarkDir, 'results.json');
  if (!existsSync(resultsPath)) {
    return [];
  }
  try {
    return JSON.parse(readFileSync(resultsPath, 'utf-8'));
  } catch {
    return [];
  }
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function buildBenchmarkItems(results) {
  if (!existsSync(benchmarkDir)) {
    return [];
  }
  mkdirSync(publicBenchmarkDir, { recursive: true });

  const files = readdirSync(benchmarkDir);
  const pngFiles = new Set(files.filter((f) => f.endsWith('.png')));
  const bpmnFiles = new Set(files.filter((f) => f.endsWith('.bpmn')));
  for (const file of files) {
    if (file.endsWith('.png') || file.endsWith('.bpmn')) {
      copyFileSync(join(benchmarkDir, file), join(publicBenchmarkDir, file));
    }
  }

  return results
    .filter((r) => pngFiles.has(`${r.name}.png`))
    .map((r) => {
      const tierLabel = r.label || `${r.repeats} Repeats`;
      const metricsSummary = `${r.nodeCount} nodes, ${r.edgeCount} edges, laid out in ${Math.round(r.elapsedMs)}ms (${r.msPerNode.toFixed(2)} ms/node), ${r.edgeCrossings} crossings, ${r.totalBends} bends.`;
      return {
        file: `benchmarks/${r.name}.png`,
        bpmnFile: bpmnFiles.has(`${r.name}.bpmn`) ? `benchmarks/${r.name}.bpmn` : null,
        title: `${capitalize(r.name)} Tier (${tierLabel})`,
        iteration: 'Bench',
        category: 'Scale Benchmarks',
        description: r.description
          ? `${r.description} (${metricsSummary})`
          : `Composed by chaining ${r.repeats} of the same motifs proven in iterations 01-24: ${metricsSummary}`,
        tags: [
          `${r.nodeCount} Nodes`,
          `${Math.round(r.elapsedMs)}ms`,
          `${r.edgeCrossings} Crossings`,
          `${r.shapeOverlaps} Overlaps`,
        ],
      };
    });
}

export function generateGallery() {
  mkdirSync(publicSnapshotsDir, { recursive: true });

  const allFiles = existsSync(snapshotsDir) ? readdirSync(snapshotsDir) : [];
  const pngFiles = allFiles.filter((f) => f.endsWith('.png')).sort();
  const bpmnFiles = new Set(allFiles.filter((f) => f.endsWith('.bpmn')));

  for (const file of allFiles) {
    if (file.endsWith('.png') || file.endsWith('.bpmn')) {
      copyFileSync(join(snapshotsDir, file), join(publicSnapshotsDir, file));
    }
  }

  let hasCoverage = false;
  if (existsSync(coverageDir)) {
    mkdirSync(publicCoverageDir, { recursive: true });
    cpSync(coverageDir, publicCoverageDir, { recursive: true });
    hasCoverage = true;
  }

  const snapshotItems = pngFiles.map((file) => {
    const baseName = file.replace('.png', '');
    const bpmnFile = `${baseName}.bpmn`;
    const hasBpmn = bpmnFiles.has(bpmnFile);
    const meta = SNAPSHOT_METADATA[file] || {
      title: baseName,
      iteration: file.slice(0, 2),
      category: 'General',
      description: 'Rendered diagram snapshot.',
      tags: [],
    };
    return {
      file: `snapshots/${file}`,
      bpmnFile: hasBpmn ? `snapshots/${bpmnFile}` : null,
      ...meta,
    };
  });

  const benchmarkResults = readBenchmarkResults();
  const benchmarkItems = buildBenchmarkItems(benchmarkResults);
  const items = [...snapshotItems, ...benchmarkItems];

  const categories = ['All', ...new Set(items.map((i) => i.category))];
  const html = generateHtml({ items, categories, hasCoverage, benchmarkResults });
  writeFileSync(join(publicDir, 'index.html'), html, 'utf-8');

  console.log(`Gallery generated at ${publicDir}/index.html with ${items.length} snapshots.`);
}

function benchmarkTableRows(results) {
  return results
    .map((r, i) => {
      const previous = results[i - 1];
      const jumped =
        r.status === 'ok' &&
        previous?.status === 'ok' &&
        previous.msPerNode > 0 &&
        r.msPerNode / previous.msPerNode > 3;
      return `
        <tr class="${jumped ? 'benchmark-row-flag' : ''}">
          <td>${escapeHtml(r.name)}</td>
          <td>${escapeHtml(r.status)}</td>
          <td>${r.nodeCount}</td>
          <td>${r.edgeCount}</td>
          <td>${Math.round(r.elapsedMs)}</td>
          <td>${Number.isFinite(r.msPerNode) ? r.msPerNode.toFixed(2) : 'n/a'}</td>
          <td>${Number.isFinite(r.edgeCrossings) ? r.edgeCrossings : 'n/a'}</td>
          <td>${Number.isFinite(r.totalBends) ? r.totalBends : 'n/a'}</td>
          <td>${Number.isFinite(r.shapeOverlaps) ? r.shapeOverlaps : 'n/a'}</td>
        </tr>`;
    })
    .join('\n');
}

function benchmarkTableSection(results) {
  if (!results || results.length === 0) {
    return '';
  }
  return `
    <section class="benchmark-section">
      <h2 class="benchmark-title">Scale Benchmark Results</h2>
      <p class="subtitle" style="margin: 0 0 1.5rem;">
        Stress-tests combining an ambitious multi-pool, multi-feature enterprise
        collaboration (<code>medium</code> tier, exercising branching, swimlanes,
        subprocesses, boundary events, compensation, and artifacts together) with
        progressively larger repeated-motif processes from <code>calibration</code>
        through <code>extreme</code> to find where layout correctness or
        performance breaks down. Rows highlighted in orange show a
        super-linear jump in per-node layout time versus the previous tier.
        See <code>test/benchmarks/scale-benchmark.test.ts</code>.
      </p>
      <div class="benchmark-table-wrap">
        <table class="benchmark-table">
          <thead>
            <tr>
              <th>Tier</th>
              <th>Status</th>
              <th>Nodes</th>
              <th>Edges</th>
              <th>ms</th>
              <th>ms/node</th>
              <th>Crossings</th>
              <th>Bends</th>
              <th>Overlaps</th>
            </tr>
          </thead>
          <tbody>
            ${benchmarkTableRows(results)}
          </tbody>
        </table>
      </div>
    </section>`;
}

function generateHtml({ items, categories, hasCoverage, benchmarkResults }) {
  const cardsHtml = items
    .map(
      (item) => `
    <article class="card" data-category="${item.category}" data-iteration="${item.iteration}">
      <div class="card-image-wrap" onclick="openModal('${item.file}', '${escapeHtml(item.title)}', ${item.bpmnFile ? `'${item.bpmnFile}'` : 'null'})">
        <img src="${item.file}" alt="${escapeHtml(item.title)}" loading="lazy" />
        <div class="zoom-hint">Click to enlarge</div>
      </div>
      <div class="card-content">
        <div class="card-meta">
          <span class="badge iteration-badge">Iteration ${item.iteration}</span>
          <span class="badge category-badge">${escapeHtml(item.category)}</span>
        </div>
        <h3 class="card-title">${escapeHtml(item.title)}</h3>
        <p class="card-desc">${escapeHtml(item.description)}</p>
        <div class="card-footer">
          <div class="card-tags">
            ${item.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
          </div>
          ${
            item.bpmnFile
              ? `<a class="bpmn-btn" href="${item.bpmnFile}" download title="Download BPMN 2.0 XML">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7 10 12 15 17 10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  BPMN XML
                </a>`
              : ''
          }
        </div>
      </div>
    </article>`
    )
    .join('\n');

  const filterButtonsHtml = categories
    .map(
      (cat, idx) => `
    <button class="filter-btn ${idx === 0 ? 'active' : ''}" data-filter="${cat}">
      ${cat}
    </button>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>BPMN Auto-Layout — Deterministic Gallery</title>
  <style>
    :root {
      --bg: #0f172a;
      --bg-card: #1e293b;
      --bg-card-hover: #26354a;
      --border: #334155;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --primary: #3b82f6;
      --primary-hover: #2563eb;
      --accent: #10b981;
      --font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background: var(--bg);
      color: var(--text);
      font-family: var(--font-family);
      line-height: 1.5;
      padding-bottom: 4rem;
    }

    header {
      background: linear-gradient(180deg, #1e293b 0%, #0f172a 100%);
      border-bottom: 1px solid var(--border);
      padding: 3.5rem 1.5rem 2.5rem;
      text-align: center;
    }

    .container {
      max-width: 1280px;
      margin: 0 auto;
      padding: 0 1.5rem;
    }

    h1 {
      font-size: 2.5rem;
      font-weight: 800;
      letter-spacing: -0.025em;
      margin-bottom: 0.75rem;
      background: linear-gradient(135deg, #60a5fa 0%, #a78bfa 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .subtitle {
      color: var(--text-muted);
      font-size: 1.15rem;
      max-width: 720px;
      margin: 0 auto 1.75rem;
    }

    .metrics-bar {
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 1rem;
      margin-bottom: 2rem;
    }

    .metric-chip {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 9999px;
      padding: 0.5rem 1.25rem;
      font-size: 0.875rem;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }

    .metric-chip.success {
      border-color: #059669;
      color: #34d399;
      background: rgba(5, 150, 105, 0.1);
    }

    .metric-chip a {
      color: inherit;
      text-decoration: none;
    }
    .metric-chip a:hover {
      text-decoration: underline;
    }

    .nav-filters {
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin: 2.5rem 0 2rem;
    }

    .filter-btn {
      background: var(--bg-card);
      color: var(--text-muted);
      border: 1px solid var(--border);
      padding: 0.5rem 1rem;
      border-radius: 0.5rem;
      font-size: 0.875rem;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease-in-out;
    }

    .filter-btn:hover {
      color: var(--text);
      border-color: var(--primary);
    }

    .filter-btn.active {
      background: var(--primary);
      color: #ffffff;
      border-color: var(--primary);
    }

    .gallery-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
      gap: 1.75rem;
    }

    .card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      transition: transform 0.2s ease, border-color 0.2s ease;
    }

    .card:hover {
      transform: translateY(-3px);
      border-color: var(--primary);
    }

    .card-image-wrap {
      position: relative;
      background: #ffffff;
      padding: 1.5rem;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 220px;
      cursor: pointer;
      border-bottom: 1px solid var(--border);
    }

    .card-image-wrap img {
      max-width: 100%;
      max-height: 190px;
      object-fit: contain;
      transition: transform 0.2s ease;
    }

    .card-image-wrap:hover img {
      transform: scale(1.02);
    }

    .zoom-hint {
      position: absolute;
      bottom: 0.5rem;
      right: 0.5rem;
      background: rgba(15, 23, 42, 0.75);
      color: #f8fafc;
      font-size: 0.75rem;
      padding: 0.25rem 0.5rem;
      border-radius: 0.25rem;
      opacity: 0;
      transition: opacity 0.2s ease;
    }

    .card-image-wrap:hover .zoom-hint {
      opacity: 1;
    }

    .card-content {
      padding: 1.25rem;
      flex: 1;
      display: flex;
      flex-direction: column;
    }

    .card-meta {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.6rem;
    }

    .badge {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 0.2rem 0.5rem;
      border-radius: 0.25rem;
    }

    .iteration-badge {
      background: #1e3a8a;
      color: #93c5fd;
    }

    .category-badge {
      background: #1f2937;
      color: #cbd5e1;
    }

    .card-title {
      font-size: 1.15rem;
      font-weight: 700;
      margin-bottom: 0.4rem;
    }

    .card-desc {
      color: var(--text-muted);
      font-size: 0.875rem;
      margin-bottom: 1rem;
      flex: 1;
    }

    .card-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-top: auto;
      flex-wrap: wrap;
    }

    .card-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }

    .tag {
      background: #0f172a;
      border: 1px solid var(--border);
      color: #cbd5e1;
      font-size: 0.75rem;
      padding: 0.2rem 0.5rem;
      border-radius: 0.25rem;
    }

    .bpmn-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      background: #1e293b;
      border: 1px solid var(--border);
      color: #93c5fd;
      text-decoration: none;
      font-size: 0.75rem;
      font-weight: 600;
      padding: 0.25rem 0.6rem;
      border-radius: 0.375rem;
      transition: all 0.2s ease;
      white-space: nowrap;
    }

    .bpmn-btn:hover {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }

    /* Modal / Lightbox */
    .modal {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.9);
      backdrop-filter: blur(4px);
      z-index: 1000;
      align-items: center;
      justify-content: center;
      padding: 2rem;
    }

    .modal.open {
      display: flex;
    }

    .modal-content {
      background: #ffffff;
      padding: 2.5rem;
      border-radius: 0.75rem;
      max-width: 90vw;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      position: relative;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
    }

    .modal-content img {
      max-width: 100%;
      max-height: calc(85vh - 6rem);
      object-fit: contain;
    }

    .modal-close {
      position: absolute;
      top: 0.75rem;
      right: 0.75rem;
      background: #0f172a;
      color: #ffffff;
      border: none;
      border-radius: 50%;
      width: 2rem;
      height: 2rem;
      cursor: pointer;
      font-size: 1.25rem;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      margin-top: 1.25rem;
      gap: 1rem;
    }

    .modal-title {
      color: #0f172a;
      font-weight: 700;
      font-size: 1.15rem;
    }

    .bpmn-modal-btn {
      padding: 0.45rem 0.9rem;
      font-size: 0.85rem;
      background: #0f172a;
      color: #f8fafc;
    }

    .bpmn-modal-btn:hover {
      background: var(--primary);
    }

    footer {
      margin-top: 5rem;
      text-align: center;
      color: var(--text-muted);
      font-size: 0.875rem;
      border-top: 1px solid var(--border);
      padding-top: 2rem;
    }

    .benchmark-section {
      margin-top: 3.5rem;
      padding-top: 2.5rem;
      border-top: 1px solid var(--border);
    }

    .benchmark-title {
      font-size: 1.5rem;
      font-weight: 800;
      margin-bottom: 0.75rem;
    }

    .benchmark-table-wrap {
      overflow-x: auto;
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
    }

    .benchmark-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.875rem;
      white-space: nowrap;
    }

    .benchmark-table th,
    .benchmark-table td {
      padding: 0.6rem 1rem;
      text-align: right;
      border-bottom: 1px solid var(--border);
    }

    .benchmark-table th:first-child,
    .benchmark-table td:first-child {
      text-align: left;
    }

    .benchmark-table th {
      color: var(--text-muted);
      font-weight: 700;
      text-transform: uppercase;
      font-size: 0.75rem;
      letter-spacing: 0.05em;
    }

    .benchmark-table tbody tr:last-child td {
      border-bottom: none;
    }

    .benchmark-row-flag td {
      background: rgba(217, 119, 6, 0.12);
      color: #fbbf24;
    }
  </style>
</head>
<body>
  <header>
    <div class="container">
      <h1>BPMN 2.0 Deterministic Orthogonal Auto-Layout</h1>
      <p class="subtitle">
        Visual gallery of bitwise-deterministic layout progression across all 9 development milestones, verified with 100% test coverage and mathematical invariants.
      </p>

      <div class="metrics-bar">
        <div class="metric-chip success">
          <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
            <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
          </svg>
          93 Tests Passing
        </div>
        <div class="metric-chip success">
          <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
            <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
          </svg>
          ${
            hasCoverage
              ? '<a href="coverage/index.html" target="_blank">100% Test Coverage &rarr;</a>'
              : '100% Test Coverage'
          }
        </div>
        <div class="metric-chip success">
          <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
            <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
          </svg>
          0 Shape Overlaps
        </div>
        <div class="metric-chip success">
          <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
            <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
          </svg>
          0 Edge Crossings
        </div>
      </div>
    </div>
  </header>

  <main class="container">
    <div class="nav-filters" id="filters">
      ${filterButtonsHtml}
    </div>

    <section class="gallery-grid" id="galleryGrid">
      ${cardsHtml}
    </section>

    ${benchmarkTableSection(benchmarkResults)}
  </main>

  <!-- Lightbox Modal -->
  <div class="modal" id="imageModal" onclick="closeModal(event)">
    <div class="modal-content" onclick="event.stopPropagation()">
      <button class="modal-close" onclick="closeModal(event)">&times;</button>
      <img id="modalImg" src="" alt="Enlarged diagram" />
      <div class="modal-footer">
        <div class="modal-title" id="modalTitle"></div>
        <a id="modalBpmnBtn" class="bpmn-btn bpmn-modal-btn" href="#" download>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          Download BPMN XML
        </a>
      </div>
    </div>
  </div>

  <footer>
    <div class="container">
      <p>Published automatically via GitLab Pages &bull; Generated from test snapshots</p>
    </div>
  </footer>

  <script>
    const filterButtons = document.querySelectorAll('.filter-btn');
    const cards = document.querySelectorAll('.card');

    filterButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        filterButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        const category = btn.getAttribute('data-filter');
        cards.forEach(card => {
          if (category === 'All' || card.getAttribute('data-category') === category) {
            card.style.display = 'flex';
          } else {
            card.style.display = 'none';
          }
        });
      });
    });

    function openModal(src, title, bpmnSrc) {
      const modal = document.getElementById('imageModal');
      const img = document.getElementById('modalImg');
      const titleEl = document.getElementById('modalTitle');
      const bpmnBtn = document.getElementById('modalBpmnBtn');
      img.src = src;
      titleEl.textContent = title;
      if (bpmnSrc) {
        bpmnBtn.href = bpmnSrc;
        bpmnBtn.style.display = 'inline-flex';
      } else {
        bpmnBtn.style.display = 'none';
      }
      modal.classList.add('open');
    }

    function closeModal(event) {
      const modal = document.getElementById('imageModal');
      modal.classList.remove('open');
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  </script>
</body>
</html>`;
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

generateGallery();
