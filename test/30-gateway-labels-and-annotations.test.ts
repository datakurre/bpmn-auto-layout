import { describe, expect, it } from 'vitest';
import { boxesOverlap, BpmnBuilder, BpmnModdle, layoutProcess, scoreDiagram } from '../src/index';
import { expectImageSnapshotMatch } from './helpers/snapshot-helper';

describe('Iteration 30: High-degree gateway labels & word-safe text annotations', () => {
  it('avoids label overlaps on labeled 4-way gateway branches and widens annotations for long words', async () => {
    const builder = new BpmnBuilder();
    builder
      .addStartEvent('Start_1', 'Start')
      .addTask('Task_Draft', 'Draft Request')
      .addExclusiveGateway('Split_Tier', 'Priority Tier?')
      .addTask('Task_Vip', 'VIP Express')
      .addTask('Task_Std', 'Standard Flow')
      .addTask('Task_Custom', 'Custom Flow')
      .addTask('Task_Inc', 'Incomplete')
      .addExclusiveGateway('Join_Tier', 'Done')
      .addEndEvent('End_1', 'Complete')
      .addTextAnnotation('Note_Policy', 'Orders above $25k require CFO countersignature')
      .addAssociation('Assoc_Policy', 'Note_Policy', 'Task_Draft')
      .addSequenceFlow('F_Start', 'Start_1', 'Task_Draft')
      .addSequenceFlow('F_ToSplit', 'Task_Draft', 'Split_Tier')
      .addSequenceFlow({
        id: 'F_Vip',
        sourceRef: 'Split_Tier',
        targetRef: 'Task_Vip',
        name: 'VIP Express',
      })
      .addSequenceFlow({
        id: 'F_Std',
        sourceRef: 'Split_Tier',
        targetRef: 'Task_Std',
        name: 'Standard',
      })
      .addSequenceFlow({
        id: 'F_Custom',
        sourceRef: 'Split_Tier',
        targetRef: 'Task_Custom',
        name: 'Enterprise Custom',
      })
      .addSequenceFlow({
        id: 'F_Inc',
        sourceRef: 'Split_Tier',
        targetRef: 'Task_Inc',
        name: 'Incomplete',
      })
      .addSequenceFlow('J1', 'Task_Vip', 'Join_Tier')
      .addSequenceFlow('J2', 'Task_Std', 'Join_Tier')
      .addSequenceFlow('J3', 'Task_Custom', 'Join_Tier')
      .addSequenceFlow('J4', 'Task_Inc', 'Join_Tier')
      .addSequenceFlow('F_End', 'Join_Tier', 'End_1');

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
    const noteShape = plane.planeElement.find((el: any) => el.bpmnElement?.id === 'Note_Policy');
    expect(noteShape.bounds.width).toBeGreaterThan(100);

    const labels = plane.planeElement
      .filter((el: any) => el.label?.bounds)
      .map((el: any) => ({ id: el.bpmnElement?.id, bounds: el.label.bounds }));
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        expect(boxesOverlap(labels[i].bounds, labels[j].bounds)).toBe(false);
      }
    }

    expectImageSnapshotMatch(resultXml, '30-four-way-gateway-labels-and-annotation');
  });
});
