import { describe, it, expect } from 'vitest';
import type { Bounds } from '../src/types';
import {
  isVerticalCorridorClear,
  isHorizontalCorridorClear,
  routeGatewayOutgoingEdges,
  routeGatewayIncomingEdges,
  findClearStepX,
  findClearIncomingStepX,
  type GatewayFlowInfo,
  type GatewayIncomingFlowInfo,
} from '../src/graph/gateway-router';

describe('gateway-router', () => {
  const gwBounds: Bounds = { x: 200, y: 200, width: 50, height: 50 };

  describe('isVerticalCorridorClear', () => {
    it('returns true when obstacles are undefined or empty', () => {
      expect(isVerticalCorridorClear(225, { start: 100, end: 200 })).toBe(true);
      expect(isVerticalCorridorClear(225, { start: 100, end: 200 }, [])).toBe(true);
    });

    it('returns false when an obstacle intersects the vertical span', () => {
      const obstacles: Bounds[] = [{ x: 200, y: 120, width: 50, height: 50 }];
      expect(isVerticalCorridorClear(225, { start: 100, end: 200 }, obstacles)).toBe(false);
      // reversed start/end
      expect(isVerticalCorridorClear(225, { start: 200, end: 100 }, obstacles)).toBe(false);
    });

    it('returns true when obstacle matches X but not Y', () => {
      const obstacles: Bounds[] = [{ x: 200, y: 300, width: 50, height: 50 }];
      expect(isVerticalCorridorClear(225, { start: 100, end: 200 }, obstacles)).toBe(true);
    });

    it('returns true when obstacle does not match X', () => {
      const obstacles: Bounds[] = [{ x: 300, y: 120, width: 50, height: 50 }];
      expect(isVerticalCorridorClear(225, { start: 100, end: 200 }, obstacles)).toBe(true);
    });
  });

  describe('isHorizontalCorridorClear', () => {
    it('returns true when obstacles are undefined or empty', () => {
      expect(isHorizontalCorridorClear(225, { start: 100, end: 200 })).toBe(true);
      expect(isHorizontalCorridorClear(225, { start: 100, end: 200 }, [])).toBe(true);
    });

    it('returns false when an obstacle intersects the horizontal span', () => {
      const obstacles: Bounds[] = [{ x: 120, y: 200, width: 50, height: 50 }];
      expect(isHorizontalCorridorClear(225, { start: 100, end: 200 }, obstacles)).toBe(false);
      // reversed start/end
      expect(isHorizontalCorridorClear(225, { start: 200, end: 100 }, obstacles)).toBe(false);
    });

    it('returns true when obstacle matches Y but not X', () => {
      const obstacles: Bounds[] = [{ x: 300, y: 200, width: 50, height: 50 }];
      expect(isHorizontalCorridorClear(225, { start: 100, end: 200 }, obstacles)).toBe(true);
    });

    it('returns true when obstacle does not match Y', () => {
      const obstacles: Bounds[] = [{ x: 120, y: 300, width: 50, height: 50 }];
      expect(isHorizontalCorridorClear(225, { start: 100, end: 200 }, obstacles)).toBe(true);
    });
  });

  describe('routeGatewayOutgoingEdges', () => {
    it('routes collinear forward target via direct right with 0 bends', () => {
      const tgtBounds: Bounds = { x: 400, y: 185, width: 100, height: 80 }; // center Y = 225
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'Flow_1' }, targetBounds: tgtBounds }];

      const routeMap = routeGatewayOutgoingEdges(flows, { gatewayBounds: gwBounds });
      const pts = routeMap.get('Flow_1')!;
      expect(pts).toHaveLength(2);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[1]).toEqual({ x: 400, y: 225 });
    });

    it('routes collinear forward target with detour when horizontal corridor is blocked', () => {
      const tgtBounds: Bounds = { x: 500, y: 185, width: 100, height: 80 }; // center Y = 225
      const obstacle: Bounds = { x: 300, y: 185, width: 100, height: 80 };
      const nonOverlappingObstacle: Bounds = { x: 700, y: 185, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'Flow_1' }, targetBounds: tgtBounds }];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, obstacle, nonOverlappingObstacle, tgtBounds],
      });
      const pts = routeMap.get('Flow_1')!;
      expect(pts).toHaveLength(4);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[1]).toEqual({ x: 250, y: 305 });
      expect(pts[2]).toEqual({ x: 500, y: 305 });
      expect(pts[3]).toEqual({ x: 500, y: 225 });
    });

    it('routes target above via direct top and target below via direct bottom', () => {
      const tgtAbove: Bounds = { x: 400, y: 50, width: 100, height: 80 }; // center Y = 90
      const tgtBelow: Bounds = { x: 400, y: 350, width: 100, height: 80 }; // center Y = 390
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_Above' }, targetBounds: tgtAbove },
        { flow: { id: 'Flow_Below' }, targetBounds: tgtBelow },
      ];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtAbove, tgtBelow],
      });

      const ptsTop = routeMap.get('Flow_Above')!;
      expect(ptsTop).toHaveLength(3);
      expect(ptsTop[0]).toEqual({ x: 225, y: 200 }); // exit Top
      expect(ptsTop[1]).toEqual({ x: 225, y: 90 });
      expect(ptsTop[2]).toEqual({ x: 400, y: 90 }); // entry target

      const ptsBottom = routeMap.get('Flow_Below')!;
      expect(ptsBottom).toHaveLength(3);
      expect(ptsBottom[0]).toEqual({ x: 225, y: 250 }); // exit Bottom
      expect(ptsBottom[1]).toEqual({ x: 225, y: 390 });
      expect(ptsBottom[2]).toEqual({ x: 400, y: 390 }); // entry target
    });

    it('falls back to right port when top corridor is obstructed', () => {
      const tgtAbove: Bounds = { x: 400, y: 50, width: 100, height: 80 }; // center Y = 90
      // Obstacle blocking the vertical corridor at x = 225
      const blocker: Bounds = { x: 210, y: 120, width: 30, height: 30 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'Flow_Above' }, targetBounds: tgtAbove }];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtAbove, blocker],
      });

      const pts = routeMap.get('Flow_Above')!;
      // Obstructed -> routed via Right port (S-bend, 4 points)
      expect(pts).toHaveLength(4);
      expect(pts[0]).toEqual({ x: 250, y: 225 }); // exit Right
    });

    it('falls back to right port when horizontal corridor of top path is obstructed', () => {
      const tgtAbove: Bounds = { x: 400, y: 50, width: 100, height: 80 }; // center Y = 90
      // Obstacle blocking the horizontal corridor at y = 90 between x=225 and x=400
      const blocker: Bounds = { x: 280, y: 80, width: 30, height: 30 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'Flow_Above' }, targetBounds: tgtAbove }];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtAbove, blocker],
      });

      const pts = routeMap.get('Flow_Above')!;
      expect(pts).toHaveLength(4);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
    });

    it('falls back to right port when bottom corridor is obstructed', () => {
      const tgtBelow: Bounds = { x: 400, y: 350, width: 100, height: 80 }; // center Y = 390
      // Obstacle blocking vertical corridor at x = 225
      const blocker: Bounds = { x: 210, y: 280, width: 30, height: 30 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'Flow_Below' }, targetBounds: tgtBelow }];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtBelow, blocker],
      });

      const pts = routeMap.get('Flow_Below')!;
      expect(pts).toHaveLength(4);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
    });

    it('sorts multiple above and multiple below targets and routes surplus to right port', () => {
      // Multiple above targets (exercising sort comparator)
      const tgtAbove1: Bounds = { x: 500, y: 20, width: 100, height: 80 }; // center Y = 60
      const tgtAbove2: Bounds = { x: 500, y: 100, width: 100, height: 80 }; // center Y = 140
      // Multiple below targets (exercising sort comparator)
      const tgtBelow1: Bounds = { x: 500, y: 300, width: 100, height: 80 }; // center Y = 340
      const tgtBelow2: Bounds = { x: 500, y: 400, width: 100, height: 80 }; // center Y = 440

      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_Above2' }, targetBounds: tgtAbove2 },
        { flow: { id: 'Flow_Above1' }, targetBounds: tgtAbove1 },
        { flow: { id: 'Flow_Below1' }, targetBounds: tgtBelow1 },
        { flow: { id: 'Flow_Below2' }, targetBounds: tgtBelow2 },
      ];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtAbove1, tgtAbove2, tgtBelow1, tgtBelow2],
      });

      // Above1 is furthest above -> gets Top port
      const ptsTop = routeMap.get('Flow_Above1')!;
      expect(ptsTop[0]).toEqual({ x: 225, y: 200 });

      // Below2 is furthest below -> gets Bottom port
      const ptsBottom = routeMap.get('Flow_Below2')!;
      expect(ptsBottom[0]).toEqual({ x: 225, y: 250 });

      // Above2 and Below1 get staggered Right diamond-perimeter ports and stepX offsets
      const ptsR1 = routeMap.get('Flow_Above2')!;
      const ptsR2 = routeMap.get('Flow_Below1')!;
      expect(ptsR1[0]).toEqual({ x: 238, y: 213 });
      expect(ptsR2[0]).toEqual({ x: 238, y: 237 });
      expect(ptsR2[1].x).toBeGreaterThan(ptsR1[1].x);
    });

    it('routes right flow with entryX - exitX <= 100 using midpoint', () => {
      // exitX = 250, entryX = 300 (diff = 50 <= 100)
      const tgtClose: Bounds = { x: 300, y: 100, width: 100, height: 80 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'Flow_Close' }, targetBounds: tgtClose }];

      // Obstruct top so it must go right
      const blocker: Bounds = { x: 210, y: 120, width: 30, height: 30 };
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtClose, blocker],
      });

      const pts = routeMap.get('Flow_Close')!;
      expect(pts).toHaveLength(4);
      // midpoint between 250 and 300 is 275
      expect(pts[1].x).toBe(275);
    });

    it('disables bottom port when gateway has incoming feedback edge', () => {
      const tgtBelow: Bounds = { x: 400, y: 350, width: 100, height: 80 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'Flow_Below' }, targetBounds: tgtBelow }];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        hasIncomingFeedback: true,
      });

      const pts = routeMap.get('Flow_Below')!;
      // Bottom disabled -> exits Right
      expect(pts[0]).toEqual({ x: 250, y: 225 });
    });

    it('routes targets above and below when allBounds is omitted', () => {
      const tgtAbove: Bounds = { x: 400, y: 50, width: 100, height: 80 };
      const tgtBelow: Bounds = { x: 400, y: 350, width: 100, height: 80 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_Above' }, targetBounds: tgtAbove },
        { flow: { id: 'Flow_Below' }, targetBounds: tgtBelow },
      ];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
      });

      expect(routeMap.get('Flow_Above')).toBeDefined();
      expect(routeMap.get('Flow_Below')).toBeDefined();
    });

    it('handles backward and explicit feedback edges and disables bottom port for forward below flows', () => {
      // Backward target (target.x < gw.x + gw.width)
      const tgtBack: Bounds = { x: 50, y: 185, width: 100, height: 80 };
      const tgtBelow: Bounds = { x: 400, y: 350, width: 100, height: 80 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_Back' }, targetBounds: tgtBack, isFeedback: true },
        { flow: { id: 'Flow_Below' }, targetBounds: tgtBelow },
      ];

      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtBack, tgtBelow],
      });

      // Backward flow routed via orthogonal router
      const ptsBack = routeMap.get('Flow_Back')!;
      expect(ptsBack.length).toBeGreaterThanOrEqual(2);

      // Forward flow below routed via Right because hasOutgoingFeedback disabled bottom
      const ptsBelow = routeMap.get('Flow_Below')!;
      expect(ptsBelow[0]).toEqual({ x: 250, y: 225 });
    });

    it('routes to targetPort top directly when corridor is clear', () => {
      const tgt: Bounds = { x: 400, y: 300, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_TopTarget' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['bottom']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
        usedPorts,
      });
      const pts = routeMap.get('Flow_TopTarget')!;
      expect(pts).toHaveLength(3);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[1]).toEqual({ x: 425, y: 225 });
      expect(pts[2]).toEqual({ x: 425, y: 300 });
    });

    it('routes to targetPort top with collinear exitY and entryY', () => {
      const tgt: Bounds = { x: 400, y: 225, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_CollinearTop' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['bottom']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
        usedPorts,
      });
      const pts = routeMap.get('Flow_CollinearTop')!;
      expect(pts).toHaveLength(2);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[1]).toEqual({ x: 425, y: 225 });
    });

    it('routes to targetPort top via stepped path when direct corridor is obstructed above target', () => {
      const tgt: Bounds = { x: 400, y: 300, width: 50, height: 50 };
      const obstacle: Bounds = { x: 400, y: 50, width: 50, height: 200 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_SteppedTop' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['bottom']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, obstacle],
        usedPorts,
      });
      const pts = routeMap.get('Flow_SteppedTop')!;
      expect(pts).toHaveLength(5);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[4]).toEqual({ x: 425, y: 300 });
    });

    it('routes to targetPort top via stepped path without obstacle above target and entryX - exitX <= 100', () => {
      const tgt: Bounds = { x: 300, y: 300, width: 50, height: 50 };
      const blocker: Bounds = { x: 305, y: 220, width: 10, height: 20 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_SteppedTopNarrow' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['bottom']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, blocker],
        usedPorts,
      });
      const pts = routeMap.get('Flow_SteppedTopNarrow')!;
      expect(pts).toHaveLength(5);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      // entryX = 325, exitX = 250, entryX - exitX = 75 <= 100 -> stepX = 295
      expect(pts[1]).toEqual({ x: 295, y: 225 });
      // no obstacle above target -> gapY = entryY - 30 = 270
      expect(pts[2]).toEqual({ x: 295, y: 270 });
      expect(pts[3]).toEqual({ x: 325, y: 270 });
      expect(pts[4]).toEqual({ x: 325, y: 300 });
    });

    it('falls back to direct path when both direct and stepped corridors to target top are blocked', () => {
      const tgt: Bounds = { x: 400, y: 300, width: 50, height: 50 };
      const blocker1: Bounds = { x: 400, y: 50, width: 50, height: 200 };
      const blocker2: Bounds = { x: 250, y: 260, width: 100, height: 30 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_BlockedTop' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['bottom']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, blocker1, blocker2],
        usedPorts,
      });
      const pts = routeMap.get('Flow_BlockedTop')!;
      expect(pts).toHaveLength(3);
    });

    it('routes from bottomFlow to targetPort top', () => {
      const tgt: Bounds = { x: 400, y: 325, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_BottomToTop' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
      });
      const pts = routeMap.get('Flow_BottomToTop')!;
      expect(pts).toHaveLength(4);
      expect(pts[0]).toEqual({ x: 225, y: 250 });
      expect(pts[1]).toEqual({ x: 225, y: 288 });
      expect(pts[2]).toEqual({ x: 425, y: 288 });
      expect(pts[3]).toEqual({ x: 425, y: 325 });
    });

    it('falls back when routeOppositePortStep is obstructed for bottom to top flow', () => {
      const tgt: Bounds = { x: 400, y: 325, width: 50, height: 50 };
      const blocker: Bounds = { x: 300, y: 280, width: 30, height: 20 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_BottomToTopBlocked' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, blocker],
      });
      const pts = routeMap.get('Flow_BottomToTopBlocked')!;
      expect(pts.length).toBeGreaterThanOrEqual(3);
    });

    it('routes to targetPort bottom directly when corridor is clear', () => {
      const tgt: Bounds = { x: 400, y: 100, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_BottomTarget' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
        usedPorts,
      });
      const pts = routeMap.get('Flow_BottomTarget')!;
      expect(pts).toHaveLength(3);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[2]).toEqual({ x: 425, y: 150 });
    });

    it('routes to targetPort bottom with collinear exitY and entryY', () => {
      const tgt: Bounds = { x: 400, y: 175, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_CollinearBottom' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
        usedPorts,
      });
      const pts = routeMap.get('Flow_CollinearBottom')!;
      expect(pts).toHaveLength(2);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[1]).toEqual({ x: 425, y: 225 });
    });

    it('routes to targetPort bottom via stepped path when direct corridor is obstructed below target', () => {
      const tgt: Bounds = { x: 400, y: 100, width: 50, height: 50 };
      const obstacle: Bounds = { x: 400, y: 180, width: 50, height: 100 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_SteppedBottom' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, obstacle],
        usedPorts,
      });
      const pts = routeMap.get('Flow_SteppedBottom')!;
      expect(pts).toHaveLength(5);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      expect(pts[4]).toEqual({ x: 425, y: 150 });
    });

    it('routes to targetPort bottom via stepped path without obstacle below target and entryX - exitX <= 100', () => {
      const tgt: Bounds = { x: 300, y: 100, width: 50, height: 50 };
      const blocker: Bounds = { x: 305, y: 220, width: 10, height: 20 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_SteppedBottomNarrow' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, blocker],
        usedPorts,
      });
      const pts = routeMap.get('Flow_SteppedBottomNarrow')!;
      expect(pts).toHaveLength(5);
      expect(pts[0]).toEqual({ x: 250, y: 225 });
      // entryX = 325, exitX = 250, entryX - exitX = 75 <= 100 -> stepX = 295
      expect(pts[1]).toEqual({ x: 295, y: 225 });
      // no obstacle below target -> gapY = entryY + 30 = 150 + 30 = 180
      expect(pts[2]).toEqual({ x: 295, y: 180 });
      expect(pts[3]).toEqual({ x: 325, y: 180 });
      expect(pts[4]).toEqual({ x: 325, y: 150 });
    });

    it('falls back to direct path when both direct and stepped corridors to target bottom are blocked', () => {
      const tgt: Bounds = { x: 400, y: 100, width: 50, height: 50 };
      const blocker1: Bounds = { x: 400, y: 180, width: 50, height: 100 };
      const blocker2: Bounds = { x: 250, y: 160, width: 100, height: 30 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_BlockedBottom' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, blocker1, blocker2],
        usedPorts,
      });
      const pts = routeMap.get('Flow_BlockedBottom')!;
      expect(pts).toHaveLength(3);
    });

    it('routes from topFlow to targetPort bottom', () => {
      const tgt: Bounds = { x: 400, y: 75, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_TopToBottom' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
      });
      const pts = routeMap.get('Flow_TopToBottom')!;
      expect(pts).toHaveLength(4);
      expect(pts[0]).toEqual({ x: 225, y: 200 });
      expect(pts[1]).toEqual({ x: 225, y: 163 });
      expect(pts[2]).toEqual({ x: 425, y: 163 });
      expect(pts[3]).toEqual({ x: 425, y: 125 });
    });

    it('falls back when routeOppositePortStep is obstructed for top to bottom flow', () => {
      const tgt: Bounds = { x: 400, y: 75, width: 50, height: 50 };
      const blocker: Bounds = { x: 300, y: 155, width: 30, height: 20 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_TopToBottomBlocked' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt, blocker],
      });
      const pts = routeMap.get('Flow_TopToBottomBlocked')!;
      expect(pts.length).toBeGreaterThanOrEqual(3);
    });

    it('falls back to right port when target is above with targetPort bottom and vertical gap < 40', () => {
      const tgt: Bounds = { x: 350, y: 150, width: 50, height: 30 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_CloseAbove' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
      });
      const pts = routeMap.get('Flow_CloseAbove')!;
      expect(pts[0]).toEqual({ x: 250, y: 225 });
    });

    it('falls back to right port when target is below with targetPort top and vertical gap < 40', () => {
      const tgt: Bounds = { x: 350, y: 260, width: 50, height: 40 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_CloseBelow' }, targetBounds: tgt, targetPort: 'top' },
      ];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgt],
      });
      const pts = routeMap.get('Flow_CloseBelow')!;
      expect(pts[0]).toEqual({ x: 250, y: 225 });
    });

    it('routes right flow to target bottom using collinear flow midpoint when collinear flow exists', () => {
      const tgtCollinear: Bounds = { x: 450, y: 200, width: 50, height: 50 };
      const tgtBottom: Bounds = { x: 450, y: 100, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_Collinear' }, targetBounds: tgtCollinear },
        { flow: { id: 'Flow_ToBottom' }, targetBounds: tgtBottom, targetPort: 'bottom' },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtCollinear, tgtBottom],
        usedPorts,
      });
      const pts = routeMap.get('Flow_ToBottom')!;
      expect(pts[0]).toEqual({ x: 238, y: 213 });
      expect(pts[1].x).toBe(344);
    });

    it('routes direct right flow using collinear flow midpoint when collinear flow exists', () => {
      const tgtCollinear: Bounds = { x: 450, y: 200, width: 50, height: 50 };
      const tgtDirect: Bounds = { x: 450, y: 350, width: 50, height: 50 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'Flow_Collinear' }, targetBounds: tgtCollinear },
        { flow: { id: 'Flow_Direct' }, targetBounds: tgtDirect },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top', 'bottom']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, tgtCollinear, tgtDirect],
        usedPorts,
      });
      const pts = routeMap.get('Flow_Direct')!;
      expect(pts[0]).toEqual({ x: 238, y: 237 });
      expect(pts[1].x).toBe(354);
    });
  });

  describe('routeGatewayIncomingEdges', () => {
    it('routes collinear forward source via direct left with 0 bends', () => {
      const srcBounds: Bounds = { x: 50, y: 185, width: 100, height: 80 }; // center Y = 225
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_1' }, sourceBounds: srcBounds },
      ];

      const { routes, usedPorts } = routeGatewayIncomingEdges(flows, { gatewayBounds: gwBounds });
      const pts = routes.get('Flow_1')!;
      expect(pts).toHaveLength(2);
      expect(pts[0]).toEqual({ x: 150, y: 225 });
      expect(pts[1]).toEqual({ x: 200, y: 225 });
      expect(usedPorts.has('left')).toBe(true);
    });

    it('routes source above via direct top and source below via direct bottom', () => {
      const srcAbove: Bounds = { x: 50, y: 50, width: 100, height: 80 }; // center Y = 90
      const srcBelow: Bounds = { x: 50, y: 350, width: 100, height: 80 }; // center Y = 390
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Above' }, sourceBounds: srcAbove },
        { flow: { id: 'Flow_Below' }, sourceBounds: srcBelow },
      ];

      const { routes, usedPorts } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, srcAbove, srcBelow],
      });

      const ptsTop = routes.get('Flow_Above')!;
      expect(ptsTop).toHaveLength(3);
      expect(ptsTop[0]).toEqual({ x: 150, y: 90 });
      expect(ptsTop[1]).toEqual({ x: 225, y: 90 });
      expect(ptsTop[2]).toEqual({ x: 225, y: 200 }); // entry Top

      const ptsBottom = routes.get('Flow_Below')!;
      expect(ptsBottom).toHaveLength(3);
      expect(ptsBottom[0]).toEqual({ x: 150, y: 390 });
      expect(ptsBottom[1]).toEqual({ x: 225, y: 390 });
      expect(ptsBottom[2]).toEqual({ x: 225, y: 250 }); // entry Bottom

      expect(usedPorts.has('top')).toBe(true);
      expect(usedPorts.has('bottom')).toBe(true);
    });

    it('falls back to left port when top corridor is obstructed vertically', () => {
      const srcAbove: Bounds = { x: 50, y: 50, width: 100, height: 80 }; // center Y = 90
      const blocker: Bounds = { x: 210, y: 120, width: 30, height: 30 }; // blocks vertical corridor at x = 225
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Above' }, sourceBounds: srcAbove },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, srcAbove, blocker],
      });

      const pts = routes.get('Flow_Above')!;
      expect(pts).toHaveLength(4);
      expect(pts[3]).toEqual({ x: 200, y: 225 }); // enters Left
    });

    it('falls back to left port when horizontal corridor of top path is obstructed', () => {
      const srcAbove: Bounds = { x: 50, y: 50, width: 100, height: 80 }; // center Y = 90
      const blocker: Bounds = { x: 180, y: 80, width: 30, height: 30 }; // blocks horizontal corridor at y = 90
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Above' }, sourceBounds: srcAbove },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, srcAbove, blocker],
      });

      const pts = routes.get('Flow_Above')!;
      expect(pts).toHaveLength(4);
      expect(pts[3]).toEqual({ x: 200, y: 225 });
    });

    it('falls back to left port when bottom corridor is obstructed', () => {
      const srcBelow: Bounds = { x: 50, y: 350, width: 100, height: 80 }; // center Y = 390
      const blocker: Bounds = { x: 210, y: 280, width: 30, height: 30 }; // blocks vertical corridor at x = 225
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Below' }, sourceBounds: srcBelow },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, srcBelow, blocker],
      });

      const pts = routes.get('Flow_Below')!;
      expect(pts).toHaveLength(4);
      expect(pts[3]).toEqual({ x: 200, y: 225 });
    });

    it('sorts multiple above and multiple below sources and routes surplus to left port', () => {
      const wideGw: Bounds = { x: 350, y: 200, width: 50, height: 50 };
      const srcAbove1: Bounds = { x: 50, y: 20, width: 100, height: 80 }; // center Y = 60
      const srcAbove2: Bounds = { x: 50, y: 100, width: 100, height: 80 }; // center Y = 140
      const srcBelow1: Bounds = { x: 50, y: 300, width: 100, height: 80 }; // center Y = 340
      const srcBelow2: Bounds = { x: 50, y: 400, width: 100, height: 80 }; // center Y = 440

      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Above2' }, sourceBounds: srcAbove2 },
        { flow: { id: 'Flow_Above1' }, sourceBounds: srcAbove1 },
        { flow: { id: 'Flow_Below1' }, sourceBounds: srcBelow1 },
        { flow: { id: 'Flow_Below2' }, sourceBounds: srcBelow2 },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: wideGw,
        allBounds: [wideGw, srcAbove1, srcAbove2, srcBelow1, srcBelow2],
      });

      // Above1 is furthest above -> gets Top port
      const ptsTop = routes.get('Flow_Above1')!;
      expect(ptsTop[2]).toEqual({ x: 375, y: 200 });

      // Below2 is furthest below -> gets Bottom port
      const ptsBottom = routes.get('Flow_Below2')!;
      expect(ptsBottom[2]).toEqual({ x: 375, y: 250 });

      // Above2 and Below1 get staggered Left diamond-perimeter ports and stepX offsets
      const ptsL1 = routes.get('Flow_Above2')!;
      const ptsL2 = routes.get('Flow_Below1')!;
      expect(ptsL1[3]).toEqual({ x: 362, y: 213 });
      expect(ptsL2[3]).toEqual({ x: 362, y: 237 });
      expect(ptsL2[1].x).toBeLessThan(ptsL1[1].x);
    });

    it('routes left flow with entryX - exitX <= 100 using midpoint', () => {
      // exitX = 150, entryX = 200 (diff = 50 <= 100)
      const srcClose: Bounds = { x: 100, y: 100, width: 50, height: 50 }; // exitX = 150, center Y = 125
      const blocker: Bounds = { x: 210, y: 120, width: 30, height: 30 }; // block top so it enters Left
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Close' }, sourceBounds: srcClose },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, srcClose, blocker],
      });

      const pts = routes.get('Flow_Close')!;
      expect(pts).toHaveLength(4);
      expect(pts[1].x).toBe(175); // midpoint between 150 and 200
    });

    it('disables bottom port when gateway has incoming feedback edge', () => {
      const srcBelow: Bounds = { x: 50, y: 350, width: 100, height: 80 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Below' }, sourceBounds: srcBelow },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        hasIncomingFeedback: true,
      });

      const pts = routes.get('Flow_Below')!;
      expect(pts[3]).toEqual({ x: 200, y: 225 }); // enters Left
    });

    it('respects usedPorts when top or bottom is already claimed', () => {
      const srcAbove: Bounds = { x: 50, y: 50, width: 100, height: 80 };
      const srcBelow: Bounds = { x: 50, y: 350, width: 100, height: 80 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Above' }, sourceBounds: srcAbove },
        { flow: { id: 'Flow_Below' }, sourceBounds: srcBelow },
      ];

      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top', 'bottom']);
      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        usedPorts,
      });

      const ptsTop = routes.get('Flow_Above')!;
      const ptsBottom = routes.get('Flow_Below')!;
      expect(ptsTop[3]).toEqual({ x: 212, y: 213 });
      expect(ptsBottom[3]).toEqual({ x: 212, y: 237 });
    });

    it('routes sources above and below when allBounds is omitted', () => {
      const srcAbove: Bounds = { x: 50, y: 50, width: 100, height: 80 };
      const srcBelow: Bounds = { x: 50, y: 350, width: 100, height: 80 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Above' }, sourceBounds: srcAbove },
        { flow: { id: 'Flow_Below' }, sourceBounds: srcBelow },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
      });

      expect(routes.get('Flow_Above')).toBeDefined();
      expect(routes.get('Flow_Below')).toBeDefined();
    });

    it('handles backward and explicit feedback edges for incoming flows', () => {
      // Backward source: source is to the right of the gateway (src.x + width > gw.x)
      const srcBack: Bounds = { x: 300, y: 185, width: 100, height: 80 };
      const srcBelow: Bounds = { x: 50, y: 350, width: 100, height: 80 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_Back' }, sourceBounds: srcBack, isFeedback: true },
        { flow: { id: 'Flow_Below' }, sourceBounds: srcBelow },
      ];

      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
        allBounds: [gwBounds, srcBack, srcBelow],
      });

      const ptsBack = routes.get('Flow_Back')!;
      expect(ptsBack.length).toBeGreaterThanOrEqual(2);

      const ptsBelow = routes.get('Flow_Below')!;
      expect(ptsBelow[3]).toEqual({ x: 200, y: 225 }); // enters Left because feedback disabled bottom
    });

    it('handles backward feedback edge with undefined allBounds', () => {
      const srcBack: Bounds = { x: 300, y: 185, width: 100, height: 80 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'Flow_BackNoBounds' }, sourceBounds: srcBack, isFeedback: true },
      ];
      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gwBounds,
      });
      expect(routes.get('Flow_BackNoBounds')).toBeDefined();
    });

    it('routes right flow to top target port with collinear target', () => {
      const gw: Bounds = { x: 100, y: 100, width: 50, height: 50 }; // centerY = 125
      const collinearTgt: Bounds = { x: 300, y: 85, width: 100, height: 80 }; // centerY = 125
      const topTgt: Bounds = { x: 400, y: 200, width: 100, height: 80 };
      const obstacle: Bounds = { x: 430, y: 100, width: 40, height: 60 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'F_Collinear' }, targetBounds: collinearTgt },
        { flow: { id: 'F_RightTop' }, targetBounds: topTgt, targetPort: 'top' },
      ];
      const routes = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, collinearTgt, topTgt, obstacle],
        usedPorts: new Set(['top', 'bottom']),
      });
      expect(routes.get('F_RightTop')).toBeDefined();
    });

    it('routes right flow to top target port via stepped path without collinear flow', () => {
      const gw: Bounds = { x: 100, y: 100, width: 50, height: 50 }; // centerY = 125
      const topTgt: Bounds = { x: 400, y: 200, width: 100, height: 80 };
      const obstacle: Bounds = { x: 430, y: 100, width: 40, height: 60 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'F_RightTop' }, targetBounds: topTgt, targetPort: 'top' },
      ];
      const routes = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, topTgt, obstacle],
        usedPorts: new Set(['top', 'bottom']),
      });
      expect(routes.get('F_RightTop')).toBeDefined();
    });

    it('routes bottomFlow to targetPort bottom via gateway-to-gateway bypass', () => {
      const gw: Bounds = { x: 100, y: 100, width: 50, height: 50 };
      const tgt: Bounds = { x: 400, y: 100, width: 50, height: 50 };
      const obs: Bounds = { x: 200, y: 80, width: 100, height: 80 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'F1' }, targetBounds: { x: 200, y: 85, width: 100, height: 80 } },
        { flow: { id: 'F_Bypass' }, targetBounds: tgt, targetPort: 'bottom' },
      ];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, tgt, obs],
      });
      const pts = routeMap.get('F_Bypass')!;
      expect(pts).toHaveLength(4);
      expect(pts[0]).toEqual({ x: 125, y: 150 });
      expect(pts[3]).toEqual({ x: 425, y: 150 });
    });

    it('handles upward feedback edge in outgoing and marks top port as used', () => {
      const gw: Bounds = { x: 400, y: 100, width: 50, height: 50 };
      const tgt: Bounds = { x: 100, y: 100, width: 50, height: 50 };
      const host: Bounds = { x: 200, y: 100, width: 100, height: 80 };
      const bEvent: Bounds = { x: 232, y: 162, width: 36, height: 36 };
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'F_UpFeed' }, targetBounds: tgt, isFeedback: true },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>();
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, tgt, host, bEvent],
        usedPorts,
      });
      expect(usedPorts.has('top')).toBe(true);
      expect(routeMap.get('F_UpFeed')![0]).toEqual({ x: 425, y: 100 });
    });

    it('handles upward feedback edge in incoming and marks top port as used', () => {
      const gw: Bounds = { x: 100, y: 100, width: 50, height: 50 };
      const src: Bounds = { x: 400, y: 100, width: 50, height: 50 };
      const host: Bounds = { x: 200, y: 100, width: 100, height: 80 };
      const bEvent: Bounds = { x: 232, y: 162, width: 36, height: 36 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'F_InFeed' }, sourceBounds: src, isFeedback: true },
      ];
      const { routes, usedPorts } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, src, host, bEvent],
      });
      expect(usedPorts.has('top')).toBe(true);
      const pts = routes.get('F_InFeed')!;
      expect(pts[pts.length - 1]).toEqual({ x: 125, y: 100 });
    });

    it('handles incoming feedback edge that enters left and marks left port as used', () => {
      const gw: Bounds = { x: 200, y: 200, width: 50, height: 50 };
      const src: Bounds = { x: 400, y: 200, width: 50, height: 50 };
      const obsBelowGw: Bounds = { x: 215, y: 260, width: 20, height: 40 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'F_InLeft' }, sourceBounds: src, isFeedback: true },
      ];
      const { routes, usedPorts } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, src, obsBelowGw],
      });
      expect(usedPorts.has('left')).toBe(true);
      const pts = routes.get('F_InLeft')!;
      expect(pts[pts.length - 1]).toEqual({ x: 200, y: 225 });
    });

    it('routes incoming flow from center to bottom port when horizontal corridor is blocked and below is clear', () => {
      const gw: Bounds = { x: 500, y: 185, width: 50, height: 50 };
      const src: Bounds = { x: 100, y: 185, width: 50, height: 50 };
      const blocker: Bounds = { x: 300, y: 185, width: 50, height: 50 };
      const nonOverlapping: Bounds = { x: 50, y: 400, width: 40, height: 40 };
      const flows: GatewayIncomingFlowInfo[] = [{ flow: { id: 'F_DetourIn' }, sourceBounds: src }];
      const { routes, usedPorts } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, src, blocker, nonOverlapping],
      });
      expect(usedPorts.has('bottom')).toBe(true);
      const pts = routes.get('F_DetourIn')!;
      expect(pts[0]).toEqual({ x: 150, y: 210 });
      expect(pts[pts.length - 1]).toEqual({ x: 525, y: 235 });
    });

    it('routes incoming flow from activity bottom when horizontal corridor is blocked', () => {
      const gw: Bounds = { x: 500, y: 185, width: 50, height: 50 };
      const src: Bounds = { x: 100, y: 185, width: 100, height: 80 };
      const blocker: Bounds = { x: 300, y: 185, width: 50, height: 50 };
      const flows: GatewayIncomingFlowInfo[] = [{ flow: { id: 'F_ActDetour' }, sourceBounds: src }];
      const { routes, usedPorts } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, src, blocker],
      });
      expect(usedPorts.has('bottom')).toBe(true);
      const pts = routes.get('F_ActDetour')!;
      expect(pts[pts.length - 1]).toEqual({ x: 525, y: 235 });
    });

    it('shifts incoming left flow stepX when obstacle blocks vertical corridor', () => {
      const gw: Bounds = { x: 500, y: 300, width: 50, height: 50 };
      const src: Bounds = { x: 100, y: 100, width: 100, height: 80 };
      // Default stepX = 500 - 30 = 470. Obstacle straddles x=470 in y ∈ [140, 325]
      const blocker: Bounds = { x: 450, y: 200, width: 60, height: 50 };
      const flows: GatewayIncomingFlowInfo[] = [{ flow: { id: 'F_LeftShift' }, sourceBounds: src }];
      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, src, blocker],
        usedPorts: new Set(['top', 'bottom']),
      });
      const pts = routes.get('F_LeftShift')!;
      // Should shift before blocker: 450 - 20 = 430
      expect(pts[1].x).toBe(430);
      expect(pts[2].x).toBe(430);
    });

    it('keeps stepX when clearing vertical obstacle would push it behind source exit', () => {
      const gw: Bounds = { x: 500, y: 300, width: 50, height: 50 };
      const src: Bounds = { x: 100, y: 100, width: 100, height: 80 };
      // Blocker at x=210..480 covers stepX (470), candidate 210 - 20 = 190 <= exitX (200)
      const blocker: Bounds = { x: 210, y: 200, width: 270, height: 50 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'F_LeftNoShift' }, sourceBounds: src },
      ];
      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, src, blocker],
        usedPorts: new Set(['top', 'bottom']),
      });
      const pts = routes.get('F_LeftNoShift')!;
      expect(pts[1].x).toBe(470);
    });

    it('keeps stepX when clearing departure obstacle would push it behind source exit', () => {
      const gw: Bounds = { x: 500, y: 300, width: 50, height: 50 };
      const src: Bounds = { x: 100, y: 100, width: 100, height: 80 };
      // Blocker right after exitX (200): x=210..240, candidate 210 - 20 = 190 <= exitX (200)
      const blocker: Bounds = { x: 210, y: 120, width: 30, height: 40 };
      const flows: GatewayIncomingFlowInfo[] = [
        { flow: { id: 'F_DepNoShift' }, sourceBounds: src },
      ];
      const { routes } = routeGatewayIncomingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, src, blocker],
        usedPorts: new Set(['top', 'bottom']),
      });
      const pts = routes.get('F_DepNoShift')!;
      expect(pts[1].x).toBe(470);
    });

    it('routes direct bottom via stepped exit around an obstacle below the gateway', () => {
      const gw: Bounds = { x: 100, y: 100, width: 50, height: 50 };
      const tgt: Bounds = { x: 300, y: 250, width: 100, height: 80 };
      const blocker: Bounds = { x: 80, y: 200, width: 100, height: 80 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'F_Stepped' }, targetBounds: tgt }];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, tgt, blocker],
        usedPorts: new Set(['right']),
      });
      const pts = routeMap.get('F_Stepped')!;
      expect(pts).toHaveLength(5);
      expect(pts[0]).toEqual({ x: 125, y: 150 });
      expect(pts[1].y).toBe(175);
      expect(pts[4]).toEqual({ x: 300, y: 290 });
    });

    it('falls back when stepped bottom exit has insufficient horizontal space to target', () => {
      const gw: Bounds = { x: 100, y: 100, width: 50, height: 50 };
      const tgt: Bounds = { x: 150, y: 250, width: 100, height: 80 };
      const blocker: Bounds = { x: 80, y: 200, width: 100, height: 80 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'F_Fallback' }, targetBounds: tgt }];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, tgt, blocker],
        usedPorts: new Set(['right']),
      });
      const pts = routeMap.get('F_Fallback')!;
      expect(pts[0].x).toBe(150);
    });

    it('falls back when stepped bottom exit corridor is obstructed', () => {
      const gw: Bounds = { x: 100, y: 100, width: 50, height: 50 };
      const tgt: Bounds = { x: 300, y: 250, width: 100, height: 80 };
      const blocker: Bounds = { x: 80, y: 200, width: 100, height: 80 };
      const gapBlocker: Bounds = { x: 140, y: 165, width: 30, height: 20 };
      const flows: GatewayFlowInfo[] = [{ flow: { id: 'F_Blocked' }, targetBounds: tgt }];
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gw,
        allBounds: [gw, tgt, blocker, gapBlocker],
        usedPorts: new Set(['right']),
      });
      const pts = routeMap.get('F_Blocked')!;
      expect(pts[0].x).toBe(150);
    });
  });

  describe('findClearStepX', () => {
    it('returns baseStepX when vertical corridor is clear', () => {
      const step = findClearStepX(
        250,
        { exitX: 100, entryX: 400, span: { start: 100, end: 300 } },
        []
      );
      expect(step).toBe(250);
    });

    it('returns baseStepX when blockers array is empty', () => {
      const obstacles = [{ x: 500, y: 100, width: 50, height: 50 }];
      const step = findClearStepX(
        250,
        { exitX: 100, entryX: 400, span: { start: 100, end: 300 } },
        obstacles
      );
      expect(step).toBe(250);
    });

    it('returns leftCandidate when clear', () => {
      const obstacle = { x: 240, y: 150, width: 50, height: 50 };
      const step = findClearStepX(
        250,
        { exitX: 100, entryX: 400, span: { start: 100, end: 300 } },
        [obstacle]
      );
      expect(step).toBe(220);
    });

    it('returns rightCandidate when left candidate is blocked but right is clear', () => {
      const blocker = { x: 240, y: 150, width: 50, height: 50 };
      const leftBlocker = { x: 100, y: 150, width: 130, height: 50 };
      const step = findClearStepX(
        250,
        { exitX: 100, entryX: 400, span: { start: 100, end: 300 } },
        [blocker, leftBlocker]
      );
      expect(step).toBe(310);
    });

    it('returns baseStepX when all candidates are blocked', () => {
      const blocker = { x: 240, y: 150, width: 50, height: 50 };
      const leftBlocker = { x: 100, y: 150, width: 130, height: 50 };
      const rightBlocker = { x: 300, y: 150, width: 100, height: 50 };
      const step = findClearStepX(
        250,
        { exitX: 100, entryX: 400, span: { start: 100, end: 300 } },
        [blocker, leftBlocker, rightBlocker]
      );
      expect(step).toBe(250);
    });
  });

  describe('findClearIncomingStepX', () => {
    it('returns initialStepX when neither departure nor vertical corridor is blocked', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 100,
        entryY: 300,
        stepXOffset: 0,
        obstacles: [],
      });
      expect(step).toBe(470);
    });

    it('selects early candidate near source when departure is blocked and early corridor is clear', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 150,
        entryY: 300,
        stepXOffset: 0,
        obstacles: [{ x: 300, y: 130, width: 50, height: 40 }],
      });
      expect(step).toBe(120);
    });

    it('falls back to late candidate before blocker when early corridor is vertically blocked', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 150,
        entryY: 300,
        stepXOffset: 0,
        obstacles: [
          { x: 400, y: 130, width: 50, height: 40 },
          { x: 110, y: 180, width: 30, height: 40 },
        ],
      });
      expect(step).toBe(380);
    });

    it('uses early candidate as fallback when both candidates are vertically blocked but early fits in corridor', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 150,
        entryY: 300,
        stepXOffset: 0,
        obstacles: [
          { x: 400, y: 130, width: 50, height: 40 },
          { x: 110, y: 180, width: 30, height: 40 },
          { x: 370, y: 180, width: 30, height: 40 },
        ],
      });
      expect(step).toBe(120);
    });

    it('falls back to late candidate when early candidate exceeds maxSafeX and neither is vertically clear', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 150,
        entryY: 300,
        stepXOffset: 0,
        obstacles: [
          { x: 135, y: 130, width: 50, height: 40 },
          { x: 105, y: 180, width: 20, height: 40 },
        ],
      });
      expect(step).toBe(115);
    });

    it('returns initialStepX when blocking obstacle is too close to source', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 150,
        entryY: 300,
        stepXOffset: 0,
        obstacles: [{ x: 115, y: 130, width: 30, height: 40 }],
      });
      expect(step).toBe(470);
    });

    it('shifts before vertical obstacle when horizontal departure is clear but initialStepX is vertically blocked', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 100,
        entryY: 300,
        stepXOffset: 0,
        obstacles: [{ x: 450, y: 180, width: 40, height: 40 }],
      });
      expect(step).toBe(430);
    });

    it('preserves stepXOffset on candidate', () => {
      const step = findClearIncomingStepX(470, {
        exitX: 100,
        exitY: 150,
        entryY: 300,
        stepXOffset: 10,
        obstacles: [{ x: 300, y: 130, width: 50, height: 40 }],
      });
      expect(step).toBe(130);
    });

    it('staggers multiple center and same-side surplus right flows along the diamond face', () => {
      const flows: GatewayFlowInfo[] = [
        { flow: { id: 'F_C1' }, targetBounds: { x: 400, y: 185, width: 100, height: 80 } },
        { flow: { id: 'F_C2' }, targetBounds: { x: 400, y: 185, width: 100, height: 80 } },
        { flow: { id: 'F_C3' }, targetBounds: { x: 400, y: 185, width: 100, height: 80 } },
        { flow: { id: 'F_A1' }, targetBounds: { x: 400, y: 20, width: 100, height: 80 } },
        { flow: { id: 'F_A2' }, targetBounds: { x: 400, y: 110, width: 100, height: 80 } },
        { flow: { id: 'F_B1' }, targetBounds: { x: 400, y: 380, width: 100, height: 80 } },
        { flow: { id: 'F_B2' }, targetBounds: { x: 400, y: 290, width: 100, height: 80 } },
      ];
      const usedPorts = new Set<'top' | 'bottom' | 'left' | 'right'>(['top', 'bottom']);
      const routeMap = routeGatewayOutgoingEdges(flows, {
        gatewayBounds: gwBounds,
        usedPorts,
      });
      expect(routeMap.get('F_C1')![0]).toEqual({ x: 250, y: 225 });
      expect(routeMap.get('F_C2')![0].y).toBe(233);
      expect(routeMap.get('F_C3')![0].y).toBe(217);
      expect(routeMap.get('F_A1')![0].y).toBe(209);
      expect(routeMap.get('F_A2')![0].y).toBe(217);
      expect(routeMap.get('F_B1')![0].y).toBe(241);
      expect(routeMap.get('F_B2')![0].y).toBe(233);
    });

    it('offsets horizontal left-center feedback entry onto lower diamond face when unblocked, and falls back when blocked', () => {
      const gw: Bounds = { x: 400, y: 200, width: 50, height: 50 };
      const forwardSrc: Bounds = { x: 200, y: 200, width: 50, height: 50 };
      const belowSrc: Bounds = { x: 600, y: 350, width: 100, height: 80 };
      const belowBlocker: Bounds = { x: 400, y: 260, width: 50, height: 80 };

      // 1. Unblocked lower-left dock
      const unblockedRes = routeGatewayIncomingEdges(
        [
          { flow: { id: 'F_Fwd1' }, sourceBounds: forwardSrc },
          { flow: { id: 'F_FbClear' }, sourceBounds: belowSrc, isFeedback: true },
        ],
        {
          gatewayBounds: gw,
          allBounds: [gw, forwardSrc, belowSrc, belowBlocker],
        }
      );
      const ptsClear = unblockedRes.routes.get('F_FbClear')!;
      expect(ptsClear[ptsClear.length - 1]).toEqual({ x: 412, y: 237 });

      // 2. Blocked lower-left dock falls back to original center-left port
      const blockerAtDock: Bounds = { x: 385, y: 230, width: 10, height: 15 };
      const blockedRes = routeGatewayIncomingEdges(
        [
          { flow: { id: 'F_Fwd2' }, sourceBounds: forwardSrc },
          { flow: { id: 'F_FbBlocked' }, sourceBounds: belowSrc, isFeedback: true },
        ],
        {
          gatewayBounds: gw,
          allBounds: [gw, forwardSrc, belowSrc, belowBlocker, blockerAtDock],
        }
      );
      const ptsBlocked = blockedRes.routes.get('F_FbBlocked')!;
      expect(ptsBlocked[ptsBlocked.length - 1]).toEqual({ x: 400, y: 225 });

      // 3. Pre-existing left port also triggers feedback left-port offsetting even with no forward left flows
      const preExistingRes = routeGatewayIncomingEdges(
        [{ flow: { id: 'F_FbPre' }, sourceBounds: belowSrc, isFeedback: true }],
        {
          gatewayBounds: gw,
          allBounds: [gw, belowSrc, belowBlocker],
          usedPorts: new Set(['left']),
        }
      );
      const ptsPre = preExistingRes.routes.get('F_FbPre')!;
      expect(ptsPre[ptsPre.length - 1]).toEqual({ x: 412, y: 237 });
    });
  });
});
