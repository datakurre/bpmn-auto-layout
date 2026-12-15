import { describe, expect, it } from 'vitest';
import { BpmnBuilder, BpmnModdle, layoutProcess, scoreDiagram } from '../src/index';
import { expectImageSnapshotMatch } from './helpers/snapshot-helper';

function findShape(plane: any, id: string): any {
  return plane.planeElement.find((el: any) => el.bpmnElement?.id === id && el.bounds);
}

describe('Iteration 32: Vertical-pull branch ordering and re-merging boundary priority', () => {
  it('orders terminating horizontal branches above cross-lane and downward feedback branches in swimlanes', async () => {
    const builder = new BpmnBuilder('Proc_Main');
    builder
      .addParticipant('Pool_Main', 'Proc_Main', 'Customer Procurement')
      .addStartEvent('Start_1', 'Start')
      .addExclusiveGateway('Merge_Revise', 'Draft Entry')
      .addTask('Task_Submit', 'Submit Order')
      .addEventBasedGateway('Gw_Wait', 'Await Vendor')
      .addIntermediateCatchEvent('Catch_Confirm', 'Confirmed', 'bpmn:MessageEventDefinition')
      .addParallelGateway('Fork_Settle', 'Fork Settle')
      .addTask('Task_Ship', 'Receive Goods')
      .addTask('Task_Bill', 'Process Invoice')
      .addParallelGateway('Join_All', 'Sync')
      .addEndEvent('End_Main', 'Completed')
      .addIntermediateCatchEvent('Catch_Revise', 'Revision Needed', 'bpmn:MessageEventDefinition')
      .addTask('Task_Edit', 'Amend Order')
      .addIntermediateCatchEvent('Catch_Timeout', '48h Timer', 'bpmn:TimerEventDefinition')
      .addTask('Task_Escalate', 'Send Escalation')
      .addEndEvent('End_Timeout', 'Escalated')
      .addLane(
        'Lane_Main',
        [
          'Start_1',
          'Merge_Revise',
          'Task_Submit',
          'Gw_Wait',
          'Catch_Confirm',
          'Fork_Settle',
          'Task_Ship',
          'Join_All',
          'End_Main',
          'Catch_Revise',
          'Task_Edit',
          'Catch_Timeout',
          'Task_Escalate',
          'End_Timeout',
        ],
        'Procurement'
      )
      .addLane('Lane_AP', ['Task_Bill'], 'Accounts Payable')
      .addSequenceFlow('F1', 'Start_1', 'Merge_Revise')
      .addSequenceFlow('F2', 'Merge_Revise', 'Task_Submit')
      .addSequenceFlow('F3', 'Task_Submit', 'Gw_Wait')
      // Document order places cross-lane fork first, feedback loop second, horizontal timer third
      .addSequenceFlow('F_WaitConfirm', 'Gw_Wait', 'Catch_Confirm')
      .addSequenceFlow('F_ConfirmFork', 'Catch_Confirm', 'Fork_Settle')
      .addSequenceFlow('F_Ship', 'Fork_Settle', 'Task_Ship')
      .addSequenceFlow('F_ToAP', 'Fork_Settle', 'Task_Bill')
      .addSequenceFlow('F_ShipJoin', 'Task_Ship', 'Join_All')
      .addSequenceFlow('F_APJoin', 'Task_Bill', 'Join_All')
      .addSequenceFlow('F_EndMain', 'Join_All', 'End_Main')
      .addSequenceFlow('F_WaitRevise', 'Gw_Wait', 'Catch_Revise')
      .addSequenceFlow('F_ReviseEdit', 'Catch_Revise', 'Task_Edit')
      .addSequenceFlow({
        id: 'F_Loop',
        sourceRef: 'Task_Edit',
        targetRef: 'Merge_Revise',
        name: 'Resubmit',
      })
      .addSequenceFlow('F_WaitTimeout', 'Gw_Wait', 'Catch_Timeout')
      .addSequenceFlow('F_TimeoutEsc', 'Catch_Timeout', 'Task_Escalate')
      .addSequenceFlow('F_TimeoutEnd', 'Task_Escalate', 'End_Timeout');

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);

    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);
    expect(score.metrics.collinearEdgeOverlaps).toBe(0);
    expect(score.metrics.edgeCrossings).toBe(0);

    const moddle = new BpmnModdle();
    const { rootElement } = await moddle.fromXML(resultXml);
    const plane = (rootElement as any).diagrams[0].plane;

    const timeoutShape = findShape(plane, 'Catch_Timeout');
    const confirmShape = findShape(plane, 'Catch_Confirm');
    const reviseShape = findShape(plane, 'Catch_Revise');

    expect(timeoutShape.bounds.y).toBeLessThan(confirmShape.bounds.y);
    expect(timeoutShape.bounds.y).toBeLessThan(reviseShape.bounds.y);

    expectImageSnapshotMatch(resultXml, '32-event-gateway-branch-ordering');
  });

  it('orders re-merging boundary handler targets above terminating boundary handler targets', async () => {
    const builder = new BpmnBuilder('Proc_Boundary');
    builder
      .addStartEvent('Start_1', 'Start')
      .addSubProcess('Sub_Process', 'Process Order', (sub) => {
        sub
          .addStartEvent('Sub_Start', 'Begin')
          .addTask('Sub_Task', 'Fulfill Item')
          .addEndEvent('Sub_End', 'Done')
          .addSequenceFlow('SF1', 'Sub_Start', 'Sub_Task')
          .addSequenceFlow('SF2', 'Sub_Task', 'Sub_End');
      })
      // Terminating boundary declared before re-merging boundary
      .addBoundaryEvent({
        id: 'Bnd_Fatal',
        attachedToRef: 'Sub_Process',
        name: 'Critical Error',
        eventDefinitionType: 'bpmn:ErrorEventDefinition',
        cancelActivity: true,
      })
      .addTask('Task_Rollback', 'Rollback Order')
      .addEndEvent('End_Failed', 'Failed', 'bpmn:ErrorEventDefinition')
      .addBoundaryEvent({
        id: 'Bnd_Delay',
        attachedToRef: 'Sub_Process',
        name: 'SLA Delay',
        eventDefinitionType: 'bpmn:TimerEventDefinition',
        cancelActivity: false,
      })
      .addTask('Task_Alert', 'Notify Delay')
      .addExclusiveGateway('Merge_Post', 'Complete')
      .addEndEvent('End_Ok', 'Done')
      .addSequenceFlow('F1', 'Start_1', 'Sub_Process')
      .addSequenceFlow('F_Main', 'Sub_Process', 'Merge_Post')
      .addSequenceFlow('F_End', 'Merge_Post', 'End_Ok')
      .addSequenceFlow('F_Fatal', 'Bnd_Fatal', 'Task_Rollback')
      .addSequenceFlow('F_FatalEnd', 'Task_Rollback', 'End_Failed')
      .addSequenceFlow('F_Delay', 'Bnd_Delay', 'Task_Alert')
      .addSequenceFlow('F_DelayMerge', 'Task_Alert', 'Merge_Post');

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);

    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);
    expect(score.metrics.collinearEdgeOverlaps).toBe(0);
    expect(score.metrics.edgeCrossings).toBe(0);

    const moddle = new BpmnModdle();
    const { rootElement } = await moddle.fromXML(resultXml);
    const plane = (rootElement as any).diagrams[0].plane;

    const alertShape = findShape(plane, 'Task_Alert');
    const rollbackShape = findShape(plane, 'Task_Rollback');
    expect(alertShape.bounds.y).toBeLessThan(rollbackShape.bounds.y);

    expectImageSnapshotMatch(resultXml, '32-dual-boundary-remerge-ordering');
  });

  it('orders upward-pulling branches above mixed and intra-lane branches in multi-lane splits', async () => {
    const builder = new BpmnBuilder('Proc_ThreeLane');
    builder
      .addParticipant('Pool_Main', 'Proc_ThreeLane', 'Three Lane Split')
      .addStartEvent('Start_1', 'Start')
      .addExclusiveGateway('Split_Mid', 'Route')
      .addTask('Task_Stay', 'Handle Locally')
      .addParallelGateway('Split_Mixed', 'Mixed Split')
      .addTask('Task_UpLeaf', 'Escalate Top')
      .addTask('Task_DownLeaf', 'Archive Bottom')
      .addTask('Task_UpDirect', 'Top Lane Review')
      .addEndEvent('End_Top', 'Top Done')
      .addEndEvent('End_Mid', 'Mid Done')
      .addEndEvent('End_Bot', 'Bot Done')
      .addLane('Lane_Top', ['Task_UpDirect', 'Task_UpLeaf', 'End_Top'], 'Top')
      .addLane(
        'Lane_Mid',
        ['Start_1', 'Split_Mid', 'Split_Mixed', 'Task_Stay', 'End_Mid'],
        'Middle'
      )
      .addLane('Lane_Bot', ['Task_DownLeaf', 'End_Bot'], 'Bottom')
      .addSequenceFlow('F_In', 'Start_1', 'Split_Mid')
      // Mixed up+down branch declared first, stay branch second, pure-up branch third
      .addSequenceFlow('F_ToMixed', 'Split_Mid', 'Split_Mixed')
      .addSequenceFlow('F_MixedUp', 'Split_Mixed', 'Task_UpLeaf')
      .addSequenceFlow('F_MixedDown', 'Split_Mixed', 'Task_DownLeaf')
      .addSequenceFlow('F_UpEnd', 'Task_UpLeaf', 'End_Top')
      .addSequenceFlow('F_DownEnd', 'Task_DownLeaf', 'End_Bot')
      .addSequenceFlow('F_ToStay', 'Split_Mid', 'Task_Stay')
      .addSequenceFlow('F_StayEnd', 'Task_Stay', 'End_Mid')
      .addSequenceFlow('F_ToUp', 'Split_Mid', 'Task_UpDirect')
      .addSequenceFlow('F_UpDirectEnd', 'Task_UpDirect', 'End_Top');

    const resultXml = await layoutProcess(await builder.toXml());
    const score = await scoreDiagram(resultXml);
    expect(score.isValid).toBe(true);
    expect(score.hardViolations.shapeOverlaps).toBe(0);
    expect(score.hardViolations.edgeShapeCrossings).toBe(0);
    expect(score.hardViolations.nonOrthogonalSegments).toBe(0);

    const moddle = new BpmnModdle();
    const { rootElement } = await moddle.fromXML(resultXml);
    const plane = (rootElement as any).diagrams[0].plane;
    const mixedShape = findShape(plane, 'Split_Mixed');
    const stayShape = findShape(plane, 'Task_Stay');
    expect(mixedShape.bounds.y).toBeLessThan(stayShape.bounds.y);
  });

  it('covers re-join priority comparator in both directions, string attachedToRef, and internal graph cycles', async () => {
    const { DirectedGraph } = await import('../src/graph/graph');
    const { assignCoordinates } = await import('../src/graph/coordinate-assignment');

    // Case A: re-merging boundary target declared BEFORE terminating boundary target + string attachedToRef + attach/cycle in reachability
    const graphA = new DirectedGraph();
    graphA.addNode('Host', { $type: 'bpmn:Task' }, 0);
    graphA.addNode('BndRejoin', { $type: 'bpmn:BoundaryEvent', attachedToRef: 'Host' }, 1);
    graphA.addNode('BndTerm', { $type: 'bpmn:BoundaryEvent', attachedToRef: 'Host' }, 2);
    graphA.addNode('HandlerRejoin', { $type: 'bpmn:Task' }, 1);
    graphA.addNode('HandlerTerm', { $type: 'bpmn:Task' }, 2);
    graphA.addNode('Join', { $type: 'bpmn:ExclusiveGateway' }, 3);
    graphA.addNode('SubBnd', { $type: 'bpmn:BoundaryEvent', attachedToRef: 'HandlerRejoin' }, 4);
    graphA.addEdge({ id: 'a1', source: 'Host', target: 'BndRejoin', kind: 'attach', data: null });
    graphA.addEdge({ id: 'a2', source: 'Host', target: 'BndTerm', kind: 'attach', data: null });
    graphA.addEdge({
      id: 'a3',
      source: 'HandlerRejoin',
      target: 'SubBnd',
      kind: 'attach',
      data: null,
    });
    graphA.addEdge({ id: 'e1', source: 'Host', target: 'Join', kind: 'sequence', data: null });
    graphA.addEdge({
      id: 'e2',
      source: 'BndRejoin',
      target: 'HandlerRejoin',
      kind: 'sequence',
      data: null,
    });
    graphA.addEdge({
      id: 'e3',
      source: 'BndTerm',
      target: 'HandlerTerm',
      kind: 'sequence',
      data: null,
    });
    graphA.addEdge({
      id: 'e4',
      source: 'HandlerRejoin',
      target: 'Join',
      kind: 'sequence',
      data: null,
    });
    graphA.addEdge({ id: 'back', source: 'Join', target: 'Host', kind: 'sequence', data: null });

    const ranksA = new Map([
      ['Host', 0],
      ['BndRejoin', 1],
      ['BndTerm', 1],
      ['HandlerRejoin', 2],
      ['HandlerTerm', 2],
      ['Join', 3],
      ['SubBnd', 2],
    ]);
    const boundsA = assignCoordinates(graphA, ranksA);
    expect(boundsA.get('HandlerRejoin')!.y).toBeLessThan(boundsA.get('HandlerTerm')!.y);

    // Case B: reverse comparison order + diamond inside branch pull BFS
    const graphB = new DirectedGraph();
    graphB.addNode('Split', { $type: 'bpmn:ExclusiveGateway' }, 0);
    graphB.addNode('B1', { $type: 'bpmn:Task' }, 1);
    graphB.addNode('B1C', { $type: 'bpmn:Task' }, 2);
    graphB.addNode('B1D', { $type: 'bpmn:Task' }, 3);
    graphB.addNode('B1E', { $type: 'bpmn:Task' }, 4);
    graphB.addNode('B2', { $type: 'bpmn:Task' }, 5);
    graphB.addEdge({
      id: 's1',
      source: 'Split',
      target: 'B1',
      kind: 'sequence',
      data: null,
      order: 0,
    });
    graphB.addEdge({
      id: 's2',
      source: 'Split',
      target: 'B2',
      kind: 'sequence',
      data: null,
      order: 1,
    });
    graphB.addEdge({
      id: 'd1',
      source: 'B1',
      target: 'B1C',
      kind: 'sequence',
      data: null,
      order: 0,
    });
    graphB.addEdge({
      id: 'd2',
      source: 'B1',
      target: 'B1D',
      kind: 'sequence',
      data: null,
      order: 1,
    });
    graphB.addEdge({
      id: 'd3',
      source: 'B1C',
      target: 'B1E',
      kind: 'sequence',
      data: null,
      order: 0,
    });
    graphB.addEdge({
      id: 'd4',
      source: 'B1D',
      target: 'B1E',
      kind: 'sequence',
      data: null,
      order: 0,
    });

    const ranksB = new Map([
      ['Split', 0],
      ['B1', 1],
      ['B2', 1],
      ['B1C', 2],
      ['B1D', 2],
      ['B1E', 3],
    ]);
    const nodeToLane = new Map([
      ['Split', 0],
      ['B1', 0],
      ['B2', 0],
      ['B1C', 0],
      ['B1D', 0],
      ['B1E', 0],
    ]);
    const boundsB = assignCoordinates(graphB, ranksB, { nodeToLane });
    expect(boundsB.get('B1')!.y).toBeLessThan(boundsB.get('B2')!.y);
  });
});
