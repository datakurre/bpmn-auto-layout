/**
 * External label wrapping, collision checking, and placement for events, gateways,
 * data artifacts, sequence flows, and message flows.
 *
 * Checks candidate label boxes against shapes, container borders and rotated 30px
 * left header bands, edge segments, and already-placed labels. Note: `layoutAllLabels`
 * mutates `element.name` in place to persist the chosen `\n` line breaks.
 */
import {
  ARTIFACT_LABEL_MARGIN,
  BOUNDARY_EVENT_DIAGONAL_MARGIN,
  BOUNDARY_EVENT_LABEL_MARGIN,
  EVENT_LABEL_MARGIN,
  FLOW_LABEL_MARGIN,
  GATEWAY_LABEL_MARGIN,
  LABEL_LINE_HEIGHT,
  LANE_HEADER_WIDTH,
} from '../di-constants';
import type { Bounds, Point, ElementDimension } from '../types';
import { minOf } from '../utils';

export interface PlacedShape {
  element: any;
  bounds: Bounds;
  isExpanded?: boolean;
  labelBounds?: Bounds;
}

export interface PlacedEdge {
  element: any;
  waypoints: Point[];
  labelBounds?: Bounds;
}

export interface LabelLayoutContext {
  shapes: PlacedShape[];
  edges: PlacedEdge[];
  lanes?: Array<{ element: any; bounds: Bounds }>;
  pools?: Array<{ element: any; bounds: Bounds }>;
}

export interface CollisionContext {
  shapes: PlacedShape[];
  edges: PlacedEdge[];
  placedLabels: Bounds[];
  ignoreElementId?: string;
  attachedToHostId?: string;
  lanes?: Array<{ element: any; bounds: Bounds }>;
  pools?: Array<{ element: any; bounds: Bounds }>;
}

export function isEvent(element: any): boolean {
  const t = element?.$type || '';
  return (
    t === 'bpmn:StartEvent' ||
    t === 'bpmn:EndEvent' ||
    t === 'bpmn:IntermediateCatchEvent' ||
    t === 'bpmn:IntermediateThrowEvent' ||
    t === 'bpmn:BoundaryEvent'
  );
}

export function isBoundaryEvent(element: any): boolean {
  return (element?.$type || '') === 'bpmn:BoundaryEvent';
}

export function isGateway(element: any): boolean {
  const t = element?.$type || '';
  return (
    t === 'bpmn:ExclusiveGateway' ||
    t === 'bpmn:ParallelGateway' ||
    t === 'bpmn:InclusiveGateway' ||
    t === 'bpmn:EventBasedGateway' ||
    t === 'bpmn:ComplexGateway'
  );
}

export function isArtifact(element: any): boolean {
  const t = element?.$type || '';
  return t === 'bpmn:DataObjectReference' || t === 'bpmn:DataStoreReference';
}

export function isFlow(element: any): boolean {
  const t = element?.$type || '';
  return t === 'bpmn:SequenceFlow' || t === 'bpmn:MessageFlow';
}

export function estimateWordWidth(word: string): number {
  let width = 0;
  for (const char of word) {
    if (char === ' ') {
      width += 3.5;
    } else if (/[mwMW]/.test(char)) {
      width += 9.5;
    } else if (/[ijlrtfI1]/.test(char)) {
      width += 3.5;
    } else if (/[A-Z]/.test(char)) {
      width += 7.5;
    } else {
      width += 6.0;
    }
  }
  return width;
}

export function computeLabelVisualShift(text?: string): number {
  if (!text || text.trim() === '') {
    return 0;
  }
  const words = text.split(/\s+/);
  let maxWordWidth = 0;
  for (const word of words) {
    if (!word) {
      continue;
    }
    maxWordWidth = Math.max(maxWordWidth, estimateWordWidth(word));
  }
  let maxLineWidth = 0;
  for (const line of text.split('\n')) {
    const trimmedLine = line.trim();
    if (trimmedLine) {
      maxLineWidth = Math.max(maxLineWidth, estimateWordWidth(trimmedLine));
    }
  }
  return Math.ceil(maxLineWidth) < Math.ceil(maxWordWidth) + 4 ? 2 : 0;
}

export function estimateLabelDimensions(text: string): { width: number; height: number } {
  const lines = text.split('\n');
  let maxLineWidth = 0;
  for (const line of lines) {
    const lineWidth = estimateWordWidth(line);
    maxLineWidth = Math.max(maxLineWidth, Math.ceil(lineWidth) + 4);
  }
  let width = Math.max(20, maxLineWidth);
  if (width % 2 !== 0) {
    width += 1;
  }
  let height = lines.length === 1 ? LABEL_LINE_HEIGHT : lines.length * (LABEL_LINE_HEIGHT - 1) + 1;
  if (height % 2 !== 0) {
    height += 1;
  }
  return { width, height };
}

function resolveEffectiveAnnotationWidth(text: string, minWidth: number): number {
  let maxWordW = 0;
  for (const word of text.trim().split(/\s+/)) {
    maxWordW = Math.max(maxWordW, estimateWordWidth(word));
  }
  const paddedWordW = Math.ceil(maxWordW * 1.15) + 24;
  let effectiveWidth = Math.max(minWidth, paddedWordW);
  if (effectiveWidth % 2 !== 0) {
    effectiveWidth += 1;
  }
  return effectiveWidth;
}

export function estimateTextAnnotationDimensions(text?: string, width = 100): ElementDimension {
  if (!text || text.trim() === '') {
    return { width, height: 30 };
  }
  const effectiveWidth = resolveEffectiveAnnotationWidth(text, width);
  const maxLineW = effectiveWidth - 14;
  const rawLines = text.split('\n');
  let totalLines = 0;
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      totalLines++;
      continue;
    }
    const words = trimmed.split(/\s+/);
    let curLineW = 0;
    let lineWords = 0;
    for (const w of words) {
      const wLen = estimateWordWidth(w);
      const space = lineWords > 0 ? 4 : 0;
      if (lineWords > 0 && curLineW + space + wLen > maxLineW) {
        totalLines++;
        curLineW = wLen;
        lineWords = 1;
      } else {
        curLineW += space + wLen;
        lineWords++;
      }
    }
    totalLines++;
  }
  let height = Math.max(30, Math.round(totalLines * 14.4 + 14));
  if (height % 2 !== 0) {
    height += 1;
  }
  return { width: effectiveWidth, height };
}

export function generateTextWrapCandidates(text: string): string[] {
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/);
  if (words.length <= 1) {
    return [trimmed];
  }
  const candidates: string[] = [trimmed];

  let bestMidSplit = '';
  let minDiff = Number.POSITIVE_INFINITY;
  for (let i = 1; i < words.length; i++) {
    const line1 = words.slice(0, i).join(' ');
    const line2 = words.slice(i).join(' ');
    const diff = Math.abs(line1.length - line2.length);
    if (diff < minDiff) {
      minDiff = diff;
      bestMidSplit = `${line1}\n${line2}`;
    }
  }
  candidates.push(bestMidSplit);

  if (words.length >= 3) {
    appendThreeLineWrapCandidates(words, candidates);
  }

  return candidates;
}

function appendThreeLineWrapCandidates(words: string[], candidates: string[]): void {
  let best3Split = '';
  let min3Diff = Number.POSITIVE_INFINITY;
  for (let i = 1; i < words.length - 1; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i, j).join(' ');
      const l3 = words.slice(j).join(' ');
      const maxLen = Math.max(l1.length, l2.length, l3.length);
      const minLen = Math.min(l1.length, l2.length, l3.length);
      const diff = maxLen - minLen;
      if (diff < min3Diff) {
        min3Diff = diff;
        best3Split = `${l1}\n${l2}\n${l3}`;
      }
    }
  }
  candidates.push(best3Split);
}

export function boxesOverlap(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function doesSegmentCollideWithBox(p1: Point, p2: Point, box: Bounds): boolean {
  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);

  if (
    maxX <= box.x + 1 ||
    minX >= box.x + box.width - 1 ||
    maxY <= box.y + 1 ||
    minY >= box.y + box.height - 1
  ) {
    return false;
  }

  if (p1.y === p2.y) {
    return p1.y >= box.y - 1 && p1.y <= box.y + box.height + 1;
  }
  if (p1.x === p2.x) {
    return p1.x >= box.x - 1 && p1.x <= box.x + box.width + 1;
  }
  return true;
}

function doesBoxCollideWithContainerBoundaries(box: Bounds, containerBounds: Bounds): boolean {
  const { x, y, width, height } = containerBounds;
  const pTL = { x, y };
  const pTR = { x: x + width, y };
  const pBL = { x, y: y + height };
  const pBR = { x: x + width, y: y + height };

  return (
    doesSegmentCollideWithBox(pTL, pTR, box) ||
    doesSegmentCollideWithBox(pBL, pBR, box) ||
    doesSegmentCollideWithBox(pTL, pBL, box) ||
    doesSegmentCollideWithBox(pTR, pBR, box)
  );
}

function doesBoxCollideWithEdges(box: Bounds, cctx: CollisionContext): boolean {
  for (const edge of cctx.edges) {
    if (edge.element.id === cctx.ignoreElementId) {
      continue;
    }
    const wps = edge.waypoints;
    for (let i = 0; i < wps.length - 1; i++) {
      if (doesSegmentCollideWithBox(wps[i], wps[i + 1], box)) {
        return true;
      }
    }
  }
  return false;
}

function doesBoxCollideWithShapes(box: Bounds, cctx: CollisionContext): boolean {
  for (const s of cctx.shapes) {
    if (s.element.id === cctx.ignoreElementId) {
      continue;
    }
    const t = s.element?.$type;
    if (t === 'bpmn:Participant' || t === 'bpmn:Lane') {
      if (doesBoxCollideWithContainerBoundaries(box, s.bounds)) {
        return true;
      }
      continue;
    }
    if (s.isExpanded) {
      if (
        doesBoxCollideWithContainerBoundaries(box, s.bounds) ||
        (s.element.id === cctx.attachedToHostId && boxesOverlap(box, s.bounds))
      ) {
        return true;
      }
      continue;
    }
    if (boxesOverlap(box, s.bounds)) {
      return true;
    }
  }
  return false;
}

// A pool's or lane's name is drawn rotated in a band along its left edge.
function doesBoxCollideWithContainerHeader(box: Bounds, containerBounds: Bounds): boolean {
  return boxesOverlap(box, { ...containerBounds, width: LANE_HEADER_WIDTH });
}

function doesBoxCollideWithContainers(box: Bounds, cctx: CollisionContext): boolean {
  const containers = [...(cctx.lanes ?? []), ...(cctx.pools ?? [])];
  return containers.some(
    (container) =>
      doesBoxCollideWithContainerBoundaries(box, container.bounds) ||
      doesBoxCollideWithContainerHeader(box, container.bounds)
  );
}

export function doesBoxCollide(box: Bounds, cctx: CollisionContext): boolean {
  if (doesBoxCollideWithShapes(box, cctx)) {
    return true;
  }

  if (doesBoxCollideWithContainers(box, cctx)) {
    return true;
  }

  if (doesBoxCollideWithEdges(box, cctx)) {
    return true;
  }

  return cctx.placedLabels.some((lbl) => boxesOverlap(box, lbl));
}

export interface ElementLabelGeom {
  elementBounds: Bounds;
  dim: { width: number; height: number };
  margin: number;
  element?: any;
  text?: string;
}

function computeOrthogonalElementBounds(
  geom: ElementLabelGeom,
  side: 'bottom' | 'top' | 'right' | 'left'
): Bounds {
  const { elementBounds, dim, margin, text } = geom;
  const visualShift =
    isEvent(geom.element) || isGateway(geom.element) ? computeLabelVisualShift(text) : 0;
  const cx = Math.round(elementBounds.x + elementBounds.width / 2) - visualShift;
  const cy = Math.round(elementBounds.y + elementBounds.height / 2);

  if (side === 'bottom') {
    return {
      x: cx - dim.width / 2,
      y: elementBounds.y + elementBounds.height + margin,
      width: dim.width,
      height: dim.height,
    };
  }
  if (side === 'top') {
    return {
      x: cx - dim.width / 2,
      y: elementBounds.y - margin - dim.height,
      width: dim.width,
      height: dim.height,
    };
  }
  if (side === 'right') {
    return {
      x: elementBounds.x + elementBounds.width + margin,
      y: cy - dim.height / 2,
      width: dim.width,
      height: dim.height,
    };
  }
  return {
    x: elementBounds.x - margin - dim.width,
    y: cy - dim.height / 2,
    width: dim.width,
    height: dim.height,
  };
}

function computeGatewayDiagonalBounds(
  geom: ElementLabelGeom,
  corner: 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'
): Bounds {
  const { elementBounds, dim, text } = geom;
  const cx = Math.round(elementBounds.x + elementBounds.width / 2);
  const cy = Math.round(elementBounds.y + elementBounds.height / 2);
  const xShift = computeLabelVisualShift(text);
  if (corner === 'top-right') {
    return {
      x: cx + 14 - xShift,
      y: cy - 14 - dim.height,
      width: dim.width,
      height: dim.height,
    };
  }
  if (corner === 'bottom-right') {
    return { x: cx + 14 - xShift, y: cy + 14, width: dim.width, height: dim.height };
  }
  if (corner === 'top-left') {
    return {
      x: cx - 14 - dim.width - xShift,
      y: cy - 14 - dim.height,
      width: dim.width,
      height: dim.height,
    };
  }
  return {
    x: cx - 14 - dim.width - xShift,
    y: cy + 14,
    width: dim.width,
    height: dim.height,
  };
}

function computeDiagonalElementBounds(
  geom: ElementLabelGeom,
  corner: 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'
): Bounds {
  if (isGateway(geom.element)) {
    return computeGatewayDiagonalBounds(geom, corner);
  }
  const isBoundary = isBoundaryEvent(geom.element);
  const margin = isBoundary ? BOUNDARY_EVENT_DIAGONAL_MARGIN : geom.margin;
  const { elementBounds, dim, text } = geom;
  const visualShift = isEvent(geom.element) ? computeLabelVisualShift(text) : 0;
  if (corner === 'top-right') {
    return {
      x: elementBounds.x + elementBounds.width + margin - visualShift,
      y: elementBounds.y - margin - dim.height,
      width: dim.width,
      height: dim.height,
    };
  }
  if (corner === 'bottom-right') {
    return {
      x: elementBounds.x + elementBounds.width + margin - visualShift,
      y: elementBounds.y + elementBounds.height + margin,
      width: dim.width,
      height: dim.height,
    };
  }
  if (corner === 'top-left') {
    return {
      x: elementBounds.x - margin - dim.width - visualShift,
      y: elementBounds.y - margin - dim.height,
      width: dim.width,
      height: dim.height,
    };
  }
  return {
    x: elementBounds.x - margin - dim.width - visualShift,
    y: elementBounds.y + elementBounds.height + margin,
    width: dim.width,
    height: dim.height,
  };
}

interface PlacementAttempt {
  labelBounds: Bounds;
  text: string;
}

export interface PlacementContext {
  shape: PlacedShape;
  margin: number;
  cctx: CollisionContext;
}

function findBestOrthogonalPlacement(pctx: PlacementContext): PlacementAttempt | undefined {
  const wrapCandidates = generateTextWrapCandidates(pctx.shape.element.name);
  const sides: Array<'bottom' | 'top' | 'right' | 'left'> = ['bottom', 'top', 'right', 'left'];

  for (const text of wrapCandidates) {
    const dim = estimateLabelDimensions(text);
    const geom: ElementLabelGeom = {
      elementBounds: pctx.shape.bounds,
      dim,
      margin: pctx.margin,
      element: pctx.shape.element,
      text,
    };
    for (const side of sides) {
      const candidate = computeOrthogonalElementBounds(geom, side);
      if (!doesBoxCollide(candidate, pctx.cctx)) {
        return { labelBounds: candidate, text };
      }
    }
  }

  return undefined;
}

function findBestDiagonalPlacement(pctx: PlacementContext): PlacementAttempt {
  const wrapCandidates = generateTextWrapCandidates(pctx.shape.element.name);
  const outgoingCount = isGateway(pctx.shape.element)
    ? pctx.cctx.edges.filter(
        (e) => (e.element.sourceRef?.id ?? e.element.sourceRef) === pctx.shape.element.id
      ).length
    : 0;
  const corners: Array<'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'> =
    outgoingCount >= 4
      ? ['top-left', 'bottom-left', 'top-right', 'bottom-right']
      : ['top-right', 'bottom-right', 'top-left', 'bottom-left'];

  for (const text of wrapCandidates) {
    const dim = estimateLabelDimensions(text);
    const geom: ElementLabelGeom = {
      elementBounds: pctx.shape.bounds,
      dim,
      margin: pctx.margin,
      element: pctx.shape.element,
      text,
    };
    for (const corner of corners) {
      const candidate = computeDiagonalElementBounds(geom, corner);
      if (!doesBoxCollide(candidate, pctx.cctx)) {
        return { labelBounds: candidate, text };
      }
    }
  }

  const fallbackText = wrapCandidates[wrapCandidates.length - 1];
  const dim = estimateLabelDimensions(fallbackText);
  const geom: ElementLabelGeom = {
    elementBounds: pctx.shape.bounds,
    dim,
    margin: pctx.margin,
    element: pctx.shape.element,
    text: fallbackText,
  };
  return {
    labelBounds: computeOrthogonalElementBounds(geom, 'bottom'),
    text: fallbackText,
  };
}

function findBestBoundaryPlacement(pctx: PlacementContext): PlacementAttempt {
  const wrapCandidates = generateTextWrapCandidates(pctx.shape.element.name);
  const corners: Array<'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'> = [
    'bottom-right',
    'bottom-left',
    'top-right',
    'top-left',
  ];

  for (const text of wrapCandidates) {
    const dim = estimateLabelDimensions(text);
    const geom: ElementLabelGeom = {
      elementBounds: pctx.shape.bounds,
      dim,
      margin: pctx.margin,
      element: pctx.shape.element,
      text,
    };
    for (const corner of corners) {
      const candidate = computeDiagonalElementBounds(geom, corner);
      if (!doesBoxCollide(candidate, pctx.cctx)) {
        return { labelBounds: candidate, text };
      }
    }
  }

  const fallbackText = wrapCandidates[wrapCandidates.length - 1];
  const dim = estimateLabelDimensions(fallbackText);
  const geom: ElementLabelGeom = {
    elementBounds: pctx.shape.bounds,
    dim,
    margin: pctx.margin,
    element: pctx.shape.element,
    text: fallbackText,
  };
  return {
    labelBounds: computeDiagonalElementBounds(geom, 'bottom-right'),
    text: fallbackText,
  };
}

/**
 * Places external label bounds for a single event, gateway, or data artifact,
 * trying wrap candidates across orthogonal sides (or diagonal corners for boundary
 * events / blocked orthogonal sides) and updating `shape.element.name` in place.
 */
export function layoutElementLabel(
  shape: PlacedShape,
  placedLabels: Bounds[],
  ctx: LabelLayoutContext
): void {
  if (!shape.element?.name || shape.element.name.trim() === '') {
    return;
  }

  let margin = EVENT_LABEL_MARGIN;
  if (isGateway(shape.element)) {
    margin = GATEWAY_LABEL_MARGIN;
  } else if (isArtifact(shape.element)) {
    margin = ARTIFACT_LABEL_MARGIN;
  } else if (isBoundaryEvent(shape.element)) {
    margin = BOUNDARY_EVENT_LABEL_MARGIN;
  }

  const attachedToRef = shape.element?.attachedToRef;
  const hostId = attachedToRef?.id || attachedToRef;

  const cctx: CollisionContext = {
    shapes: ctx.shapes,
    edges: ctx.edges,
    placedLabels,
    ignoreElementId: shape.element.id,
    attachedToHostId: hostId,
    lanes: ctx.lanes,
    pools: ctx.pools,
  };
  const pctx: PlacementContext = { shape, margin, cctx };

  const placement = isBoundaryEvent(shape.element)
    ? findBestBoundaryPlacement(pctx)
    : findBestOrthogonalPlacement(pctx) || findBestDiagonalPlacement(pctx);

  shape.labelBounds = placement.labelBounds;
  shape.element.name = placement.text;
  placedLabels.push(placement.labelBounds);
}

export interface PathLabelGeom {
  p1: Point;
  p2: Point;
  dim: { width: number; height: number };
  margin: number;
  text?: string;
}

export function computePathSegmentLabel(
  geom: PathLabelGeom,
  side: 'top' | 'bottom' | 'right' | 'left',
  fraction = 0.5
): Bounds {
  const { p1, p2, dim, margin } = geom;
  const isHorizontal = p1.y === p2.y;
  const mx = Math.round(p1.x + (p2.x - p1.x) * fraction);
  const my = Math.round(p1.y + (p2.y - p1.y) * fraction);

  if (isHorizontal) {
    const y = side === 'top' ? my - margin - dim.height : my + margin;
    return {
      x: mx - dim.width / 2,
      y,
      width: dim.width,
      height: dim.height,
    };
  }

  const x = side === 'right' ? mx + margin : mx - margin - dim.width;
  return {
    x,
    y: my - dim.height / 2,
    width: dim.width,
    height: dim.height,
  };
}

const PATH_LABEL_FRACTIONS = [0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75];

function findClearPathLabelPlacement(
  geom: PathLabelGeom,
  sides: Array<'top' | 'bottom' | 'right' | 'left'>,
  cctx: CollisionContext
): Bounds | undefined {
  for (const fraction of PATH_LABEL_FRACTIONS) {
    for (const side of sides) {
      const candidate = computePathSegmentLabel(geom, side, fraction);
      if (!doesBoxCollide(candidate, cctx)) {
        return candidate;
      }
    }
  }
  return undefined;
}

interface VerticalGap {
  top: number;
  bottom: number;
}

/**
 * The gap between pools just below the pool a message flow leaves upward from
 * (or arrives in from above): flows between the same pools share it, so their
 * labels can share one row.
 */
function findMessageFlowGap(wps: Point[], pools: Bounds[] | undefined): VerticalGap | undefined {
  const topY = minOf(wps.map((wp) => wp.y));
  const sorted = [...(pools ?? [])].sort((a, b) => a.y - b.y);
  const upper = sorted.findIndex((pool) => topY >= pool.y && topY <= pool.y + pool.height);
  const next = upper === -1 ? undefined : sorted[upper + 1];
  return next && { top: sorted[upper].y + sorted[upper].height, bottom: next.y };
}

// Centers a label in the gap, beside the flow, instead of at the flow's midpoint.
function findGapPathLabelPlacement(
  geom: PathLabelGeom,
  gap: VerticalGap,
  cctx: CollisionContext
): Bounds | undefined {
  const y = Math.round((gap.top + gap.bottom - geom.dim.height) / 2);
  const segmentTop = Math.min(geom.p1.y, geom.p2.y);
  const segmentBottom = Math.max(geom.p1.y, geom.p2.y);
  if (
    y < Math.max(gap.top, segmentTop) ||
    y + geom.dim.height > Math.min(gap.bottom, segmentBottom)
  ) {
    return undefined;
  }
  for (const side of ['right', 'left'] as const) {
    const candidate = { ...computePathSegmentLabel(geom, side), y };
    if (!doesBoxCollide(candidate, cctx)) {
      return candidate;
    }
  }
  return undefined;
}

function getSortedSegmentIndices(wps: Point[]): Array<{ index: number; len: number }> {
  const entries: Array<{ index: number; len: number }> = [];
  for (let i = 0; i < wps.length - 1; i++) {
    entries.push({ index: i, len: Math.hypot(wps[i + 1].x - wps[i].x, wps[i + 1].y - wps[i].y) });
  }
  entries.sort((a, b) => b.len - a.len);
  return entries;
}

function trySegmentLabelPlacement(
  seg: { p1: Point; p2: Point; margin: number; gap?: VerticalGap },
  wrapCandidates: string[],
  cctx: CollisionContext
): { bounds: Bounds; text: string } | undefined {
  const isHorizontal = seg.p1.y === seg.p2.y;
  const sides: Array<'top' | 'bottom' | 'right' | 'left'> = isHorizontal
    ? ['top', 'bottom']
    : ['right', 'left'];
  for (const text of wrapCandidates) {
    const dim = estimateLabelDimensions(text);
    const geom: PathLabelGeom = { p1: seg.p1, p2: seg.p2, dim, margin: seg.margin, text };
    const clearPlacement =
      (seg.gap && findGapPathLabelPlacement(geom, seg.gap, cctx)) ||
      findClearPathLabelPlacement(geom, sides, cctx);
    if (clearPlacement) {
      return { bounds: clearPlacement, text };
    }
  }
  return undefined;
}

/**
 * Places a label along the longest segment of a sequence flow or message flow,
 * snapping vertical message-flow labels into the inter-pool gap when clear, trying
 * secondary segments or wider margins if blocked, and updating `edge.element.name` in place.
 */
export function layoutPathLabel(
  edge: PlacedEdge,
  placedLabels: Bounds[],
  ctx: LabelLayoutContext
): void {
  if (!edge.element?.name || edge.element.name.trim() === '' || edge.waypoints.length < 2) {
    return;
  }

  const wrapCandidates = generateTextWrapCandidates(edge.element.name);
  const wps = edge.waypoints;
  const margin = FLOW_LABEL_MARGIN;
  const sortedSegs = getSortedSegmentIndices(wps);
  const bestSegIndex = sortedSegs[0].index;
  const p1 = wps[bestSegIndex];
  const p2 = wps[bestSegIndex + 1];
  const isHorizontal = p1.y === p2.y;
  const sides: Array<'top' | 'bottom' | 'right' | 'left'> = isHorizontal
    ? ['top', 'bottom']
    : ['right', 'left'];

  const cctx: CollisionContext = {
    shapes: ctx.shapes,
    edges: ctx.edges,
    placedLabels,
    ignoreElementId: edge.element.id,
    lanes: ctx.lanes,
    pools: ctx.pools,
  };

  const gap =
    edge.element.$type === 'bpmn:MessageFlow' && !isHorizontal
      ? findMessageFlowGap(
          wps,
          ctx.pools?.map((pool) => pool.bounds)
        )
      : undefined;

  const primary = trySegmentLabelPlacement({ p1, p2, margin, gap }, wrapCandidates, cctx);
  if (primary) {
    edge.labelBounds = primary.bounds;
    edge.element.name = primary.text;
    placedLabels.push(primary.bounds);
    return;
  }

  for (const segEntry of sortedSegs.slice(1)) {
    if (segEntry.len < 40) {
      continue;
    }
    const segHit = trySegmentLabelPlacement(
      { p1: wps[segEntry.index], p2: wps[segEntry.index + 1], margin },
      wrapCandidates,
      cctx
    );
    if (segHit) {
      edge.labelBounds = segHit.bounds;
      edge.element.name = segHit.text;
      placedLabels.push(segHit.bounds);
      return;
    }
  }

  for (const extraMargin of [margin + 12, margin + 22]) {
    const paddedHit = trySegmentLabelPlacement(
      { p1, p2, margin: extraMargin },
      wrapCandidates,
      cctx
    );
    if (paddedHit) {
      edge.labelBounds = paddedHit.bounds;
      edge.element.name = paddedHit.text;
      placedLabels.push(paddedHit.bounds);
      return;
    }
  }

  const fallbackText = wrapCandidates[0];
  const dim = estimateLabelDimensions(fallbackText);
  const geom: PathLabelGeom = { p1, p2, dim, margin, text: fallbackText };
  const fallbackBounds = computePathSegmentLabel(geom, sides[0], 0.5);
  edge.labelBounds = fallbackBounds;
  placedLabels.push(fallbackBounds);
}

/**
 * Lays out external labels for all events, gateways, data artifacts, sequence flows,
 * and message flows in deterministic order, accumulating placed label boxes to prevent
 * label-label overlaps.
 */
export function layoutAllLabels(ctx: LabelLayoutContext): void {
  const placedLabels: Bounds[] = [];

  for (const shape of ctx.shapes) {
    if (isEvent(shape.element) || isGateway(shape.element) || isArtifact(shape.element)) {
      layoutElementLabel(shape, placedLabels, ctx);
    }
  }

  for (const edge of ctx.edges) {
    if (isFlow(edge.element)) {
      layoutPathLabel(edge, placedLabels, ctx);
    }
  }
}
