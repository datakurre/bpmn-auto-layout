/**
 * Swimlane (pool/lane) vertical divider sizing and inter-pool message-flow routing.
 *
 * `layoutProcessLanes` computes horizontal lane bands from node Y extents, intra-lane and
 * feedback edge waypoints, and rotated header label lengths (`computeHeaderLabelLength`).
 * `routeMessageFlow` routes orthogonal inter-pool edges, preferring straight vertical runs
 * inside horizontal overlaps or stepping around obstructing shapes via the inter-pool gap.
 */
import type { Bounds, Point } from '../types';
import { LANE_MIN_HEIGHT } from '../di-constants';
import { verticalSegmentHitsBox } from '../graph/obstacles';
import { computeHeaderLabelLength } from '../graph/text-fit';
import { collectScopeAssociations, isArtifact, partitionArtifacts } from './artifact-layout';

const INNER_LANE_PADDING = 20;
const OUTER_LANE_PADDING = 25;

export interface LaneLayoutResult {
  lanes: Array<{ element: any; bounds: Bounds }>;
  totalHeight: number;
  shifted?: boolean;
}

export interface LaneLayoutOptions {
  startX: number;
  startY: number;
  totalWidth: number;
  /** Height the pool needs for its own header label; the last lane grows to reach it. */
  minTotalHeight?: number;
  edges?: Array<{ element: any; waypoints: Point[]; isFeedback?: boolean }>;
}

function assignDescendantLanes(el: any, laneId: string, nodeToLane: Map<string, string>): void {
  if (!Array.isArray(el?.flowElements)) {
    return;
  }
  for (const child of el.flowElements) {
    nodeToLane.set(child.id, laneId);
    assignDescendantLanes(child, laneId, nodeToLane);
  }
}

function assignArtifactLanes(
  process: any,
  elementById: Map<string, any>,
  ctx: { nodeToLane: Map<string, string>; fallbackLaneId: string }
): void {
  const { nodeToLane, fallbackLaneId } = ctx;
  const elements = Array.from(elementById.values());
  const artifacts = elements.filter((el) => isArtifact(el) && !nodeToLane.has(el.id));
  if (artifacts.length === 0) {
    return;
  }
  const associations = collectScopeAssociations(process, elements);
  const { connected, unconnected } = partitionArtifacts(
    artifacts,
    associations,
    new Set(nodeToLane.keys())
  );
  for (const { artifact, hostId } of connected) {
    nodeToLane.set(artifact.id, nodeToLane.get(hostId)!);
  }
  for (const artifact of unconnected) {
    nodeToLane.set(artifact.id, fallbackLaneId);
  }
}

function buildNodeToLaneMap(
  rawLanes: any[],
  shapes: Array<{ element: any; bounds: Bounds }>,
  process: any
): Map<string, string> {
  const nodeToLane = new Map<string, string>();
  const elementById = new Map<string, any>(shapes.map((s) => [s.element.id, s.element]));

  for (const lane of rawLanes) {
    const refs = lane.flowNodeRef || [];
    for (const ref of refs) {
      const refId = ref.id || ref;
      nodeToLane.set(refId, lane.id);
      const targetEl = typeof ref === 'string' ? elementById.get(refId) : ref;
      assignDescendantLanes(targetEl, lane.id, nodeToLane);
    }
  }

  for (const s of shapes) {
    if (s.element?.$type === 'bpmn:BoundaryEvent' && !nodeToLane.has(s.element.id)) {
      const hostId = s.element.attachedToRef?.id || s.element.attachedToRef;
      const hostLane = nodeToLane.get(hostId);
      if (hostLane) {
        nodeToLane.set(s.element.id, hostLane);
      }
    }
  }

  assignArtifactLanes(process, elementById, {
    nodeToLane,
    fallbackLaneId: rawLanes[rawLanes.length - 1].id,
  });

  return nodeToLane;
}

/**
 * Computes lane bounds for `process` stacked top-to-bottom from `options.startY`,
 * accounting for enclosed shape extents, intra-lane/feedback waypoints, `LANE_MIN_HEIGHT`,
 * rotated lane header label lengths, and `options.minTotalHeight`. Pushes subsequent
 * lanes down when a preceding lane grows past their top padding, and vertically centers
 * content inside lanes expanded by minimum height.
 */
export function layoutProcessLanes(
  process: any,
  shapes: Array<{ element: any; bounds: Bounds }>,
  options: LaneLayoutOptions
): LaneLayoutResult {
  const laneSets = process.laneSets || [];
  if (laneSets.length === 0 || !laneSets[0].lanes || laneSets[0].lanes.length === 0) {
    return { lanes: [], totalHeight: 0 };
  }

  const rawLanes = laneSets[0].lanes;
  const nodeToLane = buildNodeToLaneMap(rawLanes, shapes, process);

  const extents = rawLanes.map((lane: any) => {
    const laneElements = shapes.filter((s) => nodeToLane.get(s.element.id) === lane.id);
    const laneNodeIds = new Set(laneElements.map((s) => s.element.id));
    return computeSingleLaneExtent(laneElements, laneNodeIds, options.edges);
  });

  const laneMinHeights = rawLanes.map((lane: any) =>
    Math.max(LANE_MIN_HEIGHT, computeHeaderLabelLength(lane.name))
  );
  const bands = computeLaneBands(extents, {
    startY: options.startY,
    minHeights: laneMinHeights,
    minTotalHeight: options.minTotalHeight ?? 0,
  });

  let shifted = false;
  const laneResults: Array<{ element: any; bounds: Bounds }> = [];
  for (let i = 0; i < rawLanes.length; i++) {
    const band = bands[i];
    laneResults.push({
      element: rawLanes[i],
      bounds: {
        x: options.startX,
        y: band.y,
        width: options.totalWidth,
        height: band.height,
      },
    });
    if (extents[i].hasContent) {
      const pads = {
        minTop: i === 0 ? OUTER_LANE_PADDING : INNER_LANE_PADDING,
        minBot: i === rawLanes.length - 1 ? OUTER_LANE_PADDING : INNER_LANE_PADDING,
      };
      const deltaY = computeLaneFinalShift(band, extents[i], pads);
      if (deltaY !== 0) {
        shifted = true;
        shiftLaneShapes(shapes, nodeToLane, { laneId: rawLanes[i].id, deltaY });
      }
    }
  }

  const lastBand = bands[bands.length - 1];
  return {
    lanes: laneResults,
    totalHeight: lastBand.y + lastBand.height - options.startY,
    shifted,
  };
}

function shiftLaneShapes(
  shapes: Array<{ element: any; bounds: Bounds }>,
  nodeToLane: Map<string, string>,
  shift: { laneId: string; deltaY: number }
): void {
  for (const s of shapes) {
    if (nodeToLane.get(s.element.id) === shift.laneId) {
      s.bounds.y += shift.deltaY;
    }
  }
}

interface LaneContentExtent {
  hasContent: boolean;
  minY: number;
  intraMinY: number;
  maxY: number;
}

function computeSingleLaneExtent(
  laneElements: Array<{ bounds: Bounds }>,
  laneNodeIds: Set<string>,
  edges: Array<{ element: any; waypoints: Point[]; isFeedback?: boolean }> | undefined
): LaneContentExtent {
  if (laneElements.length === 0) {
    return { hasContent: false, minY: Infinity, intraMinY: Infinity, maxY: -Infinity };
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const el of laneElements) {
    minY = Math.min(minY, el.bounds.y);
    maxY = Math.max(maxY, el.bounds.y + el.bounds.height);
  }
  let intraMinY = minY;

  for (const e of edges ?? []) {
    const srcId = e.element.sourceRef?.id || e.element.sourceRef;
    const tgtId = e.element.targetRef?.id || e.element.targetRef;
    const isIntraLane = laneNodeIds.has(srcId) && laneNodeIds.has(tgtId);
    const isFeedbackFromLane = Boolean(e.isFeedback) && laneNodeIds.has(srcId);
    if (!isIntraLane && !isFeedbackFromLane) {
      continue;
    }
    for (const wp of e.waypoints) {
      minY = Math.min(minY, wp.y);
      maxY = Math.max(maxY, wp.y);
      if (isIntraLane) {
        intraMinY = Math.min(intraMinY, wp.y);
      }
    }
  }

  return { hasContent: true, minY, intraMinY, maxY };
}

interface LaneBand {
  y: number;
  height: number;
  shiftY: number;
  expandedByMinHeight: boolean;
}

interface LaneBandsSpec {
  startY: number;
  minHeights: number[];
  minTotalHeight: number;
}

interface SingleDividerSpec {
  prevY: number;
  minHeight: number;
  minBotPad: number;
  cumShift: number;
  curr: LaneContentExtent;
  next?: LaneContentExtent;
}

function computeSingleDividerY(spec: SingleDividerSpec): number {
  let minBottom = spec.prevY + spec.minHeight;
  if (spec.curr.hasContent) {
    minBottom = Math.max(minBottom, spec.curr.maxY + spec.cumShift + spec.minBotPad);
  }

  if (!spec.next || !spec.curr.hasContent || !spec.next.hasContent) {
    return minBottom;
  }

  const shiftedCurrMax = spec.curr.maxY + spec.cumShift;
  const shiftedNextMin = spec.next.minY + spec.cumShift;
  const idealMid = Math.round((shiftedCurrMax + shiftedNextMin) / 2);
  let dividerY = Math.max(minBottom, idealMid);
  const maxDivider = shiftedNextMin - INNER_LANE_PADDING;
  if (maxDivider >= minBottom) {
    dividerY = Math.min(dividerY, maxDivider);
  }
  return dividerY;
}

function computeLaneBands(extents: LaneContentExtent[], spec: LaneBandsSpec): LaneBand[] {
  const n = extents.length;
  const bands: LaneBand[] = [];
  let prevY = spec.startY;
  let cumShift = 0;

  for (let i = 0; i < n; i++) {
    const curr = extents[i];
    const isLast = i === n - 1;
    const minTopPad = i === 0 ? OUTER_LANE_PADDING : INNER_LANE_PADDING;
    const minBotPad = isLast ? OUTER_LANE_PADDING : INNER_LANE_PADDING;

    if (curr.hasContent && curr.intraMinY + cumShift < prevY + minTopPad) {
      cumShift = prevY + minTopPad - curr.intraMinY;
    }

    const rawBottom = computeSingleDividerY({
      prevY,
      minHeight: spec.minHeights[i],
      minBotPad,
      cumShift,
      curr,
      next: isLast ? undefined : extents[i + 1],
    });
    const bottomY = isLast ? Math.max(rawBottom, spec.startY + spec.minTotalHeight) : rawBottom;
    const requiredBottom = isLast
      ? Math.max(prevY + spec.minHeights[i], spec.startY + spec.minTotalHeight)
      : prevY + spec.minHeights[i];
    const expandedByMinHeight =
      curr.hasContent && requiredBottom > curr.maxY + cumShift + minBotPad;

    bands.push({
      y: prevY,
      height: bottomY - prevY,
      shiftY: cumShift,
      expandedByMinHeight,
    });
    prevY = bottomY;
  }

  return bands;
}

function computeLaneFinalShift(
  band: LaneBand,
  extent: LaneContentExtent,
  pads: { minTop: number; minBot: number }
): number {
  if (!band.expandedByMinHeight) {
    return band.shiftY;
  }
  const contentHeight = extent.maxY - extent.intraMinY;
  const idealMinY = band.y + Math.round((band.height - contentHeight) / 2);
  const minAllowed = band.y + pads.minTop;
  const maxAllowed = band.y + band.height - pads.minBot - contentHeight;
  const targetMinY = Math.max(minAllowed, Math.min(maxAllowed, idealMinY));
  return targetMinY - extent.intraMinY;
}

export interface MessageFlowRouteOptions {
  obstacles?: Bounds[];
  interPoolChannelY?: number;
  targetPortX?: number;
  sourcePortX?: number;
}

function getNonEnclosingObstacles(ignore: Bounds[], obstacles?: Bounds[]): Bounds[] {
  if (!obstacles) {
    return [];
  }
  return obstacles.filter((b) => {
    if (ignore.includes(b)) {
      return false;
    }
    return !ignore.some(
      (ig) =>
        ig.x >= b.x - 5 &&
        ig.x + ig.width <= b.x + b.width + 5 &&
        ig.y >= b.y - 5 &&
        ig.y + ig.height <= b.y + b.height + 5
    );
  });
}

export function isMessageCorridorBlocked(
  x: number,
  yRange: [number, number],
  ctx: { ignore: Bounds[]; obstacles?: Bounds[] }
): boolean {
  const [y1, y2] = yRange;
  const span = { start: y1, end: y2 };
  return getNonEnclosingObstacles(ctx.ignore, ctx.obstacles).some((b) =>
    verticalSegmentHitsBox(x, span, b)
  );
}

/** Keeps a straight message flow off the rounded corners of the shape it leaves/enters. */
const MESSAGE_PORT_EDGE_INSET = 10;

/**
 * An x at which a vertical message flow can leave `source` and enter `target`
 * without a jog, or undefined when the shapes don't overlap enough.
 *
 * A port fixed by the caller (a pool's spread port, or a target port spread
 * among several incoming flows) is kept when the other shape can meet it;
 * when both ports are fixed the caller already chose, so there's nothing to
 * slide. With neither fixed, use the point of the overlap nearest the
 * source's center.
 */
function findSharedStraightX(
  source: Bounds,
  target: Bounds,
  ports: { sourcePortX?: number; targetPortX?: number }
): number | undefined {
  const lo = Math.max(source.x, target.x) + MESSAGE_PORT_EDGE_INSET;
  const hi = Math.min(source.x + source.width, target.x + target.width) - MESSAGE_PORT_EDGE_INSET;
  if (lo > hi) {
    return undefined;
  }
  const { sourcePortX, targetPortX } = ports;
  if (sourcePortX !== undefined && targetPortX !== undefined) {
    return undefined;
  }
  const fixed = sourcePortX ?? targetPortX;
  if (fixed !== undefined) {
    return fixed >= lo && fixed <= hi ? fixed : undefined;
  }
  const sourceCenter = Math.round(source.x + source.width / 2);
  return Math.min(hi, Math.max(lo, sourceCenter));
}

interface BlockedCorridorContext {
  sourceBounds: Bounds;
  srcPort: Point;
  tgtPort: Point;
  midY: number;
  isAbove: boolean;
  ignore: Bounds[];
  opts: MessageFlowRouteOptions;
}

function computeBlockedSourceClearance(ctx: BlockedCorridorContext): number {
  const { srcPort, midY, isAbove, ignore, opts } = ctx;
  const blockers = getNonEnclosingObstacles(ignore, opts.obstacles);
  let clearance = Math.abs(midY - srcPort.y);
  for (const b of blockers) {
    if (srcPort.x <= b.x || srcPort.x >= b.x + b.width) {
      continue;
    }
    if (isAbove && b.y >= srcPort.y && b.y < midY) {
      clearance = Math.min(clearance, b.y - srcPort.y);
    } else if (!isAbove && b.y + b.height <= srcPort.y && b.y + b.height > midY) {
      clearance = Math.min(clearance, srcPort.y - (b.y + b.height));
    }
  }
  return clearance;
}

function routeBlockedSourceCorridor(ctx: BlockedCorridorContext): Point[] {
  const { sourceBounds, srcPort, tgtPort, midY, isAbove, ignore, opts } = ctx;

  if (opts.sourcePortX === undefined) {
    const edgeCandidates = [
      sourceBounds.x + sourceBounds.width - MESSAGE_PORT_EDGE_INSET,
      sourceBounds.x + MESSAGE_PORT_EDGE_INSET,
    ];
    for (const clearX of edgeCandidates) {
      if (
        !isMessageCorridorBlocked(clearX, [srcPort.y, midY], {
          ignore,
          obstacles: opts.obstacles,
        })
      ) {
        return [
          { x: clearX, y: srcPort.y },
          { x: clearX, y: midY },
          { x: tgtPort.x, y: midY },
          tgtPort,
        ];
      }
    }
  }

  const clearance = computeBlockedSourceClearance(ctx);
  const stubOffset = Math.min(15, Math.max(8, Math.floor(clearance / 2)));
  const exitY = isAbove ? srcPort.y + stubOffset : srcPort.y - stubOffset;

  const sortedObstacles = getNonEnclosingObstacles(ignore, opts.obstacles).sort(
    (a, b) => a.x - b.x
  );
  let stepX = sourceBounds.x + sourceBounds.width + 20;
  for (const b of sortedObstacles) {
    if (verticalSegmentHitsBox(stepX, { start: exitY, end: midY }, b)) {
      stepX = b.x + b.width + 20;
    }
  }

  return [
    srcPort,
    { x: srcPort.x, y: exitY },
    { x: stepX, y: exitY },
    { x: stepX, y: midY },
    { x: tgtPort.x, y: midY },
    tgtPort,
  ];
}

/**
 * Routes an orthogonal `bpmn:MessageFlow` between `sourceBounds` and `targetBounds`.
 * Prefers an unobstructed straight vertical segment within any shared horizontal overlap
 * (unless both ports are explicitly fixed), falling back to an inter-pool channel detour
 * that stays on the source's top/bottom port when the vertical corridor is blocked.
 */
export function routeMessageFlow(
  sourceBounds: Bounds,
  targetBounds: Bounds,
  options?: MessageFlowRouteOptions | Bounds[]
): Point[] {
  const opts: MessageFlowRouteOptions = Array.isArray(options)
    ? { obstacles: options }
    : (options ?? {});
  const ignore = [sourceBounds, targetBounds];

  const isAbove = sourceBounds.y + sourceBounds.height <= targetBounds.y;
  const srcY = isAbove ? sourceBounds.y + sourceBounds.height : sourceBounds.y;
  const tgtY = isAbove ? targetBounds.y : targetBounds.y + targetBounds.height;

  const srcX = opts.sourcePortX ?? Math.round(sourceBounds.x + sourceBounds.width / 2);
  const srcPort: Point = { x: srcX, y: srcY };
  const tgtX = opts.targetPortX ?? Math.round(targetBounds.x + targetBounds.width / 2);
  const tgtPort: Point = { x: tgtX, y: tgtY };

  // A message flow doesn't have to leave its source at the center: when the
  // two shapes overlap horizontally, run straight at an x inside both instead
  // of stepping sideways just to leave from the middle of the edge.
  const straightX = findSharedStraightX(sourceBounds, targetBounds, {
    sourcePortX: opts.sourcePortX,
    targetPortX: opts.targetPortX,
  });
  if (straightX !== undefined) {
    const blocked = isMessageCorridorBlocked(straightX, [srcY, tgtY], {
      ignore,
      obstacles: opts.obstacles,
    });
    if (!blocked) {
      return [
        { x: straightX, y: srcY },
        { x: straightX, y: tgtY },
      ];
    }
  }

  if (srcPort.x === tgtPort.x) {
    const blocked = isMessageCorridorBlocked(srcPort.x, [srcPort.y, tgtPort.y], {
      ignore,
      obstacles: opts.obstacles,
    });
    if (!blocked) {
      return [srcPort, tgtPort];
    }
  }

  const midY = opts.interPoolChannelY ?? Math.round((srcPort.y + tgtPort.y) / 2);
  const blocked = isMessageCorridorBlocked(srcPort.x, [srcPort.y, midY], {
    ignore,
    obstacles: opts.obstacles,
  });

  if (blocked) {
    return routeBlockedSourceCorridor({
      sourceBounds,
      srcPort,
      tgtPort,
      midY,
      isAbove,
      ignore,
      opts,
    });
  }

  return [srcPort, { x: srcPort.x, y: midY }, { x: tgtPort.x, y: midY }, tgtPort];
}
