import { describe, expect, it } from 'vitest';
import { BpmnBuilder, BpmnModdle, layoutProcess, scoreDiagram } from '../src/index';
import { expectImageSnapshotMatch } from './helpers/snapshot-helper';

describe('Iteration 28: Lane-contained feedback loops', () => {
  it('keeps an intra-lane feedback loop inside its own swimlane without crossing into neighboring lanes', async () => {
    const builder = new BpmnBuilder('Proc_Main');
    builder
      .addParticipant('Pool_Main', 'Proc_Main', 'Order Processing')
      .addStartEvent('Start_1', 'Received')
      .addExclusiveGateway('Merge_Draft', 'Entry')
      .addTask('Task_Draft', 'Draft Request')
      .addExclusiveGateway('Split_Review', 'Valid?')
      .addTask('Task_Amend', 'Amend Request')
      .addTask('Task_Approve', 'Approve Request')
      .addTask('Task_Settle', 'Settle Invoice')
      .addEndEvent('End_1', 'Settled')
      .addLane(
        'Lane_FrontOffice',
        ['Start_1', 'Merge_Draft', 'Task_Draft', 'Split_Review', 'Task_Amend', 'Task_Approve'],
        'Front Office'
      )
      .addLane('Lane_BackOffice', ['Task_Settle', 'End_1'], 'Accounts Payable')
      .addSequenceFlow('F1', 'Start_1', 'Merge_Draft')
      .addSequenceFlow('F2', 'Merge_Draft', 'Task_Draft')
      .addSequenceFlow('F3', 'Task_Draft', 'Split_Review')
      .addSequenceFlow({
        id: 'F_Ok',
        sourceRef: 'Split_Review',
        targetRef: 'Task_Approve',
        name: 'Yes',
      })
      .addSequenceFlow({
        id: 'F_Rev',
        sourceRef: 'Split_Review',
        targetRef: 'Task_Amend',
        name: 'Revise',
      })
      .addSequenceFlow({
        id: 'F_Loop',
        sourceRef: 'Task_Amend',
        targetRef: 'Merge_Draft',
        name: 'Resubmit',
      })
      .addSequenceFlow('F4', 'Task_Approve', 'Task_Settle')
      .addSequenceFlow('F5', 'Task_Settle', 'End_1');

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);

    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);

    const moddle = new BpmnModdle();
    const { rootElement } = await moddle.fromXML(resultXml);
    const defs = rootElement as any;
    const plane = defs.diagrams[0].plane;
    const lane1 = plane.planeElement.find((el: any) => el.bpmnElement?.id === 'Lane_FrontOffice');
    const loopEdge = plane.planeElement.find((el: any) => el.bpmnElement?.id === 'F_Loop');

    for (const wp of loopEdge.waypoint) {
      expect(wp.y).toBeGreaterThanOrEqual(lane1.bounds.y);
      expect(wp.y).toBeLessThanOrEqual(lane1.bounds.y + lane1.bounds.height);
    }

    expectImageSnapshotMatch(resultXml, '28-intra-lane-feedback-loop');
  });
});
