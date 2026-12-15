/**
 * Port-aware orthogonal router for gateway fan-out and fan-in edges.
 *
 * Allocates at most one `top` and one `bottom` port when clear and unreserved by
 * feedback/merge flows, routes remaining forward flows through `right` (outgoing) or
 * `left` (incoming) with staggered `stepXOffset` values, and docks return-path flows
 * onto reversed `right` / `bottom` gateway ports.
 */
import type { Bounds, Point } from '../types';
import { maxOf, minOf } from '../utils';
import { routeOrthogonalEdge } from './orthogonal-router';
import {
  type AxisSpan,
  verticalSegmentHitsBox,
  isVerticalSpanBlocked,
  isHorizontalSpanBlocked,
} from './obstacles';

export interface GatewayFlowInfo {
  flow: any;
  targetBounds: Bounds;
  isFeedback?: boolean;
  targetPort?: 'top' | 'bottom' | 'left' | 'right';
  isReturnPathTarget?: boolean;
  feedbackBounds?: Bounds[];
}

export interface GatewayIncomingFlowInfo {
  flow: any;
  sourceBounds: Bounds;
  isFeedback?: boolean;
  targetPort?: 'top' | 'bottom' | 'left' | 'right';
  isReturnSource?: boolean;
  feedbackBounds?: Bounds[];
}

export interface GatewayRouteOptions {
  gatewayBounds: Bounds;
  allBounds?: Bounds[];
  hasIncomingFeedback?: boolean;
  usedPorts?: Set<'top' | 'bottom' | 'left' | 'right'>;
}

export interface GatewayIncomingRouteOptions {
  gatewayBounds: Bounds;
  allBounds?: Bounds[];
  hasIncomingFeedback?: boolean;
  usedPorts?: Set<'top' | 'bottom' | 'left' | 'right'>;
}

export type LinearSpan = AxisSpan;

interface CorridorEndpoints {
  vStart: number;
  vEnd: number;
  hStart: number;
  hEnd: number;
  hY: number;
  vX: number;
}

export function isVerticalCorridorClear(
  x: number,
  span: LinearSpan,
  obstacles?: Bounds[]
): boolean {
  return !isVerticalSpanBlocked(x, span, { obstacles });
}

export function isHorizontalCorridorClear(
  y: number,
  span: LinearSpan,
  obstacles?: Bounds[]
): boolean {
  return !isHorizontalSpanBlocked(y, span, { obstacles });
}

function checkDirectPortClear(endpoints: CorridorEndpoints, obstacles?: Bounds[]): boolean {
  const vClear = isVerticalCorridorClear(
    endpoints.vX,
    { start: endpoints.vStart, end: endpoints.vEnd },
    obstacles
  );
  if (!vClear) {
    return false;
  }
  return isHorizontalCorridorClear(
    endpoints.hY,
    { start: endpoints.hStart, end: endpoints.hEnd },
    obstacles
  );
}

function routeDirectTop(gw: Bounds, tgt: Bounds): Point[] {
  const exitX = Math.round(gw.x + gw.width / 2);
  const exitY = gw.y;
  const entryX = tgt.x;
  const entryY = Math.round(tgt.y + tgt.height / 2);
  return [
    { x: exitX, y: exitY },
    { x: exitX, y: entryY },
    { x: entryX, y: entryY },
  ];
}

interface SteppedExitContext {
  gapY: number;
  stepX: number;
}

function computeSteppedBottomExit(
  gw: Bounds,
  tgt: Bounds,
  obstacles?: Bounds[]
): SteppedExitContext | undefined {
  if (!obstacles || obstacles.length === 0) {
    return undefined;
  }
  const exitX = Math.round(gw.x + gw.width / 2);
  const exitY = gw.y + gw.height;
  const entryY = Math.round(tgt.y + tgt.height / 2);

  const blocker = obstacles.find(
    (b) => exitX > b.x && exitX < b.x + b.width && b.y < entryY && b.y + b.height > exitY
  );
  if (!blocker || blocker.y <= exitY + 20) {
    return undefined;
  }
  const gapY = Math.round((exitY + blocker.y) / 2);
  const stepX = Math.round((blocker.x + blocker.width + tgt.x) / 2);
  if (stepX <= blocker.x + blocker.width || stepX >= tgt.x) {
    return undefined;
  }
  const seg1Clear = isVerticalCorridorClear(exitX, { start: exitY, end: gapY }, obstacles);
  const seg2Clear = isHorizontalCorridorClear(gapY, { start: exitX, end: stepX }, obstacles);
  const seg3Clear = isVerticalCorridorClear(stepX, { start: gapY, end: entryY }, obstacles);
  const seg4Clear = isHorizontalCorridorClear(entryY, { start: stepX, end: tgt.x }, obstacles);
  if (seg1Clear && seg2Clear && seg3Clear && seg4Clear) {
    return { gapY, stepX };
  }
  return undefined;
}

function routeDirectBottom(gw: Bounds, tgt: Bounds, obstacles?: Bounds[]): Point[] {
  const exitX = Math.round(gw.x + gw.width / 2);
  const exitY = gw.y + gw.height;
  const entryX = tgt.x;
  const entryY = Math.round(tgt.y + tgt.height / 2);
  const stepped = computeSteppedBottomExit(gw, tgt, obstacles);
  if (stepped) {
    return [
      { x: exitX, y: exitY },
      { x: exitX, y: stepped.gapY },
      { x: stepped.stepX, y: stepped.gapY },
      { x: stepped.stepX, y: entryY },
      { x: entryX, y: entryY },
    ];
  }
  return [
    { x: exitX, y: exitY },
    { x: exitX, y: entryY },
    { x: entryX, y: entryY },
  ];
}

function routeGatewayToGatewayBottom(gw: Bounds, tgt: Bounds, obstacles: Bounds[]): Point[] {
  const exitX = Math.round(gw.x + gw.width / 2);
  const exitY = gw.y + gw.height;
  const entryX = Math.round(tgt.x + tgt.width / 2);
  const entryY = tgt.y + tgt.height;
  let channelY = Math.max(exitY, entryY);
  for (const b of obstacles) {
    if (Math.max(exitX, b.x) < Math.min(entryX, b.x + b.width)) {
      channelY = Math.max(channelY, b.y + b.height);
    }
  }
  channelY += 40;
  return [
    { x: exitX, y: exitY },
    { x: exitX, y: channelY },
    { x: entryX, y: channelY },
    { x: entryX, y: entryY },
  ];
}

interface DirectRightOptions {
  stepXOffset: number;
  collinearTgtX?: number;
  allBounds?: Bounds[];
  portOffsetY: number;
}

// Shared by any rightward, same-row (collinear) direct connection: if the
// straight line is blocked by an intervening shape (e.g. a chain of
// same-track nodes a bypass edge jumps over, or an unrelated branch that
// shares the row), detour below it. Because dummy-corridor routing is unwired,
// this is the avoidance a collinear edge relies on.
function routeCollinearWithDetour(exit: Point, entry: Point, obstacles: Bounds[]): Point[] {
  if (isHorizontalCorridorClear(exit.y, { start: exit.x, end: entry.x }, obstacles)) {
    return [exit, entry];
  }
  let channelY = exit.y;
  for (const b of obstacles) {
    if (Math.max(exit.x, b.x) < Math.min(entry.x, b.x + b.width)) {
      channelY = Math.max(channelY, b.y + b.height);
    }
  }
  channelY += 40;
  return [
    { x: exit.x, y: exit.y },
    { x: exit.x, y: channelY },
    { x: entry.x, y: channelY },
    { x: entry.x, y: entry.y },
  ];
}

export interface ClearStepParams {
  exitX: number;
  entryX: number;
  span: LinearSpan;
}

export function findClearStepX(
  baseStepX: number,
  params: ClearStepParams,
  obstacles: Bounds[]
): number {
  const { exitX, entryX, span } = params;
  if (isVerticalCorridorClear(baseStepX, span, obstacles)) {
    return baseStepX;
  }
  const blockers = obstacles.filter((b) => verticalSegmentHitsBox(baseStepX, span, b));
  const minObstacleX = minOf(blockers.map((b) => b.x));
  const maxObstacleX = maxOf(blockers.map((b) => b.x + b.width));

  const leftCandidate = minObstacleX - 20;
  if (leftCandidate > exitX && isVerticalCorridorClear(leftCandidate, span, obstacles)) {
    return leftCandidate;
  }
  const rightCandidate = maxObstacleX + 20;
  if (rightCandidate < entryX && isVerticalCorridorClear(rightCandidate, span, obstacles)) {
    return rightCandidate;
  }
  return baseStepX;
}

function computeSideDiamondPort(gw: Bounds, side: 'left' | 'right', portOffsetY: number): Point {
  const rx = gw.width / 2;
  const ry = gw.height / 2;
  const cy = Math.round(gw.y + ry);
  const absDy = Math.abs(portOffsetY);
  const dx = absDy === 0 ? 0 : Math.round(absDy * (rx / ry));
  return {
    x: side === 'right' ? gw.x + gw.width - dx : gw.x + dx,
    y: cy + portOffsetY,
  };
}

function distributeSideGroupOffsets(count: number, maxOffset: number, sign: -1 | 1): number[] {
  if (count === 1) {
    return [sign * Math.min(12, maxOffset)];
  }
  const high = Math.min(16, maxOffset);
  const low = Math.min(8, high);
  const offsets: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = (count - 1 - i) / (count - 1);
    offsets.push(sign * Math.round(low + t * (high - low)));
  }
  return offsets;
}

function assignSidePortOffsets<T>(
  flows: T[],
  gw: Bounds,
  getPeerBounds: (f: T) => Bounds
): number[] {
  if (flows.length <= 1) {
    return flows.map(() => 0);
  }
  const gwCenterY = gw.y + gw.height / 2;
  const maxOffset = Math.max(6, Math.floor(gw.height / 2) - 6);
  const aboveIdx: number[] = [];
  const centerIdx: number[] = [];
  const belowIdx: number[] = [];

  flows.forEach((f, idx) => {
    const peer = getPeerBounds(f);
    const peerCenterY = peer.y + peer.height / 2;
    const diff = peerCenterY - gwCenterY;
    if (diff < -2) {
      aboveIdx.push(idx);
    } else if (diff > 2) {
      belowIdx.push(idx);
    } else {
      centerIdx.push(idx);
    }
  });

  const offsets = new Array<number>(flows.length).fill(0);
  for (let i = 1; i < centerIdx.length; i++) {
    const step = Math.min(maxOffset, Math.ceil(i / 2) * 8);
    offsets[centerIdx[i]] = i % 2 === 1 ? step : -step;
  }
  const aboveOffsets = distributeSideGroupOffsets(aboveIdx.length, maxOffset, -1);
  aboveIdx.forEach((idx, i) => {
    offsets[idx] = aboveOffsets[i];
  });
  const belowOffsets = distributeSideGroupOffsets(belowIdx.length, maxOffset, 1);
  belowIdx.forEach((idx, i) => {
    offsets[idx] = belowOffsets[i];
  });
  return offsets;
}

function routeDirectRight(gw: Bounds, tgt: Bounds, opts: DirectRightOptions): Point[] {
  const { x: exitX, y: exitY } = computeSideDiamondPort(gw, 'right', opts.portOffsetY);
  const entryX = tgt.x;
  const entryY = Math.round(tgt.y + tgt.height / 2);

  const obstacles = getOtherObstacles({ allBounds: opts.allBounds, gw }, tgt);
  if (exitY === entryY) {
    return routeCollinearWithDetour({ x: exitX, y: exitY }, { x: entryX, y: entryY }, obstacles);
  }

  const defaultStepX = entryX - exitX > 100 ? entryX - 30 : Math.round((exitX + entryX) / 2);
  const baseStepX = opts.collinearTgtX
    ? Math.round((exitX + opts.collinearTgtX) / 2)
    : defaultStepX;
  const initialStepX = baseStepX + opts.stepXOffset;
  const stepX = findClearStepX(
    initialStepX,
    { exitX, entryX, span: { start: exitY, end: entryY } },
    obstacles
  );
  return [
    { x: exitX, y: exitY },
    { x: stepX, y: exitY },
    { x: stepX, y: entryY },
    { x: entryX, y: entryY },
  ];
}

function routeDirectIncomingTop(src: Bounds, gw: Bounds): Point[] {
  const exitX = src.x + src.width;
  const exitY = Math.round(src.y + src.height / 2);
  const entryX = Math.round(gw.x + gw.width / 2);
  const entryY = gw.y;
  return [
    { x: exitX, y: exitY },
    { x: entryX, y: exitY },
    { x: entryX, y: entryY },
  ];
}

function computeIncomingBottomDetour(src: Bounds, gw: Bounds, obstacles: Bounds[]): Point[] {
  const exitX = src.x + src.width;
  const exitY = Math.round(src.y + src.height / 2);
  const entryX = Math.round(gw.x + gw.width / 2);
  const entryY = gw.y + gw.height;

  let channelY = Math.max(exitY, entryY);
  for (const b of obstacles) {
    if (Math.max(exitX, b.x) < Math.min(entryX, b.x + b.width)) {
      channelY = Math.max(channelY, b.y + b.height);
    }
  }
  channelY += 40;

  const isActivity = src.width >= 70;
  const bottomExitX = Math.round(src.x + src.width / 2);
  const bottomExitY = src.y + src.height;
  if (
    isActivity &&
    isVerticalCorridorClear(bottomExitX, { start: bottomExitY, end: channelY }, obstacles)
  ) {
    return [
      { x: bottomExitX, y: bottomExitY },
      { x: bottomExitX, y: channelY },
      { x: entryX, y: channelY },
      { x: entryX, y: entryY },
    ];
  }

  return [
    { x: exitX, y: exitY },
    { x: exitX, y: channelY },
    { x: entryX, y: channelY },
    { x: entryX, y: entryY },
  ];
}

function routeDirectIncomingBottom(src: Bounds, gw: Bounds, obstacles?: Bounds[]): Point[] {
  const exitX = src.x + src.width;
  const exitY = Math.round(src.y + src.height / 2);
  const entryX = Math.round(gw.x + gw.width / 2);
  const entryY = gw.y + gw.height;

  if (obstacles && !isHorizontalCorridorClear(exitY, { start: exitX, end: entryX }, obstacles)) {
    return computeIncomingBottomDetour(src, gw, obstacles);
  }

  return [
    { x: exitX, y: exitY },
    { x: entryX, y: exitY },
    { x: entryX, y: entryY },
  ];
}

interface DirectIncomingLeftOptions {
  stepXOffset: number;
  allBounds?: Bounds[];
  portOffsetY: number;
}

export interface IncomingStepContext {
  exitX: number;
  exitY: number;
  entryY: number;
  stepXOffset: number;
  obstacles: Bounds[];
}

function findHorizontalBlockingX(stepX: number, ctx: IncomingStepContext): number {
  let blockingX = Infinity;
  for (const b of ctx.obstacles) {
    if (b.x > ctx.exitX && b.x < stepX && ctx.exitY > b.y && ctx.exitY < b.y + b.height) {
      blockingX = Math.min(blockingX, b.x);
    }
  }
  return blockingX;
}

function resolveBlockedHorizontalStepX(
  ctx: IncomingStepContext,
  blockingX: number
): number | undefined {
  const span: LinearSpan = { start: ctx.exitY, end: ctx.entryY };
  const earlyCandidate = ctx.exitX + 20 + ctx.stepXOffset;
  const maxSafeX = blockingX - 20;

  if (
    earlyCandidate > ctx.exitX &&
    earlyCandidate <= maxSafeX &&
    isVerticalCorridorClear(earlyCandidate, span, ctx.obstacles)
  ) {
    return earlyCandidate;
  }

  const lateCandidate = maxSafeX + ctx.stepXOffset;
  if (
    lateCandidate > ctx.exitX &&
    lateCandidate < blockingX &&
    isVerticalCorridorClear(lateCandidate, span, ctx.obstacles)
  ) {
    return lateCandidate;
  }

  const fallback =
    earlyCandidate > ctx.exitX && earlyCandidate <= maxSafeX ? earlyCandidate : lateCandidate;
  if (fallback > ctx.exitX && fallback < blockingX) {
    return fallback;
  }
  return undefined;
}

function resolveBlockedVerticalStepX(stepX: number, ctx: IncomingStepContext): number {
  const span: LinearSpan = { start: ctx.exitY, end: ctx.entryY };
  if (isVerticalCorridorClear(stepX, span, ctx.obstacles)) {
    return stepX;
  }
  let vBlockX = Infinity;
  for (const b of ctx.obstacles) {
    if (verticalSegmentHitsBox(stepX, span, b)) {
      vBlockX = Math.min(vBlockX, b.x);
    }
  }
  const candidate = vBlockX - 20 + ctx.stepXOffset;
  if (candidate > ctx.exitX) {
    return candidate;
  }
  return stepX;
}

export function findClearIncomingStepX(initialStepX: number, ctx: IncomingStepContext): number {
  let stepX = initialStepX;
  const blockingX = findHorizontalBlockingX(stepX, ctx);
  if (blockingX < Infinity) {
    const candidate = resolveBlockedHorizontalStepX(ctx, blockingX);
    if (candidate !== undefined) {
      stepX = candidate;
    }
  }
  return resolveBlockedVerticalStepX(stepX, ctx);
}

function routeDirectIncomingLeft(
  src: Bounds,
  gw: Bounds,
  opts: DirectIncomingLeftOptions
): Point[] {
  const exitX = src.x + src.width;
  const exitY = Math.round(src.y + src.height / 2);
  const { x: entryX, y: entryY } = computeSideDiamondPort(gw, 'left', opts.portOffsetY);

  if (exitY === entryY) {
    const obstacles = getOtherObstacles({ allBounds: opts.allBounds, gw }, src);
    return routeCollinearWithDetour({ x: exitX, y: exitY }, { x: entryX, y: entryY }, obstacles);
  }

  const baseStepX = entryX - exitX > 100 ? entryX - 30 : Math.round((exitX + entryX) / 2);
  const rawStepX = baseStepX + opts.stepXOffset;
  const obstacles = opts.allBounds ? getOtherObstacles({ allBounds: opts.allBounds, gw }, src) : [];
  const stepX = findClearIncomingStepX(rawStepX, {
    exitX,
    exitY,
    entryY,
    stepXOffset: opts.stepXOffset,
    obstacles,
  });

  return [
    { x: exitX, y: exitY },
    { x: stepX, y: exitY },
    { x: stepX, y: entryY },
    { x: entryX, y: entryY },
  ];
}

interface ObstaclesContext {
  allBounds?: Bounds[];
  gw: Bounds;
}

function getOtherObstacles(ctx: ObstaclesContext, other: Bounds): Bounds[] {
  if (!ctx.allBounds) {
    return [];
  }
  return ctx.allBounds.filter(
    (b) =>
      !(b.x === ctx.gw.x && b.y === ctx.gw.y && b.width === ctx.gw.width) &&
      !(b.x === other.x && b.y === other.y && b.width === other.width)
  );
}

interface TargetPortRouteOptions {
  exitPort: 'right' | 'bottom' | 'top';
  allBounds?: Bounds[];
  collinearTgtX?: number;
  portOffsetY?: number;
}

function findObstacleAboveTarget(entryX: number, tgtY: number, obstacles: Bounds[]): number {
  let maxObstacleBottom = -Infinity;
  for (const b of obstacles) {
    if (entryX > b.x && entryX < b.x + b.width && b.y + b.height <= tgtY) {
      maxObstacleBottom = Math.max(maxObstacleBottom, b.y + b.height);
    }
  }
  return maxObstacleBottom;
}

function findObstacleBelowTarget(entryX: number, tgtBottomY: number, obstacles: Bounds[]): number {
  let minObstacleTop = Infinity;
  for (const b of obstacles) {
    if (entryX > b.x && entryX < b.x + b.width && b.y >= tgtBottomY) {
      minObstacleTop = Math.min(minObstacleTop, b.y);
    }
  }
  return minObstacleTop;
}

function routeOppositePortStep(exit: Point, entry: Point, obstacles: Bounds[]): Point[] | null {
  const midY = Math.round((exit.y + entry.y) / 2);
  const stepClear =
    isVerticalCorridorClear(exit.x, { start: exit.y, end: midY }, obstacles) &&
    isHorizontalCorridorClear(midY, { start: exit.x, end: entry.x }, obstacles) &&
    isVerticalCorridorClear(entry.x, { start: midY, end: entry.y }, obstacles);
  if (stepClear) {
    return [
      { x: exit.x, y: exit.y },
      { x: exit.x, y: midY },
      { x: entry.x, y: midY },
      { x: entry.x, y: entry.y },
    ];
  }
  return null;
}

function getTargetRouteExit(gw: Bounds, opts: TargetPortRouteOptions): Point {
  if (opts.exitPort === 'bottom') {
    return { x: Math.round(gw.x + gw.width / 2), y: gw.y + gw.height };
  }
  if (opts.exitPort === 'top') {
    return { x: Math.round(gw.x + gw.width / 2), y: gw.y };
  }
  return computeSideDiamondPort(gw, 'right', opts.portOffsetY!);
}

function routeToTargetTop(gw: Bounds, tgt: Bounds, opts: TargetPortRouteOptions): Point[] {
  const { x: exitX, y: exitY } = getTargetRouteExit(gw, opts);
  const entryX = Math.round(tgt.x + tgt.width / 2);
  const entryY = tgt.y;

  const obstacles = getOtherObstacles({ allBounds: opts.allBounds, gw }, tgt);

  if (opts.exitPort === 'bottom') {
    const stepPts = routeOppositePortStep(
      { x: exitX, y: exitY },
      { x: entryX, y: entryY },
      obstacles
    );
    if (stepPts) {
      return stepPts;
    }
  }

  const directClear =
    isHorizontalCorridorClear(exitY, { start: exitX, end: entryX }, obstacles) &&
    isVerticalCorridorClear(entryX, { start: exitY, end: entryY }, obstacles);

  if (directClear) {
    if (exitY === entryY) {
      return [
        { x: exitX, y: exitY },
        { x: entryX, y: entryY },
      ];
    }
    return [
      { x: exitX, y: exitY },
      { x: entryX, y: exitY },
      { x: entryX, y: entryY },
    ];
  }

  const maxBottom = findObstacleAboveTarget(entryX, entryY, obstacles);
  const gapY = maxBottom > -Infinity ? Math.round((maxBottom + entryY) / 2) : entryY - 30;
  const defaultStepX = entryX - exitX > 100 ? Math.round((exitX + entryX) / 2) : entryX - 30;
  const stepX = opts.collinearTgtX ? Math.round((exitX + opts.collinearTgtX) / 2) : defaultStepX;

  const stepClear =
    isHorizontalCorridorClear(exitY, { start: exitX, end: stepX }, obstacles) &&
    isVerticalCorridorClear(stepX, { start: exitY, end: gapY }, obstacles) &&
    isHorizontalCorridorClear(gapY, { start: stepX, end: entryX }, obstacles) &&
    isVerticalCorridorClear(entryX, { start: gapY, end: entryY }, obstacles);

  if (stepClear) {
    return [
      { x: exitX, y: exitY },
      { x: stepX, y: exitY },
      { x: stepX, y: gapY },
      { x: entryX, y: gapY },
      { x: entryX, y: entryY },
    ];
  }

  return [
    { x: exitX, y: exitY },
    { x: entryX, y: exitY },
    { x: entryX, y: entryY },
  ];
}

function routeToTargetBottom(gw: Bounds, tgt: Bounds, opts: TargetPortRouteOptions): Point[] {
  const { x: exitX, y: exitY } = getTargetRouteExit(gw, opts);
  const entryX = Math.round(tgt.x + tgt.width / 2);
  const entryY = tgt.y + tgt.height;

  const obstacles = getOtherObstacles({ allBounds: opts.allBounds, gw }, tgt);

  if (opts.exitPort === 'top') {
    const stepPts = routeOppositePortStep(
      { x: exitX, y: exitY },
      { x: entryX, y: entryY },
      obstacles
    );
    if (stepPts) {
      return stepPts;
    }
  }

  const directClear =
    isHorizontalCorridorClear(exitY, { start: exitX, end: entryX }, obstacles) &&
    isVerticalCorridorClear(entryX, { start: entryY, end: exitY }, obstacles);

  if (directClear) {
    if (exitY === entryY) {
      return [
        { x: exitX, y: exitY },
        { x: entryX, y: entryY },
      ];
    }
    return [
      { x: exitX, y: exitY },
      { x: entryX, y: exitY },
      { x: entryX, y: entryY },
    ];
  }

  const minTop = findObstacleBelowTarget(entryX, entryY, obstacles);
  const gapY = minTop < Infinity ? Math.round((entryY + minTop) / 2) : entryY + 30;
  const defaultStepX = entryX - exitX > 100 ? Math.round((exitX + entryX) / 2) : entryX - 30;
  const stepX = opts.collinearTgtX ? Math.round((exitX + opts.collinearTgtX) / 2) : defaultStepX;

  const stepClear =
    isHorizontalCorridorClear(exitY, { start: exitX, end: stepX }, obstacles) &&
    isVerticalCorridorClear(stepX, { start: exitY, end: gapY }, obstacles) &&
    isHorizontalCorridorClear(gapY, { start: stepX, end: entryX }, obstacles) &&
    isVerticalCorridorClear(entryX, { start: gapY, end: entryY }, obstacles);

  if (stepClear) {
    return [
      { x: exitX, y: exitY },
      { x: stepX, y: exitY },
      { x: stepX, y: gapY },
      { x: entryX, y: gapY },
      { x: entryX, y: entryY },
    ];
  }

  return [
    { x: exitX, y: exitY },
    { x: entryX, y: exitY },
    { x: entryX, y: entryY },
  ];
}

interface PortCheckContext {
  obstacles?: Bounds[];
  targetPort?: 'top' | 'bottom' | 'left' | 'right';
}

function canUseTopPort(gw: Bounds, tgt: Bounds, ctx?: PortCheckContext): boolean {
  if (ctx?.targetPort === 'bottom' && gw.y - (tgt.y + tgt.height) < 40) {
    return false;
  }
  const exitX = Math.round(gw.x + gw.width / 2);
  const entryY = Math.round(tgt.y + tgt.height / 2);
  const endpoints: CorridorEndpoints = {
    vX: exitX,
    vStart: entryY,
    vEnd: gw.y,
    hY: entryY,
    hStart: exitX,
    hEnd: tgt.x,
  };
  return checkDirectPortClear(endpoints, ctx?.obstacles);
}

function canUseBottomPort(gw: Bounds, tgt: Bounds, ctx?: PortCheckContext): boolean {
  if (ctx?.targetPort === 'top' && tgt.y - (gw.y + gw.height) < 40) {
    return false;
  }
  const exitX = Math.round(gw.x + gw.width / 2);
  const entryY = Math.round(tgt.y + tgt.height / 2);
  const endpoints: CorridorEndpoints = {
    vX: exitX,
    vStart: gw.y + gw.height,
    vEnd: entryY,
    hY: entryY,
    hStart: exitX,
    hEnd: tgt.x,
  };
  if (checkDirectPortClear(endpoints, ctx?.obstacles)) {
    return true;
  }
  return computeSteppedBottomExit(gw, tgt, ctx?.obstacles) !== undefined;
}

function canUseIncomingTopPort(src: Bounds, gw: Bounds, obstacles?: Bounds[]): boolean {
  const exitX = src.x + src.width;
  const exitY = Math.round(src.y + src.height / 2);
  const entryX = Math.round(gw.x + gw.width / 2);
  const endpoints: CorridorEndpoints = {
    vX: entryX,
    vStart: exitY,
    vEnd: gw.y,
    hY: exitY,
    hStart: exitX,
    hEnd: entryX,
  };
  return checkDirectPortClear(endpoints, obstacles);
}

function checkIncomingBottomDetour(src: Bounds, gw: Bounds, obstacles: Bounds[]): boolean {
  const exitX = src.x + src.width;
  const exitY = Math.round(src.y + src.height / 2);
  const entryX = Math.round(gw.x + gw.width / 2);

  let channelY = Math.max(exitY, gw.y + gw.height);
  for (const b of obstacles) {
    if (Math.max(exitX, b.x) < Math.min(entryX, b.x + b.width)) {
      channelY = Math.max(channelY, b.y + b.height);
    }
  }
  channelY += 40;

  const isActivity = src.width >= 70;
  const bottomExitX = Math.round(src.x + src.width / 2);
  const bottomExitY = src.y + src.height;
  const useBottom =
    isActivity &&
    isVerticalCorridorClear(bottomExitX, { start: bottomExitY, end: channelY }, obstacles);
  const startVertClear = useBottom
    ? true
    : isVerticalCorridorClear(exitX, { start: exitY, end: channelY }, obstacles);
  const startX = useBottom ? bottomExitX : exitX;

  return (
    startVertClear &&
    isHorizontalCorridorClear(channelY, { start: startX, end: entryX }, obstacles) &&
    isVerticalCorridorClear(entryX, { start: gw.y + gw.height, end: channelY }, obstacles)
  );
}

function canUseIncomingBottomPort(src: Bounds, gw: Bounds, obstacles: Bounds[] = []): boolean {
  const exitX = src.x + src.width;
  const exitY = Math.round(src.y + src.height / 2);
  const entryX = Math.round(gw.x + gw.width / 2);
  const endpoints: CorridorEndpoints = {
    vX: entryX,
    vStart: gw.y + gw.height,
    vEnd: exitY,
    hY: exitY,
    hStart: exitX,
    hEnd: entryX,
  };
  if (checkDirectPortClear(endpoints, obstacles)) {
    return true;
  }
  return checkIncomingBottomDetour(src, gw, obstacles);
}

interface CategorizedFlows {
  above: GatewayFlowInfo[];
  center: GatewayFlowInfo[];
  below: GatewayFlowInfo[];
}

function categorizeFlows(flows: GatewayFlowInfo[], gwCenterY: number): CategorizedFlows {
  const above: GatewayFlowInfo[] = [];
  const center: GatewayFlowInfo[] = [];
  const below: GatewayFlowInfo[] = [];

  for (const f of flows) {
    const tgtCenterY = f.targetBounds.y + f.targetBounds.height / 2;
    const diff = tgtCenterY - gwCenterY;
    if (diff < -2) {
      above.push(f);
    } else if (diff > 2) {
      below.push(f);
    } else {
      center.push(f);
    }
  }

  above.sort((a, b) => a.targetBounds.y - b.targetBounds.y);
  below.sort((a, b) => b.targetBounds.y - a.targetBounds.y);

  return { above, center, below };
}

interface CategorizedIncomingFlows {
  above: GatewayIncomingFlowInfo[];
  center: GatewayIncomingFlowInfo[];
  below: GatewayIncomingFlowInfo[];
}

function categorizeIncomingFlows(
  flows: GatewayIncomingFlowInfo[],
  gwCenterY: number
): CategorizedIncomingFlows {
  const above: GatewayIncomingFlowInfo[] = [];
  const center: GatewayIncomingFlowInfo[] = [];
  const below: GatewayIncomingFlowInfo[] = [];

  for (const f of flows) {
    const srcCenterY = f.sourceBounds.y + f.sourceBounds.height / 2;
    const diff = srcCenterY - gwCenterY;
    if (diff < -2) {
      above.push(f);
    } else if (diff > 2) {
      below.push(f);
    } else {
      center.push(f);
    }
  }

  above.sort((a, b) => a.sourceBounds.y - b.sourceBounds.y);
  below.sort((a, b) => b.sourceBounds.y - a.sourceBounds.y);

  return { above, center, below };
}

interface PortAssignments {
  topFlow?: GatewayFlowInfo;
  bottomFlow?: GatewayFlowInfo;
  rightFlows: GatewayFlowInfo[];
}

interface IncomingPortAssignments {
  topFlow?: GatewayIncomingFlowInfo;
  bottomFlow?: GatewayIncomingFlowInfo;
  leftFlows: GatewayIncomingFlowInfo[];
}

interface AssignmentContext {
  gw: Bounds;
  allBounds?: Bounds[];
}

function assignOutgoingBottomFlow(
  cat: CategorizedFlows,
  freePorts: { bottom: boolean },
  ctx: AssignmentContext
): GatewayFlowInfo | undefined {
  if (!freePorts.bottom) {
    return undefined;
  }
  if (cat.below.length > 0) {
    const candidate = cat.below[0];
    const obstacles = getOtherObstacles(ctx, candidate.targetBounds);
    if (
      canUseBottomPort(ctx.gw, candidate.targetBounds, {
        obstacles,
        targetPort: candidate.targetPort,
      })
    ) {
      cat.below.shift();
      return candidate;
    }
  }
  if (cat.center.length > 0) {
    const bottomIdx = cat.center.findIndex((f) => f.targetPort === 'bottom');
    if (bottomIdx >= 0) {
      return cat.center.splice(bottomIdx, 1)[0];
    }
  }
  return undefined;
}

function computePortAssignments(
  cat: CategorizedFlows,
  freePorts: { top: boolean; bottom: boolean; right: boolean },
  ctx: AssignmentContext
): PortAssignments {
  const assignments: PortAssignments = { rightFlows: [] };

  // If there is only 1 forward flow leaving this gateway and right port is free, always exit right
  // (unless an explicit vertical targetPort is specified)
  const singleFlow = cat.above[0] || cat.below[0] || cat.center[0];
  if (
    cat.above.length + cat.below.length + cat.center.length === 1 &&
    freePorts.right &&
    !singleFlow?.targetPort
  ) {
    assignments.rightFlows.push(...cat.center, ...cat.above, ...cat.below);
    return assignments;
  }

  // Assign Top port
  if (freePorts.top && cat.above.length > 0) {
    const candidate = cat.above[0];
    const obstacles = getOtherObstacles(ctx, candidate.targetBounds);
    if (
      canUseTopPort(ctx.gw, candidate.targetBounds, {
        obstacles,
        targetPort: candidate.targetPort,
      })
    ) {
      assignments.topFlow = candidate;
      cat.above.shift();
    }
  }

  // Assign Bottom port
  assignments.bottomFlow = assignOutgoingBottomFlow(cat, freePorts, ctx);

  // All remaining flows exit Right
  assignments.rightFlows.push(...cat.center, ...cat.above, ...cat.below);
  return assignments;
}

function assignIncomingBottomFlow(
  cat: CategorizedIncomingFlows,
  freePorts: { bottom: boolean },
  ctx: AssignmentContext
): GatewayIncomingFlowInfo | undefined {
  if (!freePorts.bottom) {
    return undefined;
  }
  if (cat.below.length > 0) {
    const candidate = cat.below[0];
    const obstacles = getOtherObstacles(ctx, candidate.sourceBounds);
    if (canUseIncomingBottomPort(candidate.sourceBounds, ctx.gw, obstacles)) {
      cat.below.shift();
      return candidate;
    }
  }
  if (cat.center.length > 0) {
    const idx = cat.center.findIndex((f) => {
      const obstacles = getOtherObstacles(ctx, f.sourceBounds);
      const exitX = f.sourceBounds.x + f.sourceBounds.width;
      const exitY = Math.round(f.sourceBounds.y + f.sourceBounds.height / 2);
      return (
        !isHorizontalCorridorClear(exitY, { start: exitX, end: ctx.gw.x }, obstacles) &&
        canUseIncomingBottomPort(f.sourceBounds, ctx.gw, obstacles)
      );
    });
    if (idx >= 0) {
      return cat.center.splice(idx, 1)[0];
    }
  }
  return undefined;
}

function computeIncomingPortAssignments(
  cat: CategorizedIncomingFlows,
  freePorts: { top: boolean; bottom: boolean; left: boolean },
  ctx: AssignmentContext
): IncomingPortAssignments {
  const assignments: IncomingPortAssignments = { leftFlows: [] };

  if (freePorts.top && cat.above.length > 0) {
    const candidate = cat.above[0];
    const obstacles = getOtherObstacles(ctx, candidate.sourceBounds);
    if (canUseIncomingTopPort(candidate.sourceBounds, ctx.gw, obstacles)) {
      assignments.topFlow = candidate;
      cat.above.shift();
    }
  }

  assignments.bottomFlow = assignIncomingBottomFlow(cat, freePorts, ctx);

  assignments.leftFlows.push(...cat.center, ...cat.above, ...cat.below);
  return assignments;
}

interface RightFlowRouteContext {
  allBounds?: Bounds[];
  stepOffset: number;
  collinearTgtX?: number;
  portOffsetY: number;
}

function routeRightFlow(gw: Bounds, rf: GatewayFlowInfo, ctx: RightFlowRouteContext): Point[] {
  if (rf.targetPort === 'top') {
    return routeToTargetTop(gw, rf.targetBounds, {
      exitPort: 'right',
      allBounds: ctx.allBounds,
      collinearTgtX: ctx.collinearTgtX,
      portOffsetY: ctx.portOffsetY,
    });
  }
  if (rf.targetPort === 'bottom') {
    return routeToTargetBottom(gw, rf.targetBounds, {
      exitPort: 'right',
      allBounds: ctx.allBounds,
      collinearTgtX: ctx.collinearTgtX,
      portOffsetY: ctx.portOffsetY,
    });
  }
  return routeDirectRight(gw, rf.targetBounds, {
    stepXOffset: ctx.stepOffset,
    collinearTgtX: ctx.collinearTgtX,
    allBounds: ctx.allBounds,
    portOffsetY: ctx.portOffsetY,
  });
}

function routeTopFlow(gw: Bounds, tf: GatewayFlowInfo, allBounds?: Bounds[]): Point[] {
  return tf.targetPort === 'bottom'
    ? routeToTargetBottom(gw, tf.targetBounds, { exitPort: 'top', allBounds })
    : routeDirectTop(gw, tf.targetBounds);
}

function routeBottomFlow(gw: Bounds, bf: GatewayFlowInfo, allBounds?: Bounds[]): Point[] {
  const obstacles = getOtherObstacles({ allBounds, gw }, bf.targetBounds);
  if (bf.targetPort === 'bottom') {
    return routeGatewayToGatewayBottom(gw, bf.targetBounds, obstacles);
  }
  return bf.targetPort === 'top'
    ? routeToTargetTop(gw, bf.targetBounds, { exitPort: 'bottom', allBounds })
    : routeDirectBottom(gw, bf.targetBounds, obstacles);
}

interface OutgoingSeparationResult {
  forwardFlows: GatewayFlowInfo[];
  hasOutgoingFeedback: boolean;
}

function routeReturnPathGatewayExit(
  gw: Bounds,
  f: GatewayFlowInfo
): { waypoints: Point[]; port: 'top' | 'bottom' } {
  const tgtEast: Point = {
    x: f.targetBounds.x + f.targetBounds.width,
    y: Math.round(f.targetBounds.y + f.targetBounds.height / 2),
  };
  const isBelow = f.targetBounds.y >= gw.y;
  const srcExit: Point = {
    x: Math.round(gw.x + gw.width / 2),
    y: isBelow ? gw.y + gw.height : gw.y,
  };
  return {
    waypoints: [srcExit, { x: srcExit.x, y: tgtEast.y }, tgtEast],
    port: isBelow ? 'bottom' : 'top',
  };
}

function separateOutgoingFeedbackFlows(
  flows: GatewayFlowInfo[],
  options: GatewayRouteOptions,
  result: Map<string, Point[]>
): OutgoingSeparationResult {
  const forwardFlows: GatewayFlowInfo[] = [];
  let hasOutgoingFeedback = false;
  const gw = options.gatewayBounds;

  for (const f of flows) {
    const isBackwards = f.targetBounds.x < gw.x + gw.width;
    if (f.isFeedback || isBackwards) {
      if (
        (f.isReturnPathTarget || f.targetPort === 'right') &&
        f.targetBounds.x + f.targetBounds.width <= gw.x + gw.width / 2
      ) {
        const { waypoints, port } = routeReturnPathGatewayExit(gw, f);
        result.set(f.flow.id, waypoints);
        options.usedPorts?.add(port);
        hasOutgoingFeedback = true;
        continue;
      }
      const waypoints = routeOrthogonalEdge(gw, f.targetBounds, {
        obstacles: options.allBounds,
        feedbackLaneBounds: f.feedbackBounds,
      });
      result.set(f.flow.id, waypoints);
      if (waypoints[0].y <= gw.y) {
        options.usedPorts?.add('top');
      } else {
        hasOutgoingFeedback = true;
      }
    } else {
      forwardFlows.push(f);
    }
  }
  return { forwardFlows, hasOutgoingFeedback };
}

function routeAssignedRightFlows(
  assignments: PortAssignments,
  options: GatewayRouteOptions,
  result: Map<string, Point[]>
): void {
  const gw = options.gatewayBounds;
  const collinearFlow = assignments.rightFlows.find((rf) => {
    const tgtCenterY = Math.round(rf.targetBounds.y + rf.targetBounds.height / 2);
    return tgtCenterY === Math.round(gw.y + gw.height / 2);
  });
  const collinearTgtX = collinearFlow?.targetBounds.x;
  const portOffsets = assignSidePortOffsets(assignments.rightFlows, gw, (rf) => rf.targetBounds);

  let stepOffset = 0;
  assignments.rightFlows.forEach((rf, idx) => {
    result.set(
      rf.flow.id,
      routeRightFlow(gw, rf, {
        allBounds: options.allBounds,
        stepOffset,
        collinearTgtX,
        portOffsetY: portOffsets[idx],
      })
    );
    options.usedPorts?.add('right');
    stepOffset += 10;
  });
}

/**
 * Routes all outgoing edges from a gateway, separating feedback/return-path flows first
 * (docking return targets via `top`/`bottom`), then assigning `top`, `bottom` (when not
 * reserved by feedback), and staggered `right` ports to forward targets.
 */
export function routeGatewayOutgoingEdges(
  flows: GatewayFlowInfo[],
  options: GatewayRouteOptions
): Map<string, Point[]> {
  const result = new Map<string, Point[]>();
  const gw = options.gatewayBounds;
  const gwCenterY = gw.y + gw.height / 2;

  const { forwardFlows, hasOutgoingFeedback } = separateOutgoingFeedbackFlows(
    flows,
    options,
    result
  );

  const freePorts = {
    top: !options.usedPorts?.has('top'),
    bottom:
      !options.usedPorts?.has('bottom') && !hasOutgoingFeedback && !options.hasIncomingFeedback,
    right: !options.usedPorts?.has('right'),
  };

  const cat = categorizeFlows(forwardFlows, gwCenterY);
  const assignments = computePortAssignments(cat, freePorts, {
    gw,
    allBounds: options.allBounds,
  });

  if (assignments.topFlow) {
    result.set(
      assignments.topFlow.flow.id,
      routeTopFlow(gw, assignments.topFlow, options.allBounds)
    );
    options.usedPorts?.add('top');
  }

  if (assignments.bottomFlow) {
    result.set(
      assignments.bottomFlow.flow.id,
      routeBottomFlow(gw, assignments.bottomFlow, options.allBounds)
    );
    options.usedPorts?.add('bottom');
  }

  routeAssignedRightFlows(assignments, options, result);

  return result;
}

function routeReturnPathGatewayEntry(gw: Bounds, f: GatewayIncomingFlowInfo): Point[] {
  const srcWest: Point = {
    x: f.sourceBounds.x,
    y: Math.round(f.sourceBounds.y + f.sourceBounds.height / 2),
  };
  if (f.targetPort === 'bottom' || f.sourceBounds.y > gw.y + gw.height) {
    const tgtBottom: Point = {
      x: Math.round(gw.x + gw.width / 2),
      y: gw.y + gw.height,
    };
    return [srcWest, { x: tgtBottom.x, y: srcWest.y }, tgtBottom];
  }
  const tgtEast: Point = {
    x: gw.x + gw.width,
    y: Math.round(gw.y + gw.height / 2),
  };
  if (srcWest.y === tgtEast.y) {
    return [srcWest, tgtEast];
  }
  const midX = Math.round((srcWest.x + tgtEast.x) / 2);
  return [srcWest, { x: midX, y: srcWest.y }, { x: midX, y: tgtEast.y }, tgtEast];
}

interface IncomingRoutingState {
  routes: Map<string, Point[]>;
  usedPorts: Set<'top' | 'bottom' | 'left' | 'right'>;
}

function routeIncomingFeedbackFlow(
  f: GatewayIncomingFlowInfo,
  options: GatewayIncomingRouteOptions,
  state: IncomingRoutingState
): boolean {
  const gw = options.gatewayBounds;
  if (f.targetPort === 'right' || f.targetPort === 'bottom' || f.isReturnSource) {
    const isBottom = f.targetPort === 'bottom' || f.sourceBounds.y > gw.y + gw.height;
    state.routes.set(f.flow.id, routeReturnPathGatewayEntry(gw, f));
    const port = isBottom ? 'bottom' : 'right';
    state.usedPorts.add(port);
    return isBottom;
  }
  const waypoints = routeOrthogonalEdge(f.sourceBounds, gw, {
    obstacles: options.allBounds,
    feedbackLaneBounds: f.feedbackBounds,
  });
  state.routes.set(f.flow.id, waypoints);
  const lastPt = waypoints[waypoints.length - 1];
  if (lastPt.y <= gw.y) {
    state.usedPorts.add('top');
    return false;
  }
  if (lastPt.y >= gw.y + gw.height) {
    state.usedPorts.add('bottom');
    return true;
  }
  state.usedPorts.add('left');
  return false;
}

function isHorizontalLeftEntryAtCenter(waypoints: Point[], gw: Bounds): boolean {
  if (waypoints.length < 3) {
    return false;
  }
  const last = waypoints[waypoints.length - 1];
  const prev = waypoints[waypoints.length - 2];
  return (
    last.x === gw.x &&
    Math.abs(last.y - (gw.y + gw.height / 2)) <= 2 &&
    prev.y === last.y &&
    prev.x < last.x
  );
}

function offsetFeedbackLeftEntry(waypoints: Point[], gw: Bounds, allBounds: Bounds[]): Point[] {
  const prev = waypoints[waypoints.length - 2];
  const maxOffset = Math.max(6, Math.floor(gw.height / 2) - 6);
  const dock = computeSideDiamondPort(gw, 'left', Math.min(12, maxOffset));
  const obstacles = allBounds.filter((b) => b !== gw);
  if (!isHorizontalCorridorClear(dock.y, { start: prev.x, end: dock.x }, obstacles)) {
    return waypoints;
  }
  return [...waypoints.slice(0, -2), { x: prev.x, y: dock.y }, dock];
}

/**
 * Routes all incoming edges to a gateway, handling feedback and return-path entries first
 * (on `right`/`bottom` docks), then assigning `top`, `bottom`, and staggered `left`
 * ports to forward incoming flows while avoiding obstacle and port collisions.
 */
export function routeGatewayIncomingEdges(
  flows: GatewayIncomingFlowInfo[],
  options: GatewayIncomingRouteOptions
): { routes: Map<string, Point[]>; usedPorts: Set<'top' | 'bottom' | 'left' | 'right'> } {
  const routes = new Map<string, Point[]>();
  const usedPorts = options.usedPorts || new Set<'top' | 'bottom' | 'left' | 'right'>();
  const hasPreExistingLeftPort = usedPorts.has('left');
  const gw = options.gatewayBounds;
  const gwCenterY = gw.y + gw.height / 2;

  const forwardFlows: GatewayIncomingFlowInfo[] = [];
  const feedbackLeftFlowIds: string[] = [];
  let hasIncomingFeedback = Boolean(options.hasIncomingFeedback);
  const state: IncomingRoutingState = { routes, usedPorts };

  for (const f of flows) {
    const isBackwards = f.sourceBounds.x + f.sourceBounds.width > gw.x;
    if (f.isFeedback || isBackwards) {
      if (routeIncomingFeedbackFlow(f, options, state)) {
        hasIncomingFeedback = true;
      }
      if (isHorizontalLeftEntryAtCenter(routes.get(f.flow.id)!, gw)) {
        feedbackLeftFlowIds.push(f.flow.id);
      }
    } else {
      forwardFlows.push(f);
    }
  }

  const freePorts = {
    top: !usedPorts.has('top'),
    bottom: !usedPorts.has('bottom') && !hasIncomingFeedback,
    left: true,
  };

  const cat = categorizeIncomingFlows(forwardFlows, gwCenterY);
  const assignments = computeIncomingPortAssignments(cat, freePorts, {
    gw,
    allBounds: options.allBounds,
  });

  if (assignments.leftFlows.length > 0 || hasPreExistingLeftPort) {
    for (const id of feedbackLeftFlowIds) {
      routes.set(id, offsetFeedbackLeftEntry(routes.get(id)!, gw, options.allBounds!));
    }
  }

  if (assignments.topFlow) {
    routes.set(
      assignments.topFlow.flow.id,
      routeDirectIncomingTop(assignments.topFlow.sourceBounds, gw)
    );
    usedPorts.add('top');
  }

  if (assignments.bottomFlow) {
    const obstacles = getOtherObstacles(
      { allBounds: options.allBounds, gw },
      assignments.bottomFlow.sourceBounds
    );
    routes.set(
      assignments.bottomFlow.flow.id,
      routeDirectIncomingBottom(assignments.bottomFlow.sourceBounds, gw, obstacles)
    );
    usedPorts.add('bottom');
  }

  const leftPortOffsets = assignSidePortOffsets(assignments.leftFlows, gw, (lf) => lf.sourceBounds);
  let stepOffset = 0;
  assignments.leftFlows.forEach((lf, idx) => {
    routes.set(
      lf.flow.id,
      routeDirectIncomingLeft(lf.sourceBounds, gw, {
        stepXOffset: stepOffset,
        allBounds: options.allBounds,
        portOffsetY: leftPortOffsets[idx],
      })
    );
    usedPorts.add('left');
    stepOffset -= 10;
  });

  return { routes, usedPorts };
}
