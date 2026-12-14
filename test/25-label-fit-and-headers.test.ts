import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BpmnBuilder,
  LayoutEngine,
  layoutProcess,
  layoutProcessWithDiagnostics,
} from '../src/index';
import { layoutPathLabel, type PlacedEdge } from '../src/graph/label-layout';
import type { Bounds } from '../src/types';
import { scoreDiagram } from '../src/layout-metrics';
import {
  computeHeaderLabelLength,
  computeNodeDimensions,
  computeUniformActivityDimensions,
  countWrappedLines,
} from '../src/graph/text-fit';
import { expectSnapshotMatch } from './helpers/snapshot-helper';
import { measureLabelFit, readLaidOutShapes } from './helpers/label-fit-metrics';

const task = (name?: string) => ({ $type: 'bpmn:UserTask', name });
const process = (flowElements: any[]) => ({ flowElements });

const LONG_TASK =
  'Enter confirmed public-exam details and upload the final dissertation for printing approval';

describe('text-fit helpers', () => {
  it('counts wrapped lines greedily, breaking at spaces, hyphens and newlines', () => {
    expect(countWrappedLines('Short', 90)).toBe(1);
    expect(countWrappedLines('one\n\nthree', 90)).toBe(3);
    expect(countWrappedLines('Review application and propose preliminary examiners', 90)).toBe(5);
    expect(countWrappedLines('permission-to-print decision', 60)).toBeGreaterThan(
      countWrappedLines('permission-to-print decision', 200)
    );
  });

  it('sizes pool and lane headers so the label fits in two lines', () => {
    expect(computeHeaderLabelLength(undefined)).toBe(0);
    expect(computeHeaderLabelLength('  ')).toBe(0);
    expect(computeHeaderLabelLength('Customer')).toBeLessThanOrEqual(60);
    const name = 'Opponent — guide-derived, unobserved path';
    const length = computeHeaderLabelLength(name);
    expect(length % 10).toBe(0);
    expect(countWrappedLines(name, length)).toBeLessThanOrEqual(2);
    expect(countWrappedLines(name, length - 10)).toBeGreaterThan(2);

    // Multi-paragraph headers (>= 2 explicit newlines) must terminate once no
    // paragraph wraps further rather than looping forever.
    const threeLineLength = computeHeaderLabelLength('Line 1\nLine 2\nLine 3');
    expect(threeLineLength).toBeGreaterThan(0);
    expect(threeLineLength % 10).toBe(0);
    expect(countWrappedLines('Line 1\nLine 2\nLine 3', threeLineLength)).toBe(3);
  });

  it('keeps the default box for unlabeled, short and non-activity nodes', () => {
    expect(computeNodeDimensions(undefined)).toEqual({ width: 100, height: 80 });
    expect(computeNodeDimensions('bpmn:StartEvent', LONG_TASK)).toEqual({ width: 36, height: 36 });
    expect(computeNodeDimensions('bpmn:UserTask')).toEqual({ width: 100, height: 80 });
    expect(computeNodeDimensions('bpmn:UserTask', '  ')).toEqual({ width: 100, height: 80 });
    expect(computeNodeDimensions('bpmn:UserTask', 'Assign opponent')).toEqual({
      width: 100,
      height: 80,
    });
  });

  it('widens an activity before making it taller', () => {
    const wide = computeNodeDimensions('bpmn:Task', 'Maintain progress, studies, publications');
    expect(wide.width).toBeGreaterThan(100);
    expect(wide.height).toBe(80);
    const tall = computeNodeDimensions('bpmn:UserTask', LONG_TASK);
    expect(tall.width).toBe(140);
    expect(tall.height).toBeGreaterThan(80);
  });

  it('gives every activity the uniform size when one is given, and leaves other nodes alone', () => {
    const uniform = { width: 140, height: 100 };
    expect(computeNodeDimensions('bpmn:UserTask', 'Short', uniform)).toEqual(uniform);
    expect(computeNodeDimensions('bpmn:Task', undefined, uniform)).toEqual(uniform);
    expect(computeNodeDimensions('bpmn:EndEvent', 'Done', uniform)).toEqual({
      width: 36,
      height: 36,
    });
  });

  it('computes the uniform size from the largest label, including nested activities', () => {
    expect(computeUniformActivityDimensions([])).toEqual({ width: 100, height: 80 });
    expect(computeUniformActivityDimensions([{}, process([task('Short')])])).toEqual({
      width: 100,
      height: 80,
    });
    const nested = process([
      task('Short'),
      { $type: 'bpmn:StartEvent', name: LONG_TASK },
      { $type: 'bpmn:SubProcess', flowElements: [task(LONG_TASK)] },
    ]);
    expect(computeUniformActivityDimensions([nested])).toEqual(
      computeNodeDimensions('bpmn:UserTask', LONG_TASK)
    );
  });

  it('reserves room for the task-type icon only on tasks that draw one', () => {
    const name = 'Review and release the statement to the student now';
    const plain = computeNodeDimensions('bpmn:Task', name);
    const withIcon = computeNodeDimensions('bpmn:UserTask', name);
    expect(withIcon.width).toBe(plain.width);
    expect(withIcon.height).toBeGreaterThan(plain.height);
  });
});

describe('Long labels in collaborations with lanes', () => {
  const fixture = readFileSync(
    new URL('./fixtures/grant-review-collaboration.bpmn', import.meta.url),
    'utf8'
  );

  it('lays out the grant review collaboration cleanly', async () => {
    const { xml: resultXml, warnings } = await layoutProcessWithDiagnostics(fixture);
    expect(warnings.filter((w) => w.code === 'CONTAINER_OVERFLOW')).toEqual([]);
    const score = await scoreDiagram(resultXml);
    expect(score.isValid).toBe(true);
    expect(score.metrics.edgeCrossings).toBe(0);

    const { shapes } = await readLaidOutShapes(resultXml);
    const laneNodes: Record<string, string[]> = {
      Lane_Applicant: [
        'Start_CallOpens',
        'Task_DraftProposal',
        'Event_LettersDelivered',
        'Task_SignAgreement',
        'End_Awarded',
      ],
      Lane_Office: ['Task_CheckBudget', 'Task_SubmitApplication', 'Task_ReleaseFeedback'],
      Lane_Committee: ['Task_RequestReviews', 'Task_CollectReviews', 'Task_RankApplications'],
    };
    for (const [laneId, nodeIds] of Object.entries(laneNodes)) {
      const lane = shapes.get(laneId)!;
      for (const nodeId of nodeIds) {
        const b = shapes.get(nodeId)!;
        expect(b.y).toBeGreaterThanOrEqual(lane.y + 20);
        expect(b.y + b.height).toBeLessThanOrEqual(lane.y + lane.height - 20);
      }
    }

    const officeLane = shapes.get('Lane_Office')!;
    const officeTask = shapes.get('Task_CheckBudget')!;
    const topGap = officeTask.y - officeLane.y;
    const botGap = officeLane.y + officeLane.height - (officeTask.y + officeTask.height);
    expect(Math.abs(topGap - botGap)).toBeLessThanOrEqual(1);

    expectSnapshotMatch(resultXml, '25-grant-review-collaboration');
  });

  it('pushes subsequent lanes (including subprocess children) down and centers expanded lanes', async () => {
    const builder = new BpmnBuilder('Proc_TwoLanePool');
    builder
      .addParticipant('Pool_Lanes', 'Proc_TwoLanePool', 'Workflow')
      .addStartEvent('Start_1', 'Start')
      .addTask('Task_1', 'Review')
      .addSubProcess('Sub_2', 'Execute', (sub) => {
        sub
          .addStartEvent('Sub_Start')
          .addTask('Sub_Task', 'Handle')
          .addEndEvent('Sub_End')
          .addSequenceFlow('Sub_F1', 'Sub_Start', 'Sub_Task')
          .addSequenceFlow('Sub_F2', 'Sub_Task', 'Sub_End');
      })
      .addEndEvent('End_1', 'Done')
      .addSequenceFlow('F1', 'Start_1', 'Task_1')
      .addSequenceFlow('F2', 'Task_1', 'Sub_2')
      .addSequenceFlow('F3', 'Sub_2', 'End_1')
      .addLane(
        'Lane_HeaderTall',
        ['Start_1', 'Task_1'],
        'Research services office / grants coordination team and institutional review board'
      )
      .addLane('Lane_SubProcess', ['Sub_2', 'End_1'], 'Execution');

    const { xml, warnings } = await layoutProcessWithDiagnostics(await builder.toXml());
    expect(warnings.filter((w) => w.code === 'CONTAINER_OVERFLOW')).toEqual([]);
    const score = await scoreDiagram(xml);
    expect(score.isValid).toBe(true);

    const { shapes } = await readLaidOutShapes(xml);
    const lane1 = shapes.get('Lane_HeaderTall')!;
    const task1 = shapes.get('Task_1')!;
    const lane1TopGap = task1.y - lane1.y;
    const lane1BotGap = lane1.y + lane1.height - (task1.y + task1.height);
    expect(Math.abs(lane1TopGap - lane1BotGap)).toBeLessThanOrEqual(1);

    const lane2 = shapes.get('Lane_SubProcess')!;
    const sub2 = shapes.get('Sub_2')!;
    const subTask = shapes.get('Sub_Task')!;
    expect(sub2.y).toBeGreaterThanOrEqual(lane2.y + 20);
    expect(sub2.y + sub2.height).toBeLessThanOrEqual(lane2.y + lane2.height - 20);
    expect(subTask.y).toBeGreaterThanOrEqual(sub2.y);
    expect(subTask.y + subTask.height).toBeLessThanOrEqual(sub2.y + sub2.height);
  });

  it('re-routes edges when a standalone process shifts a lane downward', async () => {
    const builder = new BpmnBuilder('Proc_StandaloneShifted');
    builder
      .addStartEvent('S1')
      .addTask('T1', 'Prepare')
      .addTask('T2', 'Approve')
      .addEndEvent('E1')
      .addSequenceFlow('F1', 'S1', 'T1')
      .addSequenceFlow('F2', 'T1', 'T2')
      .addSequenceFlow('F3', 'T2', 'E1')
      .addLane(
        'Lane_First',
        ['S1', 'T1'],
        'Research services office / grants coordination team and institutional review board'
      )
      .addLane('Lane_Second', ['T2', 'E1'], 'Committee');

    const { xml, warnings } = await layoutProcessWithDiagnostics(await builder.toXml());
    expect(warnings.filter((w) => w.code === 'CONTAINER_OVERFLOW')).toEqual([]);
    const score = await scoreDiagram(xml);
    expect(score.isValid).toBe(true);

    const { shapes } = await readLaidOutShapes(xml);
    const lane2 = shapes.get('Lane_Second')!;
    const t2 = shapes.get('T2')!;
    const e1 = shapes.get('E1')!;
    expect(t2.y).toBeGreaterThanOrEqual(lane2.y + 20);
    expect(t2.y + t2.height).toBeLessThanOrEqual(lane2.y + lane2.height - 20);
    expect(e1.x + e1.width).toBeLessThanOrEqual(lane2.x + lane2.width);

    const t2CenterY = t2.y + t2.height / 2;
    const f3Match = xml.match(
      /<bpmndi:BPMNEdge[^>]*bpmnElement="F3"[^>]*>[\s\S]*?<di:waypoint x="\d+" y="(\d+)"/
    );
    expect(Number(f3Match![1])).toBe(t2CenterY);
  });

  it('vertically centers a single-lane pool expanded by a tall pool header', async () => {
    const builder = new BpmnBuilder('Proc_SingleTallPool');
    builder
      .addParticipant(
        'Pool_Tall',
        'Proc_SingleTallPool',
        'External expert reviewer — invited by the funding committee, unobserved path with extra details'
      )
      .addStartEvent('S1')
      .addTask('T1', 'Review')
      .addEndEvent('E1')
      .addSequenceFlow('SF1', 'S1', 'T1')
      .addSequenceFlow('SF2', 'T1', 'E1')
      .addLane('Lane_Only', ['S1', 'T1', 'E1'], 'Reviewer');

    const { xml, warnings } = await layoutProcessWithDiagnostics(await builder.toXml());
    expect(warnings.filter((w) => w.code === 'CONTAINER_OVERFLOW')).toEqual([]);
    const { shapes } = await readLaidOutShapes(xml);
    const lane = shapes.get('Lane_Only')!;
    const taskShape = shapes.get('T1')!;
    const topGap = taskShape.y - lane.y;
    const botGap = lane.y + lane.height - (taskShape.y + taskShape.height);
    expect(lane.height).toBeGreaterThan(120);
    expect(Math.abs(topGap - botGap)).toBeLessThanOrEqual(1);
  });

  it('keeps every activity at the default 100x80 size by default', async () => {
    for (const options of [undefined, { normalizeActivitySizes: false }]) {
      const layout = await readLaidOutShapes(await layoutProcess(fixture, options));
      const sizes = new Set(
        [...layout.shapes]
          .filter(([id]) => id.startsWith('Task_'))
          .map(([, b]) => `${b.width}x${b.height}`)
      );
      expect([...sizes]).toEqual(['100x80']);
      const fit = measureLabelFit(layout);
      expect(fit.overflowingHeaders).toEqual([]);
      expect(fit.labelsInHeaderBand).toEqual([]);
      expect(layout.labels.size).toBeGreaterThan(0);
    }
  });

  it('gives every activity the same stretched size when fitActivityLabels is true', async () => {
    const layout = await readLaidOutShapes(
      await layoutProcess(fixture, { fitActivityLabels: true })
    );
    const sizes = new Set(
      [...layout.shapes]
        .filter(([id]) => id.startsWith('Task_'))
        .map(([, b]) => `${b.width}x${b.height}`)
    );
    expect([...sizes]).toHaveLength(1);
    expect(layout.shapes.get('Task_DraftProposal')!.width).toBeGreaterThan(100);
    expect(measureLabelFit(layout)).toEqual({
      overflowingHeaders: [],
      overflowingTasks: [],
      labelsInHeaderBand: [],
    });
  });

  it('sizes each activity to its own label when fitActivityLabels is true and normalizeActivitySizes is false', async () => {
    const xml = await layoutProcess(fixture, {
      fitActivityLabels: true,
      normalizeActivitySizes: false,
    });
    const layout = await readLaidOutShapes(xml);
    const sizes = new Set(
      [...layout.shapes]
        .filter(([id]) => id.startsWith('Task_'))
        .map(([, b]) => `${b.width}x${b.height}`)
    );
    expect(sizes.size).toBeGreaterThan(1);
    expect(measureLabelFit(layout).overflowingTasks).toEqual([]);
  });

  it('does not leak resolved activityDimensions across calls on a reused LayoutEngine instance', async () => {
    const engine = new LayoutEngine({ fitActivityLabels: true });

    const longBuilder = new BpmnBuilder('Proc_LongLabels');
    longBuilder
      .addStartEvent('S_Long')
      .addTask('T_Long', LONG_TASK)
      .addEndEvent('E_Long')
      .addSequenceFlow('F_L1', 'S_Long', 'T_Long')
      .addSequenceFlow('F_L2', 'T_Long', 'E_Long');

    const shortBuilder = new BpmnBuilder('Proc_ShortLabels');
    shortBuilder
      .addStartEvent('S_Short')
      .addTask('T_Short', 'Go')
      .addEndEvent('E_Short')
      .addSequenceFlow('F_S1', 'S_Short', 'T_Short')
      .addSequenceFlow('F_S2', 'T_Short', 'E_Short');

    const longLayout = await readLaidOutShapes(await engine.layout(await longBuilder.toXml()));
    const shortLayout = await readLaidOutShapes(await engine.layout(await shortBuilder.toXml()));

    expect(longLayout.shapes.get('T_Long')!.width).toBeGreaterThan(100);
    expect(shortLayout.shapes.get('T_Short')).toMatchObject({ width: 100, height: 80 });
  });

  it('reports what does not fit when a diagram keeps its own cramped shapes', () => {
    const cramped = {
      shapes: new Map([
        ['Pool', { x: 0, y: 0, width: 500, height: 60 }],
        ['Task', { x: 100, y: 0, width: 100, height: 80 }],
        ['Event', { x: 200, y: 0, width: 36, height: 36 }],
      ]),
      labels: new Map([['Event', { x: 10, y: 10, width: 40, height: 14 }]]),
      names: new Map([
        ['Pool', 'A pool name that is far too long to wrap into two lines of sixty pixels'],
        ['Task', LONG_TASK],
        ['Event', 'Done'],
      ]),
      types: new Map([
        ['Pool', 'bpmn:Participant'],
        ['Task', 'bpmn:UserTask'],
        ['Event', 'bpmn:EndEvent'],
      ]),
    };
    expect(measureLabelFit(cramped)).toEqual({
      overflowingHeaders: ['Pool'],
      overflowingTasks: ['Task'],
      labelsInHeaderBand: ['Event'],
    });
  });
});

describe('Pool headers without lanes', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs_Long" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collab_Long">
    <bpmn:participant id="Pool_Long" name="External expert reviewer — invited by the funding committee, unobserved path" processRef="Proc_Long" />
    <bpmn:participant id="Pool_Box" name="Funder portal operated by the national research council office" />
    <bpmn:messageFlow id="MF_1" sourceRef="Task_1" targetRef="Pool_Box" />
  </bpmn:collaboration>
  <bpmn:process id="Proc_Long" isExecutable="false">
    <bpmn:startEvent id="Start_1" name="Begin" />
    <bpmn:task id="Task_1" name="Work" />
    <bpmn:sequenceFlow id="SF_1" sourceRef="Start_1" targetRef="Task_1" />
  </bpmn:process>
</bpmn:definitions>`;

  it('grows a pool and a black-box pool to fit a long name and centers the content', async () => {
    const { shapes, names } = await readLaidOutShapes(await layoutProcess(xml));
    for (const id of ['Pool_Long', 'Pool_Box']) {
      expect(countWrappedLines(names.get(id)!, shapes.get(id)!.height)).toBeLessThanOrEqual(2);
    }
    expect(shapes.get('Pool_Box')!.height).toBeGreaterThan(60);
    const pool = shapes.get('Pool_Long')!;
    const box = shapes.get('Task_1')!;
    const above = box.y - pool.y;
    const below = pool.y + pool.height - (box.y + box.height);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(10);
  });
});

const poolAt = (y: number) => ({
  element: { $type: 'bpmn:Participant' },
  bounds: { x: 0, y, width: 1000, height: 100 },
});
const verticalAt200 = (top: number, bottom: number) => [
  { x: 200, y: top },
  { x: 200, y: bottom },
];

describe('Message flow labels between pools', () => {
  const pools = [poolAt(0), poolAt(160), poolAt(320)];

  function labelOf(
    waypoints: Array<{ x: number; y: number }>,
    ctx: { pools?: typeof pools; placedLabels?: Bounds[] } = { pools }
  ): Bounds {
    const edge: PlacedEdge = {
      element: { $type: 'bpmn:MessageFlow', id: 'MF', name: 'Notification' },
      waypoints,
    };
    layoutPathLabel(edge, ctx.placedLabels ?? [], { shapes: [], edges: [edge], pools: ctx.pools });
    return edge.labelBounds!;
  }

  it('centers labels of flows leaving the same pool in the gap below it', () => {
    const short = labelOf([
      { x: 200, y: 100 },
      { x: 200, y: 160 + 50 },
    ]);
    const long = labelOf([
      { x: 600, y: 100 },
      { x: 600, y: 320 + 50 },
    ]);
    expect(short.y).toBe(long.y);
    expect(short.y).toBe(Math.round((100 + 160 - short.height) / 2));
    expect(short.x).toBeGreaterThan(200);
  });

  it('uses the gap below the upper pool of the flow, wherever it ends', () => {
    const label = labelOf([
      { x: 200, y: 260 },
      { x: 200, y: 320 },
    ]);
    expect(label.y).toBe(Math.round((260 + 320 - label.height) / 2));
  });

  it('moves to the other side of the flow when the near side is taken', () => {
    const label = labelOf(
      [
        { x: 200, y: 100 },
        { x: 200, y: 160 },
      ],
      { pools, placedLabels: [{ x: 205, y: 100, width: 300, height: 60 }] }
    );
    expect(label.x + label.width).toBeLessThan(200);
    expect(label.y).toBe(Math.round((100 + 160 - label.height) / 2));
  });

  it('falls back to the flow midpoint when no gap applies or fits', () => {
    const midpoint = (label: Bounds, top: number, bottom: number) =>
      expect(Math.abs(label.y + label.height / 2 - (top + bottom) / 2)).toBeLessThanOrEqual(1);

    midpoint(labelOf(verticalAt200(330, 410)), 330, 410); // last pool: nothing below it
    midpoint(labelOf(verticalAt200(130, 150), { pools }), 130, 150); // starts between pools
    midpoint(labelOf(verticalAt200(200, 300), { pools: undefined }), 200, 300); // no pools known
    const short = labelOf(verticalAt200(100, 110)); // segment doesn't reach the gap's center
    expect(Math.abs(short.y + short.height / 2 - 105)).toBeLessThanOrEqual(1);
    const blocked = labelOf(verticalAt200(100, 300), {
      pools,
      placedLabels: [
        { x: 205, y: 100, width: 300, height: 60 },
        { x: -300, y: 100, width: 495, height: 60 },
      ],
    });
    expect(blocked.y).not.toBe(Math.round((100 + 160 - blocked.height) / 2));
  });
});
