import { describe, expect, it } from 'vitest';
import { BpmnBuilder, BpmnModdle, layoutProcess, scoreDiagram } from '../src/index';
import { expectImageSnapshotMatch } from './helpers/snapshot-helper';

describe('Iteration 26: Collinear edge overlap prevention & multi-edge gateway ports', () => {
  it('staggers compensation association horizontal channels so parallel associations do not fuse', async () => {
    const builder = new BpmnBuilder();
    builder
      .addStartEvent('Start_1')
      .addTask('Task_Pre', 'Validate Account')
      .addBoundaryEvent({
        id: 'Bnd_CompPre',
        attachedToRef: 'Task_Pre',
        eventDefinitionType: 'bpmn:CompensateEventDefinition',
      })
      .addCompensationSubProcess('Comp_Pre', 'Rollback Account Validation', (sub) => {
        sub
          .addStartEvent('CP_Start')
          .addTask('CP_Task', 'Reset Account')
          .addEndEvent('CP_End')
          .addSequenceFlow('CPF_1', 'CP_Start', 'CP_Task')
          .addSequenceFlow('CPF_2', 'CP_Task', 'CP_End');
      })
      .addTask('Task_Hold', 'Authorize Hold')
      .addBoundaryEvent({
        id: 'Bnd_CompHold',
        attachedToRef: 'Task_Hold',
        eventDefinitionType: 'bpmn:CompensateEventDefinition',
      })
      .addCompensationTask('Comp_ReleaseHold', 'Release Hold')
      .addTask('Task_Capture', 'Capture Funds')
      .addBoundaryEvent({
        id: 'Bnd_CompCapture',
        attachedToRef: 'Task_Capture',
        eventDefinitionType: 'bpmn:CompensateEventDefinition',
      })
      .addCompensationTask('Comp_Refund', 'Refund Capture')
      .addTask('Task_Post1', 'Post Journal')
      .addTask('Task_Post2', 'Archive Receipt')
      .addEndEvent('End_1')
      .addSequenceFlow('F0', 'Start_1', 'Task_Pre')
      .addSequenceFlow('F1', 'Task_Pre', 'Task_Hold')
      .addSequenceFlow('F2', 'Task_Hold', 'Task_Capture')
      .addSequenceFlow('F3', 'Task_Capture', 'Task_Post1')
      .addSequenceFlow('F4', 'Task_Post1', 'Task_Post2')
      .addSequenceFlow('F5', 'Task_Post2', 'End_1')
      .addAssociation('Assoc_Pre', 'Bnd_CompPre', 'Comp_Pre')
      .addAssociation('Assoc_Hold', 'Bnd_CompHold', 'Comp_ReleaseHold')
      .addAssociation('Assoc_Capture', 'Bnd_CompCapture', 'Comp_Refund');

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);

    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);
    expect(score.metrics.collinearEdgeOverlaps).toBe(0);

    const moddle = new BpmnModdle();
    const { rootElement } = await moddle.fromXML(resultXml);
    const defs = rootElement as any;
    const plane = defs.diagrams[0].plane;
    const assocHold = plane.planeElement.find((el: any) => el.bpmnElement?.id === 'Assoc_Hold');
    const assocCapture = plane.planeElement.find(
      (el: any) => el.bpmnElement?.id === 'Assoc_Capture'
    );
    expect(assocHold.waypoint.length).toBeGreaterThanOrEqual(4);
    expect(assocCapture.waypoint.length).toBeGreaterThanOrEqual(4);
    expect(assocHold.waypoint[1].y).not.toBe(assocCapture.waypoint[1].y);

    expectImageSnapshotMatch(resultXml, '26-compensation-channel-stagger');
  });

  it('staggers diamond ports on a 4-way gateway split and join without collinear stub overlaps', async () => {
    const builder = new BpmnBuilder();
    builder
      .addStartEvent('Start_1')
      .addExclusiveGateway('Split_4', 'Tier?')
      .addTask('Task_1', 'Express')
      .addTask('Task_2', 'Standard')
      .addTask('Task_3', 'Custom')
      .addTask('Task_4', 'Manual')
      .addExclusiveGateway('Join_4', 'Merged')
      .addEndEvent('End_1')
      .addSequenceFlow('F_Start', 'Start_1', 'Split_4')
      .addSequenceFlow({ id: 'F_Out1', sourceRef: 'Split_4', targetRef: 'Task_1', name: 'A' })
      .addSequenceFlow({ id: 'F_Out2', sourceRef: 'Split_4', targetRef: 'Task_2', name: 'B' })
      .addSequenceFlow({ id: 'F_Out3', sourceRef: 'Split_4', targetRef: 'Task_3', name: 'C' })
      .addSequenceFlow({ id: 'F_Out4', sourceRef: 'Split_4', targetRef: 'Task_4', name: 'D' })
      .addSequenceFlow('F_In1', 'Task_1', 'Join_4')
      .addSequenceFlow('F_In2', 'Task_2', 'Join_4')
      .addSequenceFlow('F_In3', 'Task_3', 'Join_4')
      .addSequenceFlow('F_In4', 'Task_4', 'Join_4')
      .addSequenceFlow('F_End', 'Join_4', 'End_1');

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);

    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);
    expect(score.metrics.collinearEdgeOverlaps).toBe(0);

    expectImageSnapshotMatch(resultXml, '26-four-way-gateway-ports');
  });
});
