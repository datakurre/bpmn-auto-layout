import { describe, expect, it } from 'vitest';
import { BpmnBuilder, BpmnModdle, layoutProcess, scoreDiagram } from '../src/index';
import { expectImageSnapshotMatch } from './helpers/snapshot-helper';

describe('Iteration 29: Boundary-aware upward loop routing', () => {
  it('routes a retry loop upward over a task carrying a bottom boundary event even with upper lanes', async () => {
    const builder = new BpmnBuilder('Proc_Main');
    builder
      .addParticipant('Pool_Main', 'Proc_Main', 'Logistics')
      .addStartEvent('Start_1', 'Start')
      .addTask('Task_Prepare', 'Prepare Dispatch')
      .addExclusiveGateway('Merge_Retry', 'Await Handoff')
      .addTask('Task_Verify', 'Verify Compliance')
      .addBoundaryEvent({
        id: 'Bnd_Sla',
        attachedToRef: 'Task_Verify',
        name: '2h SLA',
        eventDefinitionType: 'bpmn:TimerEventDefinition',
        cancelActivity: false,
      })
      .addTask('Task_Ping', 'Ping Operations')
      .addExclusiveGateway('Split_Retry', 'Verified?')
      .addExclusiveGateway('Join_Done', 'Cleared')
      .addEndEvent('End_1', 'Done')
      .addLane('Lane_Planning', ['Start_1', 'Task_Prepare', 'End_1'], 'Planning')
      .addLane(
        'Lane_Ops',
        ['Merge_Retry', 'Task_Verify', 'Bnd_Sla', 'Task_Ping', 'Split_Retry', 'Join_Done'],
        'Operations'
      )
      .addSequenceFlow('F1', 'Start_1', 'Task_Prepare')
      .addSequenceFlow('F2', 'Task_Prepare', 'Merge_Retry')
      .addSequenceFlow('F3', 'Merge_Retry', 'Task_Verify')
      .addSequenceFlow('F4', 'Task_Verify', 'Split_Retry')
      .addSequenceFlow({
        id: 'F_Ok',
        sourceRef: 'Split_Retry',
        targetRef: 'Join_Done',
        name: 'Yes',
      })
      .addSequenceFlow({
        id: 'F_Retry',
        sourceRef: 'Split_Retry',
        targetRef: 'Merge_Retry',
        name: 'Retry',
      })
      .addSequenceFlow('F_Esc', 'Bnd_Sla', 'Task_Ping')
      .addSequenceFlow('F_EscJoin', 'Task_Ping', 'Join_Done')
      .addSequenceFlow('F5', 'Join_Done', 'End_1');

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);

    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);
    expect(score.metrics.edgeCrossings).toBe(0);
    expect(score.metrics.collinearEdgeOverlaps).toBe(0);

    const moddle = new BpmnModdle();
    const { rootElement } = await moddle.fromXML(resultXml);
    const defs = rootElement as any;
    const plane = defs.diagrams[0].plane;
    const splitShape = plane.planeElement.find((el: any) => el.bpmnElement?.id === 'Split_Retry');
    const retryEdge = plane.planeElement.find((el: any) => el.bpmnElement?.id === 'F_Retry');

    expect(retryEdge.waypoint[0].y).toBeLessThanOrEqual(splitShape.bounds.y);

    expectImageSnapshotMatch(resultXml, '29-retry-loop-with-boundary-in-lower-lane');
  });
});
