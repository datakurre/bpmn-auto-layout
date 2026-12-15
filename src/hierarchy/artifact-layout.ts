/**
 * Artifact classification, data/text association collection, host-relative placement,
 * and orthogonal association edge routing.
 *
 * Connected artifacts (`DataObjectReference` above, `DataStoreReference` below,
 * `TextAnnotation` alternating above/below/side) are placed around their host node;
 * `routeAssociationEdge` connects them orthogonally while detouring around obstacles.
 */
import { getElementDimensions } from '../di-constants';
import { estimateTextAnnotationDimensions } from '../graph/label-layout';
import { boxesOverlap } from '../layout-metrics';
import type { Bounds, ElementDimension, Point } from '../types';
import { maxOf, minOf } from '../utils';
import { getRefId } from './subprocess-layout';

export function getArtifactDimensions(artifact: any): ElementDimension {
  if (artifact.$type === 'bpmn:TextAnnotation') {
    return estimateTextAnnotationDimensions(artifact.text || artifact.name);
  }
  return getElementDimensions(artifact.$type);
}

export function isArtifact(el: any): boolean {
  return (
    el.$type === 'bpmn:TextAnnotation' ||
    el.$type === 'bpmn:DataObjectReference' ||
    el.$type === 'bpmn:DataStoreReference' ||
    el.$type === 'bpmn:Group'
  );
}

export function isAssociation(el: any): boolean {
  return el.$type === 'bpmn:Association';
}

export interface ConnectedArtifactInfo {
  artifact: any;
  hostId: string;
}

export interface ConnectedLayoutContext {
  boundsMap: Map<string, Bounds>;
  shapes: Array<{ element: any; bounds: Bounds; isExpanded?: boolean }>;
}

export interface RowPlacementConfig {
  hostCenterX: number;
  y: (height: number) => number;
  ctx: ConnectedLayoutContext;
}

export function collectTaskDataAssociations(node: any): any[] {
  const result: any[] = [];
  for (const dia of node.dataInputAssociations || []) {
    const src = Array.isArray(dia.sourceRef) ? dia.sourceRef[0] : dia.sourceRef;
    const srcId = getRefId(src);
    result.push({
      $type: 'bpmn:Association',
      id: dia.id ?? `Assoc_${srcId}_${node.id}`,
      sourceRef: src,
      targetRef: node,
    });
  }
  for (const doa of node.dataOutputAssociations || []) {
    const tgtId = getRefId(doa.targetRef);
    result.push({
      $type: 'bpmn:Association',
      id: doa.id ?? `Assoc_${node.id}_${tgtId}`,
      sourceRef: node,
      targetRef: doa.targetRef,
    });
  }
  return result;
}

export function collectScopeAssociations(scopeElement: any, regularNodes: any[]): any[] {
  const flowElements = scopeElement.flowElements || [];
  const artifacts = scopeElement.artifacts || [];
  const result = [...flowElements.filter(isAssociation), ...artifacts.filter(isAssociation)];

  for (const node of regularNodes) {
    result.push(...collectTaskDataAssociations(node));
  }

  return result;
}

export function partitionArtifacts(
  artifacts: any[],
  associations: any[],
  regularNodeIds: Set<string>
): {
  connected: ConnectedArtifactInfo[];
  unconnected: any[];
} {
  const connected: ConnectedArtifactInfo[] = [];
  const unconnected: any[] = [];

  for (const art of artifacts) {
    let hostId: string | undefined;
    for (const assoc of associations) {
      const srcId = getRefId(assoc.sourceRef);
      const tgtId = getRefId(assoc.targetRef);
      if (srcId === art.id && tgtId && regularNodeIds.has(tgtId)) {
        hostId = tgtId;
        break;
      }
      if (tgtId === art.id && srcId && regularNodeIds.has(srcId)) {
        hostId = srcId;
        break;
      }
    }
    if (hostId) {
      connected.push({ artifact: art, hostId });
    } else {
      unconnected.push(art);
    }
  }

  return { connected, unconnected };
}

export function placeArtifactRow(artifacts: any[], config: RowPlacementConfig): void {
  if (artifacts.length === 0) {
    return;
  }
  const dims = artifacts.map((a) => getArtifactDimensions(a));
  const totalWidth = dims.reduce((sum, d) => sum + d.width, 0) + (artifacts.length - 1) * 20;
  let curX = Math.round(config.hostCenterX - totalWidth / 2);

  for (let i = 0; i < artifacts.length; i++) {
    const art = artifacts[i];
    const dim = dims[i];
    const bounds: Bounds = {
      x: curX,
      y: config.y(dim.height),
      width: dim.width,
      height: dim.height,
    };
    config.ctx.boundsMap.set(art.id, bounds);
    config.ctx.shapes.push({ element: art, bounds });
    curX += dim.width + 20;
  }
}

export function placeArtifactSide(
  artifacts: any[],
  hostBounds: Bounds,
  ctx: ConnectedLayoutContext
): void {
  let curX = hostBounds.x + hostBounds.width + 30;
  for (const art of artifacts) {
    const dim = getArtifactDimensions(art);
    const bounds: Bounds = {
      x: curX,
      y: Math.round(hostBounds.y + (hostBounds.height - dim.height) / 2),
      width: dim.width,
      height: dim.height,
    };
    ctx.boundsMap.set(art.id, bounds);
    ctx.shapes.push({ element: art, bounds });
    curX += dim.width + 20;
  }
}

function getPreferredVerticalSlots(
  artifactType: string | undefined,
  counts: { above: number; below: number }
): Array<'above' | 'below'> {
  if (artifactType === 'bpmn:DataStoreReference') {
    return ['below', 'above'];
  }
  if (artifactType === 'bpmn:DataObjectReference') {
    return ['above', 'below'];
  }
  if (counts.above === 0) {
    return ['above', 'below'];
  }
  if (counts.below === 0) {
    return ['below', 'above'];
  }
  return [];
}

function wouldArtifactCollide(
  art: any,
  pos: { x: number; y: number },
  boundsMap: Map<string, Bounds>
): boolean {
  const dim = getArtifactDimensions(art);
  const candidate: Bounds = { x: pos.x, y: pos.y, width: dim.width, height: dim.height };
  for (const existing of boundsMap.values()) {
    if (boxesOverlap(candidate, existing)) {
      return true;
    }
  }
  return false;
}

function pickArtifactPlacementSlot(
  art: any,
  hostBounds: Bounds,
  state: { aboveCount: number; belowCount: number; boundsMap: Map<string, Bounds> }
): 'above' | 'below' | 'side' {
  const slots = getPreferredVerticalSlots(art.$type, {
    above: state.aboveCount,
    below: state.belowCount,
  });
  const dim = getArtifactDimensions(art);
  const centeredX = Math.round(hostBounds.x + (hostBounds.width - dim.width) / 2);
  for (const slot of slots) {
    const y =
      slot === 'above' ? hostBounds.y - 30 - dim.height : hostBounds.y + hostBounds.height + 30;
    if (!wouldArtifactCollide(art, { x: centeredX, y }, state.boundsMap)) {
      return slot;
    }
  }
  return 'side';
}

export function placeHostArtifacts(
  artifacts: any[],
  hostBounds: Bounds,
  ctx: ConnectedLayoutContext
): void {
  const aboveList: any[] = [];
  const belowList: any[] = [];
  const sideList: any[] = [];

  for (const art of artifacts) {
    const slot = pickArtifactPlacementSlot(art, hostBounds, {
      aboveCount: aboveList.length,
      belowCount: belowList.length,
      boundsMap: ctx.boundsMap,
    });
    if (slot === 'above') {
      aboveList.push(art);
    } else if (slot === 'below') {
      belowList.push(art);
    } else {
      sideList.push(art);
    }
  }

  const hostCenterX = Math.round(hostBounds.x + hostBounds.width / 2);
  placeArtifactRow(aboveList, {
    hostCenterX,
    y: (h) => hostBounds.y - 30 - h,
    ctx,
  });
  placeArtifactRow(belowList, {
    hostCenterX,
    y: () => hostBounds.y + hostBounds.height + 30,
    ctx,
  });
  placeArtifactSide(sideList, hostBounds, ctx);
}

export function layoutConnectedArtifacts(
  connectedList: ConnectedArtifactInfo[],
  ctx: ConnectedLayoutContext
): void {
  const byHost = new Map<string, any[]>();
  for (const item of connectedList) {
    const list = byHost.get(item.hostId) || [];
    list.push(item.artifact);
    byHost.set(item.hostId, list);
  }

  for (const [hostId, artifacts] of byHost.entries()) {
    const hostBounds = ctx.boundsMap.get(hostId)!;
    placeHostArtifacts(artifacts, hostBounds, ctx);
  }
}

function isSameBounds(a: Bounds, b?: Bounds): boolean {
  return (
    b !== undefined && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}

function filterObstacles(obstacles?: Bounds[], src?: Bounds, tgt?: Bounds): Bounds[] {
  if (!obstacles || obstacles.length === 0) {
    return [];
  }
  return obstacles.filter((obs) => !isSameBounds(obs, src) && !isSameBounds(obs, tgt));
}

function isSegmentObstructed(a: Point, b: Point, obs: Bounds): boolean {
  if (a.x === b.x) {
    if (a.x <= obs.x || a.x >= obs.x + obs.width) {
      return false;
    }
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    return Math.max(minY, obs.y) < Math.min(maxY, obs.y + obs.height);
  }
  if (a.y <= obs.y || a.y >= obs.y + obs.height) {
    return false;
  }
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  return Math.max(minX, obs.x) < Math.min(maxX, obs.x + obs.width);
}

function isPathObstructed(waypoints: Point[], obstacles: Bounds[]): boolean {
  for (const obs of obstacles) {
    for (let i = 0; i < waypoints.length - 1; i++) {
      if (isSegmentObstructed(waypoints[i], waypoints[i + 1], obs)) {
        return true;
      }
    }
  }
  return false;
}

function hasSiblingInRow(tgt: Bounds, obstacles: Bounds[]): boolean {
  return obstacles.some(
    (obs) => Math.abs(obs.y - tgt.y) < 10 && obs.height === tgt.height && obs.x !== tgt.x
  );
}

export interface HorizontalChannel {
  y: number;
  minX: number;
  maxX: number;
}

export interface AssociationRouteOptions {
  obstacles?: Bounds[];
  usedChannels?: HorizontalChannel[];
}

function normalizeAssociationRouteOptions(
  options?: Bounds[] | AssociationRouteOptions
): AssociationRouteOptions {
  return Array.isArray(options) ? { obstacles: options } : (options ?? {});
}

function hasChannelConflict(
  y: number,
  xSpan: { minX: number; maxX: number },
  usedChannels: HorizontalChannel[]
): boolean {
  return usedChannels.some(
    (u) => Math.abs(y - u.y) < 12 && Math.min(xSpan.maxX, u.maxX) - Math.max(xSpan.minX, u.minX) > 2
  );
}

function resolveClearAssociationMidY(
  baseMidY: number,
  ctx: {
    xSpan: { minX: number; maxX: number };
    limits: { minY: number; maxY: number };
    filtered: Bounds[];
    usedChannels?: HorizontalChannel[];
    buildSteppedRoute: (midY: number) => Point[];
  }
): number {
  if (!ctx.usedChannels || !hasChannelConflict(baseMidY, ctx.xSpan, ctx.usedChannels)) {
    return baseMidY;
  }
  for (const delta of [14, -14, 28, -28, 42, -42]) {
    const candidateY = baseMidY + delta;
    if (
      candidateY >= ctx.limits.minY &&
      candidateY <= ctx.limits.maxY &&
      !hasChannelConflict(candidateY, ctx.xSpan, ctx.usedChannels) &&
      !isPathObstructed(ctx.buildSteppedRoute(candidateY), ctx.filtered)
    ) {
      return candidateY;
    }
  }
  return baseMidY;
}

function recordAssociationChannels(waypoints: Point[], usedChannels: HorizontalChannel[]): void {
  for (let i = 0; i < waypoints.length - 1; i++) {
    const p1 = waypoints[i];
    const p2 = waypoints[i + 1];
    if (Math.abs(p1.y - p2.y) < 0.5 && Math.abs(p2.x - p1.x) > 2) {
      usedChannels.push({
        y: p1.y,
        minX: Math.min(p1.x, p2.x),
        maxX: Math.max(p1.x, p2.x),
      });
    }
  }
}

function routeLeftwardDiagonal(src: Bounds, tgt: Bounds, opts?: AssociationRouteOptions): Point[] {
  const srcCenter: Point = {
    x: Math.round(src.x + src.width / 2),
    y: Math.round(src.y + src.height / 2),
  };
  const tgtCenter: Point = {
    x: Math.round(tgt.x + tgt.width / 2),
    y: Math.round(tgt.y + tgt.height / 2),
  };
  const isAbove = srcCenter.y < tgtCenter.y;
  const p1: Point = {
    x: srcCenter.x,
    y: isAbove ? src.y + src.height : src.y,
  };
  const candidateRightPort: Point[] = [
    p1,
    { x: p1.x, y: tgtCenter.y },
    { x: tgt.x + tgt.width, y: tgtCenter.y },
  ];

  const filtered = filterObstacles(opts?.obstacles, src, tgt);
  const useTopOrBottom =
    isPathObstructed(candidateRightPort, filtered) || hasSiblingInRow(tgt, filtered);

  if (!useTopOrBottom) {
    return candidateRightPort;
  }

  const baseMidY = isAbove
    ? Math.round((src.y + src.height + tgt.y) / 2)
    : Math.round((src.y + tgt.y + tgt.height) / 2);
  const targetY = isAbove ? tgt.y : tgt.y + tgt.height;
  const limits = isAbove
    ? { minY: src.y + src.height + 10, maxY: tgt.y - 10 }
    : { minY: tgt.y + tgt.height + 10, maxY: src.y - 10 };
  const buildSteppedRoute = (midY: number): Point[] => [
    p1,
    { x: p1.x, y: midY },
    { x: tgtCenter.x, y: midY },
    { x: tgtCenter.x, y: targetY },
  ];
  const midY = resolveClearAssociationMidY(baseMidY, {
    xSpan: { minX: Math.min(p1.x, tgtCenter.x), maxX: Math.max(p1.x, tgtCenter.x) },
    limits,
    filtered,
    usedChannels: opts?.usedChannels,
    buildSteppedRoute,
  });

  const steppedRoute = buildSteppedRoute(midY);
  if (!isPathObstructed(steppedRoute, filtered)) {
    return steppedRoute;
  }

  // The mid-drop still clips something between src and tgt (e.g. a sibling
  // branch sharing src's column). Jog to tgt's own column immediately after
  // leaving src instead, so the long vertical run happens where tgt already
  // has clearance.
  return [p1, { x: tgtCenter.x, y: p1.y }, { x: tgtCenter.x, y: targetY }];
}

function computeRightwardMidY(p1: Point, targetY: number, obstacles: Bounds[]): number {
  const isAbove = p1.y < targetY;
  const startY = Math.min(p1.y, targetY);
  const endY = Math.max(p1.y, targetY);
  const blockers = obstacles.filter(
    (obs) =>
      p1.x > obs.x &&
      p1.x < obs.x + obs.width &&
      Math.max(startY, obs.y) < Math.min(endY, obs.y + obs.height)
  );
  if (blockers.length === 0) {
    return Math.round((p1.y + targetY) / 2);
  }
  if (isAbove) {
    const firstTop = minOf(blockers.map((b) => b.y));
    return Math.round((p1.y + firstTop) / 2);
  }
  const lastBottom = maxOf(blockers.map((b) => b.y + b.height));
  return Math.round((lastBottom + p1.y) / 2);
}

function routeRightwardDiagonal(src: Bounds, tgt: Bounds, opts?: AssociationRouteOptions): Point[] {
  const srcCenter: Point = {
    x: Math.round(src.x + src.width / 2),
    y: Math.round(src.y + src.height / 2),
  };
  const tgtCenter: Point = {
    x: Math.round(tgt.x + tgt.width / 2),
    y: Math.round(tgt.y + tgt.height / 2),
  };
  const isAbove = srcCenter.y < tgtCenter.y;
  const targetY = isAbove ? tgt.y : tgt.y + tgt.height;
  const pSide: Point = { x: src.x + src.width, y: srcCenter.y };
  const candidateSidePort: Point[] = [
    pSide,
    { x: tgtCenter.x, y: pSide.y },
    { x: tgtCenter.x, y: targetY },
  ];

  const filtered = filterObstacles(opts?.obstacles, src, tgt);
  const useTopOrBottom =
    isPathObstructed(candidateSidePort, filtered) || hasSiblingInRow(tgt, filtered);

  if (!useTopOrBottom) {
    return candidateSidePort;
  }

  const p1: Point = {
    x: srcCenter.x,
    y: isAbove ? src.y + src.height : src.y,
  };
  const baseMidY = computeRightwardMidY(p1, targetY, filtered);
  const limits = isAbove
    ? { minY: p1.y + 10, maxY: targetY - 10 }
    : { minY: targetY + 10, maxY: p1.y - 10 };
  const buildSteppedRoute = (midY: number): Point[] => [
    p1,
    { x: p1.x, y: midY },
    { x: tgtCenter.x, y: midY },
    { x: tgtCenter.x, y: targetY },
  ];
  const midY = resolveClearAssociationMidY(baseMidY, {
    xSpan: { minX: Math.min(p1.x, tgtCenter.x), maxX: Math.max(p1.x, tgtCenter.x) },
    limits,
    filtered,
    usedChannels: opts?.usedChannels,
    buildSteppedRoute,
  });

  const steppedRoute = buildSteppedRoute(midY);
  if (!isPathObstructed(steppedRoute, filtered)) {
    return steppedRoute;
  }

  return [p1, { x: tgtCenter.x, y: p1.y }, { x: tgtCenter.x, y: targetY }];
}

function routeDiagonalAssociation(
  src: Bounds,
  tgt: Bounds,
  opts?: AssociationRouteOptions
): Point[] {
  if (src.x + src.width <= tgt.x) {
    return routeRightwardDiagonal(src, tgt, opts);
  }

  return routeLeftwardDiagonal(src, tgt, opts);
}

function routeVerticalDetour(
  source: Bounds,
  target: Bounds,
  obstacles: Bounds[]
): Point[] | undefined {
  const overlapMinX = Math.max(source.x, target.x);
  const overlapMaxX = Math.min(source.x + source.width, target.x + target.width);
  const midX = Math.round((overlapMinX + overlapMaxX) / 2);
  const startY = source.y + source.height;
  const endY = target.y;

  const blockers = obstacles.filter(
    (obs) =>
      midX > obs.x &&
      midX < obs.x + obs.width &&
      Math.max(startY, obs.y) < Math.min(endY, obs.y + obs.height)
  );

  const maxRight = maxOf(blockers.map((b) => b.x + b.width));
  const minLeft = minOf(blockers.map((b) => b.x));
  const firstTop = minOf(blockers.map((b) => b.y));
  const lastBottom = maxOf(blockers.map((b) => b.y + b.height));

  const stepDownY = Math.round((startY + firstTop) / 2);
  const stepUpY = Math.round((lastBottom + endY) / 2);

  const candidateRight: Point[] = [
    { x: midX, y: startY },
    { x: midX, y: stepDownY },
    { x: maxRight + 20, y: stepDownY },
    { x: maxRight + 20, y: stepUpY },
    { x: midX, y: stepUpY },
    { x: midX, y: endY },
  ];
  if (!isPathObstructed(candidateRight, obstacles)) {
    return candidateRight;
  }

  const candidateLeft: Point[] = [
    { x: midX, y: startY },
    { x: midX, y: stepDownY },
    { x: minLeft - 20, y: stepDownY },
    { x: minLeft - 20, y: stepUpY },
    { x: midX, y: stepUpY },
    { x: midX, y: endY },
  ];
  if (!isPathObstructed(candidateLeft, obstacles)) {
    return candidateLeft;
  }

  return undefined;
}

export function routeAssociationEdge(
  sourceBounds: Bounds,
  targetBounds: Bounds,
  options?: Bounds[] | AssociationRouteOptions
): Point[] {
  const opts = normalizeAssociationRouteOptions(options);
  const filtered = filterObstacles(opts.obstacles, sourceBounds, targetBounds);
  const overlapMinX = Math.max(sourceBounds.x, targetBounds.x);
  const overlapMaxX = Math.min(
    sourceBounds.x + sourceBounds.width,
    targetBounds.x + targetBounds.width
  );

  if (overlapMinX < overlapMaxX) {
    const midX = Math.round((overlapMinX + overlapMaxX) / 2);
    if (sourceBounds.y + sourceBounds.height <= targetBounds.y) {
      const direct = [
        { x: midX, y: sourceBounds.y + sourceBounds.height },
        { x: midX, y: targetBounds.y },
      ];
      if (!isPathObstructed(direct, filtered)) {
        return direct;
      }
      const detour = routeVerticalDetour(sourceBounds, targetBounds, filtered);
      if (detour) {
        return detour;
      }
    }
    if (targetBounds.y + targetBounds.height <= sourceBounds.y) {
      const direct = [
        { x: midX, y: sourceBounds.y },
        { x: midX, y: targetBounds.y + targetBounds.height },
      ];
      if (!isPathObstructed(direct, filtered)) {
        return direct;
      }
      const detour = routeVerticalDetour(targetBounds, sourceBounds, filtered);
      if (detour) {
        return detour.reverse();
      }
    }
  }

  const overlapMinY = Math.max(sourceBounds.y, targetBounds.y);
  const overlapMaxY = Math.min(
    sourceBounds.y + sourceBounds.height,
    targetBounds.y + targetBounds.height
  );

  if (overlapMinY < overlapMaxY) {
    const midY = Math.round((overlapMinY + overlapMaxY) / 2);
    if (sourceBounds.x + sourceBounds.width <= targetBounds.x) {
      return [
        { x: sourceBounds.x + sourceBounds.width, y: midY },
        { x: targetBounds.x, y: midY },
      ];
    }
    if (targetBounds.x + targetBounds.width <= sourceBounds.x) {
      return [
        { x: sourceBounds.x, y: midY },
        { x: targetBounds.x + targetBounds.width, y: midY },
      ];
    }
  }

  return routeDiagonalAssociation(sourceBounds, targetBounds, opts);
}

export function routeAssociations(
  associations: any[],
  boundsMap: Map<string, Bounds>,
  edges: Array<{ element: any; waypoints: Point[]; isFeedback?: boolean }>
): void {
  const obstacles = [...boundsMap.values()];
  const usedChannels: HorizontalChannel[] = [];
  for (const assoc of associations) {
    const srcId = getRefId(assoc.sourceRef);
    const tgtId = getRefId(assoc.targetRef);
    const srcBounds = boundsMap.get(srcId as string);
    const tgtBounds = boundsMap.get(tgtId as string);
    if (srcBounds && tgtBounds) {
      const waypoints = routeAssociationEdge(srcBounds, tgtBounds, { obstacles, usedChannels });
      edges.push({ element: assoc, waypoints });
      recordAssociationChannels(waypoints, usedChannels);
    }
  }
}
