import { describe, expect, it } from 'vitest';
import { BpmnBuilder, BpmnModdle, layoutProcess, scoreDiagram } from '../src/index';
import { expectImageSnapshotMatch } from './helpers/snapshot-helper';

function findShape(plane: any, id: string): any {
  return plane.planeElement.find((el: any) => el.bpmnElement?.id === id && el.bounds);
}

function findEdge(plane: any, id: string): any {
  return plane.planeElement.find((el: any) => el.bpmnElement?.id === id && el.waypoint);
}

describe('Iteration 31: Intra-lane dummy lane propagation and feedback left-port offset', () => {
  it('keeps bumped boundary-handler terminal end events aligned in lower lanes and offsets feedback left ports', async () => {
    const builder = new BpmnBuilder('Proc_Main');
    builder
      .addParticipant('Pool_Main', 'Proc_Main', 'Order Operations')
      .addStartEvent('Start_1', 'Start')
      .addExclusiveGateway('Split_Work', 'Check Path')
      .addTask('Task_S1', 'Step One')
      .addTask('Task_S2', 'Step Two')
      .addTask('Task_Audit', 'Run Audit')
      .addBoundaryEvent({
        id: 'Bnd_Warn',
        attachedToRef: 'Task_Audit',
        name: 'Audit Issue',
        eventDefinitionType: 'bpmn:MessageEventDefinition',
        cancelActivity: true,
      })
      .addTask('Task_HandleWarn', 'Handle Warning')
      .addEndEvent('End_Warn', 'Warning Logged')
      .addExclusiveGateway('Merge_Long', 'Audit Sync')
      .addTask('Task_PreLoop', 'Prepare Delivery')
      .addBoundaryEvent({
        id: 'Bnd_Hold',
        attachedToRef: 'Task_PreLoop',
        name: 'Customs Hold',
        eventDefinitionType: 'bpmn:EscalationEventDefinition',
        cancelActivity: false,
      })
      .addTask('Task_HoldEsc', 'File Customs')
      .addEndEvent('End_Hold', 'Customs Filed')
      .addTask('Task_LeadIn', 'Assign Carrier')
      .addExclusiveGateway('Merge_Loop', 'Delivery Entry')
      .addTask('Task_Cycle', 'Attempt Delivery')
      .addExclusiveGateway('Split_Loop', 'Delivered?')
      .addEndEvent('End_Done', 'Delivered')
      .addTask('Task_Retry', 'Reschedule Delivery')
      .addLane('Lane_Upper', ['Start_1'], 'Intake')
      .addLane(
        'Lane_Lower',
        [
          'Split_Work',
          'Task_S1',
          'Task_S2',
          'Task_Audit',
          'Bnd_Warn',
          'Task_HandleWarn',
          'End_Warn',
          'Merge_Long',
          'Task_PreLoop',
          'Bnd_Hold',
          'Task_HoldEsc',
          'End_Hold',
          'Task_LeadIn',
          'Merge_Loop',
          'Task_Cycle',
          'Split_Loop',
          'End_Done',
          'Task_Retry',
        ],
        'Operations'
      )
      .addSequenceFlow('F1', 'Start_1', 'Split_Work')
      .addSequenceFlow('F_Main1', 'Split_Work', 'Task_S1')
      .addSequenceFlow('F_Main2', 'Task_S1', 'Task_S2')
      .addSequenceFlow('F_Main3', 'Task_S2', 'Merge_Long')
      .addSequenceFlow('F_Alt1', 'Split_Work', 'Task_Audit')
      .addSequenceFlow('F_Alt2', 'Task_Audit', 'Merge_Long')
      .addSequenceFlow('F_Warn', 'Bnd_Warn', 'Task_HandleWarn')
      .addSequenceFlow('F_WarnEnd', 'Task_HandleWarn', 'End_Warn')
      .addSequenceFlow('F_ToPre', 'Merge_Long', 'Task_PreLoop')
      .addSequenceFlow('F_Hold', 'Bnd_Hold', 'Task_HoldEsc')
      .addSequenceFlow('F_HoldEnd', 'Task_HoldEsc', 'End_Hold')
      .addSequenceFlow('F_PreToLead', 'Task_PreLoop', 'Task_LeadIn')
      .addSequenceFlow('F_LeadToMerge', 'Task_LeadIn', 'Merge_Loop')
      .addSequenceFlow('F_Cycle', 'Merge_Loop', 'Task_Cycle')
      .addSequenceFlow('F_Split', 'Task_Cycle', 'Split_Loop')
      .addSequenceFlow({
        id: 'F_Done',
        sourceRef: 'Split_Loop',
        targetRef: 'End_Done',
        name: 'Yes',
      })
      .addSequenceFlow({
        id: 'F_ToRetry',
        sourceRef: 'Split_Loop',
        targetRef: 'Task_Retry',
        name: 'No',
      })
      .addSequenceFlow({
        id: 'F_Retry',
        sourceRef: 'Task_Retry',
        targetRef: 'Merge_Loop',
        name: 'Retry',
      });

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);

    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);
    expect(score.metrics.collinearEdgeOverlaps).toBe(0);
    expect(score.metrics.edgeCrossings).toBeLessThanOrEqual(1);

    const moddle = new BpmnModdle();
    const { rootElement } = await moddle.fromXML(resultXml);
    const plane = (rootElement as any).diagrams[0].plane;

    const handleWarn = findShape(plane, 'Task_HandleWarn');
    const endWarn = findShape(plane, 'End_Warn');
    const warnEndEdge = findEdge(plane, 'F_WarnEnd');
    const handleCenterY = handleWarn.bounds.y + handleWarn.bounds.height / 2;
    const endCenterY = endWarn.bounds.y + endWarn.bounds.height / 2;

    expect(Math.abs(endCenterY - handleCenterY)).toBeLessThanOrEqual(2);
    expect(warnEndEdge.waypoint).toHaveLength(2);

    const mergeLoop = findShape(plane, 'Merge_Loop');
    const retryEdge = findEdge(plane, 'F_Retry');
    const retryLast = retryEdge.waypoint[retryEdge.waypoint.length - 1];
    const mergeCenterY = mergeLoop.bounds.y + mergeLoop.bounds.height / 2;

    expect(retryLast.y).toBeGreaterThan(mergeCenterY);

    expectImageSnapshotMatch(resultXml, '31-lane-terminal-and-feedback-port');
  });
});
