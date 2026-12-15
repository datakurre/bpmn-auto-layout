/**
 * Post-placement, pre-routing horizontal alignment passes.
 *
 * - `alignIntraProcessBranches`: Shifts non-parallel split gateways and their non-join
 *   subtrees rightward when an unrelated node occupies the vertical drop corridor to a join.
 * - `alignCollaborationPaths` & `alignVerticallyStackedPaths`: Iteratively aligns
 *   inter-pool message-flow endpoints horizontally across pools, then unifies pool widths.
 */
import type { AutoLayoutOptions, Bounds } from '../types';
import { isSubProcessType } from '../di-constants';
import { buildScopeGraph, getRefId, partitionScopeElements } from './subprocess-layout';
import { partitionArtifacts } from './artifact-layout';
import { findFeedbackEdges } from '../graph/cycle-removal';
import { boxesOverlap } from '../layout-metrics';
import { maxOf, minOf } from '../utils';

export interface CollaborationAlignmentContext {
  definitions: any;
  collaboration: any;
  allShapesMap: Map<string, Bounds>;
  allShapes: Array<{ element: any; bounds: Bounds; isExpanded?: boolean; labelBounds?: Bounds }>;
  allLanes?: Array<{ element: any; bounds: Bounds }>;
  allPools?: Array<{ element: any; bounds: Bounds }>;
}

export interface AlignableScopeResult {
  shapes: Array<{ element: any; bounds: Bounds; isExpanded?: boolean }>;
  minX: number;
  width: number;
}

export interface IntraProcessAlignmentContext {
  process: any;
  result: AlignableScopeResult;
  options?: AutoLayoutOptions;
}

interface MessagePair {
  srcId: string;
  tgtId: string;
  srcProc: any;
  tgtProc: any;
}

interface ProcessForwardInfo {
  process: any;
  forwardSuccessors: Map<string, string[]>;
  subProcessDescendants: Map<string, string[]>;
}

interface ShiftSubtreeContext {
  allShapesMap: Map<string, Bounds>;
  forwardSuccessors: Map<string, string[]>;
  subProcessDescendants: Map<string, string[]>;
}

interface PairShiftContext {
  allShapesMap: Map<string, Bounds>;
  procInfos: Map<string, ProcessForwardInfo>;
}

/**
 * Returns only the `bpmn:Process` roots referenced by `collaboration.participants`,
 * ignoring any unreferenced processes in `definitions.rootElements`.
 */
export function getCollaborationProcesses(definitions: any, collaboration: any): any[] {
  const participantProcIds = new Set<string>();
  for (const participant of collaboration.participants || []) {
    const procRef = getRefId(participant.processRef);
    if (procRef) {
      participantProcIds.add(procRef);
    }
  }
  return (definitions.rootElements || []).filter(
    (el: any) => el.$type === 'bpmn:Process' && participantProcIds.has(el.id)
  );
}

function mapProcessElements(elements: any[], process: any, map: Map<string, any>): void {
  for (const el of elements) {
    map.set(el.id, process);
    if (isSubProcessType(el.$type) && el.flowElements) {
      mapProcessElements(el.flowElements, process, map);
    }
  }
}

function buildNodeProcessMap(definitions: any, collaboration: any): Map<string, any> {
  const map = new Map<string, any>();
  const processes = getCollaborationProcesses(definitions, collaboration);
  for (const proc of processes) {
    if (proc.flowElements) {
      mapProcessElements(proc.flowElements, proc, map);
    }
  }
  return map;
}

function collectScopeShapeIds(scope: any, ids: Set<string>): void {
  for (const el of scope.flowElements || []) {
    ids.add(el.id);
    if (isSubProcessType(el.$type)) {
      collectScopeShapeIds(el, ids);
    }
  }
  for (const art of scope.artifacts || []) {
    ids.add(art.id);
  }
}

function collectAllBoundaryEvents(scope: any): any[] {
  const result: any[] = [];
  for (const el of scope.flowElements || []) {
    if (el.$type === 'bpmn:BoundaryEvent') {
      result.push(el);
    } else if (isSubProcessType(el.$type) && el.flowElements) {
      result.push(...collectAllBoundaryEvents(el));
    }
  }
  return result;
}

function buildProcessForwardInfo(process: any): ProcessForwardInfo {
  const { regularNodes, boundaryEvents, sequenceFlows, allArtifacts, allAssociations } =
    partitionScopeElements(process);
  const graph = buildScopeGraph(regularNodes, boundaryEvents, sequenceFlows);
  const feedbackEdges = findFeedbackEdges(graph);
  const forwardSuccessors = new Map<string, string[]>();
  for (const node of regularNodes) {
    forwardSuccessors.set(node.id, []);
  }
  for (const be of boundaryEvents) {
    forwardSuccessors.set(be.id, []);
  }

  for (const flow of sequenceFlows) {
    if (feedbackEdges.has(flow.id)) {
      continue;
    }
    const srcId = getRefId(flow.sourceRef);
    const tgtId = getRefId(flow.targetRef);
    if (!srcId || !tgtId) {
      continue;
    }
    forwardSuccessors.get(srcId)?.push(tgtId);
  }

  const allBoundaryEvents = collectAllBoundaryEvents(process);
  for (const be of allBoundaryEvents) {
    const hostId = getRefId(be.attachedToRef);
    if (hostId) {
      const list = forwardSuccessors.get(hostId) || [];
      list.push(be.id);
      forwardSuccessors.set(hostId, list);
    }
  }

  const regularNodeIds = new Set<string>(regularNodes.map((n: any) => n.id));
  const { connected } = partitionArtifacts(allArtifacts, allAssociations, regularNodeIds);
  for (const { artifact, hostId } of connected) {
    forwardSuccessors.get(hostId)!.push(artifact.id);
  }

  const subProcessDescendants = new Map<string, string[]>();
  for (const node of regularNodes) {
    if (isSubProcessType(node.$type)) {
      const descIds = new Set<string>();
      collectScopeShapeIds(node, descIds);
      subProcessDescendants.set(node.id, Array.from(descIds));
    }
  }

  return { process, forwardSuccessors, subProcessDescendants };
}

function collectReachableNodes(
  startId: string,
  forwardSuccessors: Map<string, string[]>
): Set<string> {
  const reachable = new Set<string>();
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    reachable.add(current);
    const succs = forwardSuccessors.get(current) || [];
    for (const succ of succs) {
      if (!reachable.has(succ)) {
        reachable.add(succ);
        queue.push(succ);
      }
    }
  }
  return reachable;
}

function shiftSubtreeNodes(startId: string, deltaX: number, ctx: ShiftSubtreeContext): void {
  const reachable = collectReachableNodes(startId, ctx.forwardSuccessors);
  const shiftedShapeIds = new Set<string>();

  for (const id of reachable) {
    shiftedShapeIds.add(id);
    const desc = ctx.subProcessDescendants.get(id);
    if (desc) {
      for (const sId of desc) {
        shiftedShapeIds.add(sId);
      }
    }
  }

  for (const id of shiftedShapeIds) {
    const b = ctx.allShapesMap.get(id);
    if (b) {
      b.x += deltaX;
    }
  }
}

function collectInterPoolMessagePairs(
  messageFlows: any[],
  nodeToProcess: Map<string, any>
): MessagePair[] {
  const pairs: MessagePair[] = [];
  for (const mf of messageFlows) {
    const srcId = getRefId(mf.sourceRef);
    const tgtId = getRefId(mf.targetRef);
    if (!srcId || !tgtId) {
      continue;
    }
    const srcProc = nodeToProcess.get(srcId);
    const tgtProc = nodeToProcess.get(tgtId);
    if (srcProc && tgtProc && srcProc !== tgtProc) {
      pairs.push({ srcId, tgtId, srcProc, tgtProc });
    }
  }
  return pairs;
}

function findElementInScope(scope: any, id: string): any {
  for (const el of scope.flowElements || []) {
    if (el.id === id) {
      return el;
    }
    if (isSubProcessType(el.$type)) {
      const found = findElementInScope(el, id);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

function getEffectiveShiftRoot(nodeId: string, process: any): string {
  const el = findElementInScope(process, nodeId);
  if (el?.$type === 'bpmn:BoundaryEvent' || el?.attachedToRef) {
    const hostId = getRefId(el.attachedToRef);
    if (hostId) {
      return hostId;
    }
  }
  return nodeId;
}

function applyPairShift(pair: MessagePair, ctx: PairShiftContext): boolean {
  const srcBounds = ctx.allShapesMap.get(pair.srcId);
  const tgtBounds = ctx.allShapesMap.get(pair.tgtId);
  if (!srcBounds || !tgtBounds) {
    return false;
  }
  const srcCenter = Math.round(srcBounds.x + srcBounds.width / 2);
  const tgtCenter = Math.round(tgtBounds.x + tgtBounds.width / 2);
  if (srcCenter === tgtCenter) {
    return false;
  }

  if (srcCenter > tgtCenter) {
    const delta = srcCenter - tgtCenter;
    const tgtInfo = ctx.procInfos.get(pair.tgtProc.id)!;
    const shiftRoot = getEffectiveShiftRoot(pair.tgtId, pair.tgtProc);
    shiftSubtreeNodes(shiftRoot, delta, {
      allShapesMap: ctx.allShapesMap,
      forwardSuccessors: tgtInfo.forwardSuccessors,
      subProcessDescendants: tgtInfo.subProcessDescendants,
    });
    return true;
  }

  const delta = tgtCenter - srcCenter;
  const srcInfo = ctx.procInfos.get(pair.srcProc.id)!;
  const shiftRoot = getEffectiveShiftRoot(pair.srcId, pair.srcProc);
  shiftSubtreeNodes(shiftRoot, delta, {
    allShapesMap: ctx.allShapesMap,
    forwardSuccessors: srcInfo.forwardSuccessors,
    subProcessDescendants: srcInfo.subProcessDescendants,
  });
  return true;
}

/**
 * Iteratively aligns inter-pool message-flow source/target pairs vertically by shifting the
 * upstream-lagging endpoint and its forward subtree rightward (up to 10 passes), then
 * unifies pool widths via `unifyCollaborationPoolWidths`.
 */
export function alignCollaborationPaths(opts: CollaborationAlignmentContext): void {
  const { definitions, collaboration } = opts;
  const messageFlows = collaboration?.messageFlows || [];
  if (messageFlows.length === 0) {
    unifyCollaborationPoolWidths(opts);
    return;
  }

  const nodeToProcess = buildNodeProcessMap(definitions, collaboration);
  const pairs = collectInterPoolMessagePairs(messageFlows, nodeToProcess);
  if (pairs.length === 0) {
    unifyCollaborationPoolWidths(opts);
    return;
  }

  const procInfos = new Map<string, ProcessForwardInfo>();
  const processes = getCollaborationProcesses(definitions, collaboration);
  for (const p of processes) {
    procInfos.set(p.id, buildProcessForwardInfo(p));
  }

  const pairCtx: PairShiftContext = {
    allShapesMap: opts.allShapesMap,
    procInfos,
  };

  const MAX_PASSES = 10;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let shifted = false;
    for (const pair of pairs) {
      if (applyPairShift(pair, pairCtx)) {
        shifted = true;
      }
    }
    if (!shifted) {
      break;
    }
  }

  unifyCollaborationPoolWidths(opts);
}

/**
 * Expands all pools in a collaboration to the same width (the maximum of existing pool
 * widths and shifted rightmost shape extents + 60px margin) and updates enclosed lanes.
 */
export function unifyCollaborationPoolWidths(opts: CollaborationAlignmentContext): void {
  if (!opts.allPools || opts.allPools.length <= 1) {
    return;
  }

  let unifiedWidth = maxOf(opts.allPools.map((p) => p.bounds.width));
  for (const pool of opts.allPools) {
    const poolShapes = opts.allShapes.filter(
      (s) =>
        s.bounds.x >= pool.bounds.x &&
        s.bounds.y >= pool.bounds.y &&
        s.bounds.y + s.bounds.height <= pool.bounds.y + pool.bounds.height
    );
    if (poolShapes.length > 0) {
      const maxShapeRight = maxOf(poolShapes.map((s) => s.bounds.x + s.bounds.width));
      unifiedWidth = Math.max(unifiedWidth, maxShapeRight - pool.bounds.x + 60);
    }
  }

  for (const pool of opts.allPools) {
    pool.bounds.width = unifiedWidth;
    opts.allShapesMap.set(pool.element.id, pool.bounds);
  }

  if (opts.allLanes) {
    for (const lane of opts.allLanes) {
      const pool = opts.allPools.find(
        (p) => lane.bounds.y >= p.bounds.y && lane.bounds.y < p.bounds.y + p.bounds.height
      );
      if (pool) {
        lane.bounds.width = pool.bounds.width - (lane.bounds.x - pool.bounds.x);
        opts.allShapesMap.set(lane.element.id, lane.bounds);
      }
    }
  }
}

interface GatewayObstacleCandidate {
  candidateGateway: any;
  joinGateway: any;
  obstacleNode: any;
  nonJoinNodes: any[];
  targetX: number;
  deltaX: number;
}

interface CorridorCheckContext {
  gCenterX: number;
  yRange: { top: number; bottom: number };
  boundsMap: Map<string, Bounds>;
}

function findCorridorObstacle(nodes: any[], ctx: CorridorCheckContext): any | undefined {
  return nodes.find((n) => {
    const b = ctx.boundsMap.get(n.id);
    return (
      b &&
      b.y >= ctx.yRange.top &&
      b.y + b.height <= ctx.yRange.bottom + 40 &&
      ctx.gCenterX >= b.x &&
      ctx.gCenterX <= b.x + b.width
    );
  });
}

interface NonJoinContext {
  sequenceFlows: any[];
  joinId: string;
  nodeMap: Map<string, any>;
}

function collectNonJoinSubtree(nonJoinFlows: any[], ctx: NonJoinContext): any[] {
  const result: any[] = [];
  const visited = new Set<string>();
  const queue: string[] = [];

  for (const f of nonJoinFlows) {
    const id = getRefId(f.targetRef);
    if (id && id !== ctx.joinId && !visited.has(id)) {
      visited.add(id);
      queue.push(id);
    }
  }

  while (queue.length > 0) {
    const curId = queue.shift()!;
    const node = ctx.nodeMap.get(curId);
    if (node) {
      result.push(node);
    }
    const out = ctx.sequenceFlows.filter((f) => getRefId(f.sourceRef) === curId);
    for (const f of out) {
      const tgtId = getRefId(f.targetRef);
      if (tgtId && !visited.has(tgtId) && tgtId !== ctx.joinId) {
        visited.add(tgtId);
        queue.push(tgtId);
      }
    }
  }
  return result;
}

function findNextColumnNodeX(
  regularNodes: any[],
  range: { minX: number; maxX: number },
  boundsMap: Map<string, Bounds>
): number | undefined {
  let targetX: number | undefined;
  for (const n of regularNodes) {
    const b = boundsMap.get(n.id);
    if (b && b.x >= range.minX && b.x < range.maxX) {
      if (targetX === undefined || b.x < targetX) {
        targetX = b.x;
      }
    }
  }
  return targetX;
}

function buildForwardSuccessorsMap(sequenceFlows: any[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const flow of sequenceFlows) {
    const srcId = getRefId(flow.sourceRef);
    const tgtId = getRefId(flow.targetRef);
    if (srcId && tgtId) {
      const list = map.get(srcId) || [];
      list.push(tgtId);
      map.set(srcId, list);
    }
  }
  return map;
}

function findGatewayJoinFlow(
  outgoing: any[],
  gBounds: Bounds,
  ctx: { sequenceFlows: any[]; boundsMap: Map<string, Bounds> }
): any | undefined {
  return outgoing.find((f) => {
    const tgtId = getRefId(f.targetRef);
    if (!tgtId) {
      return false;
    }
    const tgtBounds = ctx.boundsMap.get(tgtId);
    const incCount = ctx.sequenceFlows.filter((sf) => getRefId(sf.targetRef) === tgtId).length;
    return tgtBounds && tgtBounds.y > gBounds.y && incCount >= 2;
  });
}

interface GatewayCandidateContext {
  regularNodes: any[];
  sequenceFlows: any[];
  boundsMap: Map<string, Bounds>;
  nodeMap: Map<string, any>;
  forwardSuccessors: Map<string, string[]>;
}

function hasRowShiftBlocker(
  gBounds: Bounds,
  targetX: number,
  ctx: { unshiftedNodes: any[]; boundsMap: Map<string, Bounds> }
): boolean {
  const bandTop = gBounds.y;
  const bandBottom = gBounds.y + gBounds.height;
  const minRightX = gBounds.x + gBounds.width;
  const maxRightX = targetX + gBounds.width;
  return ctx.unshiftedNodes.some((n) => {
    const b = ctx.boundsMap.get(n.id);
    return (
      b &&
      b.y < bandBottom &&
      b.y + b.height > bandTop &&
      b.x + b.width > minRightX &&
      b.x < maxRightX
    );
  });
}

function resolveGatewayShiftTarget(
  params: {
    node: any;
    joinId: string;
    gBounds: Bounds;
    jBounds: Bounds;
    obsBounds: Bounds;
    otherNodes: any[];
    nonJoinNodes: any[];
  },
  ctx: GatewayCandidateContext
): { targetX: number; deltaX: number } | undefined {
  const { node, joinId, gBounds, jBounds, obsBounds, otherNodes, nonJoinNodes } = params;
  const shiftIds = new Set<string>([node.id, ...nonJoinNodes.map((n) => n.id)]);
  const unshiftedNodes = ctx.regularNodes.filter((n) => !shiftIds.has(n.id));

  const joinCenterX = Math.round(jBounds.x + jBounds.width / 2);
  const joinAlignedX = Math.round(joinCenterX - gBounds.width / 2);
  if (joinAlignedX > gBounds.x) {
    const joinCorridorObstacle = findCorridorObstacle(otherNodes, {
      gCenterX: joinCenterX,
      yRange: { top: gBounds.y + gBounds.height, bottom: jBounds.y },
      boundsMap: ctx.boundsMap,
    });
    const joinDeltaX = joinAlignedX - gBounds.x;
    if (
      !joinCorridorObstacle &&
      !hasRowShiftBlocker(gBounds, joinAlignedX, { unshiftedNodes, boundsMap: ctx.boundsMap }) &&
      !doesShiftCauseOverlap({ candidateGateway: node, deltaX: joinDeltaX, nonJoinNodes }, ctx)
    ) {
      return { targetX: joinAlignedX, deltaX: joinDeltaX };
    }
  }

  const reachable = collectReachableNodes(node.id, ctx.forwardSuccessors);
  const parallelNodes = ctx.regularNodes.filter((n) => !reachable.has(n.id) && n.id !== joinId);
  const targetX = findNextColumnNodeX(
    parallelNodes,
    { minX: obsBounds.x + obsBounds.width, maxX: jBounds.x },
    ctx.boundsMap
  );
  if (targetX === undefined || targetX <= gBounds.x) {
    return undefined;
  }

  const deltaX = targetX - gBounds.x;
  if (gBounds.x + deltaX + gBounds.width + 60 > jBounds.x) {
    return undefined;
  }

  if (doesShiftCauseOverlap({ candidateGateway: node, deltaX, nonJoinNodes }, ctx)) {
    return undefined;
  }

  return { targetX, deltaX };
}

function evaluateGatewayCandidate(
  node: any,
  ctx: GatewayCandidateContext
): GatewayObstacleCandidate | undefined {
  if (!node.$type?.endsWith('Gateway') || node.$type?.includes('Parallel')) {
    return undefined;
  }
  const outgoing = ctx.sequenceFlows.filter((f) => getRefId(f.sourceRef) === node.id);
  if (outgoing.length < 2) {
    return undefined;
  }
  const gBounds = ctx.boundsMap.get(node.id)!;
  const joinFlow = findGatewayJoinFlow(outgoing, gBounds, ctx);
  if (!joinFlow) {
    return undefined;
  }

  const joinId = getRefId(joinFlow.targetRef)!;
  const jBounds = ctx.boundsMap.get(joinId)!;
  const gCenterX = Math.round(gBounds.x + gBounds.width / 2);
  const otherNodes = ctx.regularNodes.filter((n) => n.id !== node.id && n.id !== joinId);
  const obstacle = findCorridorObstacle(otherNodes, {
    gCenterX,
    yRange: { top: gBounds.y + gBounds.height, bottom: jBounds.y },
    boundsMap: ctx.boundsMap,
  });
  if (!obstacle) {
    return undefined;
  }

  const obsBounds = ctx.boundsMap.get(obstacle.id)!;
  const nonJoinFlows = outgoing.filter((f) => f !== joinFlow);
  const nonJoinNodes = collectNonJoinSubtree(nonJoinFlows, {
    sequenceFlows: ctx.sequenceFlows,
    joinId,
    nodeMap: ctx.nodeMap,
  });

  const shift = resolveGatewayShiftTarget(
    { node, joinId, gBounds, jBounds, obsBounds, otherNodes, nonJoinNodes },
    ctx
  );
  if (!shift) {
    return undefined;
  }

  return {
    candidateGateway: node,
    joinGateway: ctx.nodeMap.get(joinId)!,
    obstacleNode: obstacle,
    nonJoinNodes,
    targetX: shift.targetX,
    deltaX: shift.deltaX,
  };
}

interface CandidateShiftSpec {
  candidateGateway: any;
  deltaX: number;
  nonJoinNodes: any[];
}

function doesShiftCauseOverlap(shift: CandidateShiftSpec, ctx: GatewayCandidateContext): boolean {
  const shiftNodes = [shift.candidateGateway, ...shift.nonJoinNodes];
  const shiftIds = new Set(shiftNodes.map((n) => n.id));
  const unshiftedBounds = ctx.regularNodes
    .filter((other) => !shiftIds.has(other.id))
    .map((other) => ctx.boundsMap.get(other.id))
    .filter((b): b is Bounds => Boolean(b));

  return shiftNodes.some((n) => {
    const orig = ctx.boundsMap.get(n.id);
    if (!orig) {
      return false;
    }
    const shiftedBounds: Bounds = {
      x: orig.x + shift.deltaX,
      y: orig.y,
      width: orig.width,
      height: orig.height,
    };
    return unshiftedBounds.some((other) => boxesOverlap(shiftedBounds, other));
  });
}

function findCandidateObstacle(
  process: any,
  boundsMap: Map<string, Bounds>
): GatewayObstacleCandidate | undefined {
  const { regularNodes, sequenceFlows } = partitionScopeElements(process);
  const nodeMap = new Map<string, any>(regularNodes.map((n) => [n.id, n]));
  const forwardSuccessors = buildForwardSuccessorsMap(sequenceFlows);

  const ctx: GatewayCandidateContext = {
    regularNodes,
    sequenceFlows,
    boundsMap,
    nodeMap,
    forwardSuccessors,
  };

  for (const node of regularNodes) {
    const candidate = evaluateGatewayCandidate(node, ctx);
    if (candidate) {
      return candidate;
    }
  }

  return undefined;
}

/**
 * Resolves intra-process vertical corridor collisions by shifting a non-parallel split
 * gateway and its non-join subtree rightward to the next parallel column when shifting
 * causes no overlaps.
 */
export function alignIntraProcessBranches(ctx: IntraProcessAlignmentContext): boolean {
  const { process, result } = ctx;
  const boundsMap = new Map<string, Bounds>(result.shapes.map((s) => [s.element.id, s.bounds]));
  const candidate = findCandidateObstacle(process, boundsMap);
  if (!candidate) {
    return false;
  }

  const nodesToShift = [candidate.candidateGateway, ...candidate.nonJoinNodes];
  const nodesToShiftIds = new Set<string>(nodesToShift.map((n) => n.id));
  const { regularNodes, boundaryEvents, allArtifacts, allAssociations } =
    partitionScopeElements(process);
  const boundaryEventsToShift = boundaryEvents.filter((be: any) => {
    const hostId = getRefId(be.attachedToRef);
    return Boolean(hostId && nodesToShiftIds.has(hostId));
  });
  const regularNodeIds = new Set<string>(regularNodes.map((n: any) => n.id));
  const { connected } = partitionArtifacts(allArtifacts, allAssociations, regularNodeIds);
  const connectedArtifactsToShift = connected
    .filter((c) => nodesToShiftIds.has(c.hostId))
    .map((c) => c.artifact);

  const shapeIdsToShift = new Set<string>();
  for (const n of [...nodesToShift, ...boundaryEventsToShift, ...connectedArtifactsToShift]) {
    shapeIdsToShift.add(n.id);
    if (isSubProcessType(n.$type)) {
      collectScopeShapeIds(n, shapeIdsToShift);
    }
  }
  for (const id of shapeIdsToShift) {
    const b = boundsMap.get(id);
    if (b) {
      b.x += candidate.deltaX;
    }
  }

  // Node/shape movement only: no edges exist yet at this point. Routing
  // happens once, after every alignment pass has finished moving nodes (see
  // LayoutEngine.layoutSingleProcesses and layoutCollaboration).
  let maxRight = 0;
  for (const s of result.shapes) {
    maxRight = Math.max(maxRight, s.bounds.x + s.bounds.width);
  }
  result.width = maxRight - result.minX;

  return true;
}

/**
 * Runs `alignIntraProcessBranches` on every participant process in a collaboration,
 * followed by cross-pool `alignCollaborationPaths`.
 */
export function alignVerticallyStackedPaths(opts: CollaborationAlignmentContext): void {
  const { definitions, collaboration } = opts;
  const participants = collaboration?.participants || [];

  for (const part of participants) {
    const procRef = part.processRef?.id || part.processRef;
    const process = (definitions.rootElements || []).find((el: any) => el.id === procRef);
    if (process) {
      const scopeShapeIds = new Set<string>();
      collectScopeShapeIds(process, scopeShapeIds);
      const partShapes = opts.allShapes.filter((s) => scopeShapeIds.has(s.element.id));
      const fakeResult: AlignableScopeResult = {
        width: 0,
        minX: minOf(
          partShapes.map((s) => s.bounds.x),
          100
        ),
        shapes: partShapes,
      };
      alignIntraProcessBranches({ process, result: fakeResult });
    }
  }

  alignCollaborationPaths(opts);
}
