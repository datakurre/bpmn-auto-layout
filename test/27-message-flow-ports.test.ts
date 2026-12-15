import { describe, expect, it } from 'vitest';
import { BpmnBuilder, BpmnModdle, layoutProcess, scoreDiagram } from '../src/index';
import { expectImageSnapshotMatch } from './helpers/snapshot-helper';

describe('Iteration 27: Message-flow top/bottom ports', () => {
  it('exits upward message flows from top perimeter instead of sharing right sequence-flow port', async () => {
    const builder = new BpmnBuilder('Proc_Buyer');
    builder
      .addParticipant('Pool_Buyer', 'Proc_Buyer', 'Buyer')
      .addStartEvent('Buyer_Start')
      .addTask('Buyer_Await', 'Receive Invoice', 'bpmn:ReceiveTask')
      .addEndEvent('Buyer_End')
      .addSequenceFlow('BF_1', 'Buyer_Start', 'Buyer_Await')
      .addSequenceFlow('BF_2', 'Buyer_Await', 'Buyer_End')
      .addProcess('Proc_Seller')
      .addParticipant('Pool_Seller', 'Proc_Seller', 'Seller')
      .addStartEvent('Seller_Start')
      .addParallelGateway('Seller_Fork', 'Fork')
      .addTask('Seller_Upper', 'Review Terms')
      .addTask('Seller_SendInvoice', 'Send Invoice', 'bpmn:SendTask')
      .addParallelGateway('Seller_Join', 'Join')
      .addEndEvent('Seller_End')
      .addLane(
        'Lane_SellerReview',
        ['Seller_Start', 'Seller_Fork', 'Seller_Upper', 'Seller_Join', 'Seller_End'],
        'Review'
      )
      .addLane('Lane_SellerBilling', ['Seller_SendInvoice'], 'Billing')
      .addSequenceFlow('SF_1', 'Seller_Start', 'Seller_Fork')
      .addSequenceFlow('SF_2', 'Seller_Fork', 'Seller_Upper')
      .addSequenceFlow('SF_3', 'Seller_Fork', 'Seller_SendInvoice')
      .addSequenceFlow('SF_4', 'Seller_Upper', 'Seller_Join')
      .addSequenceFlow('SF_5', 'Seller_SendInvoice', 'Seller_Join')
      .addSequenceFlow('SF_6', 'Seller_Join', 'Seller_End')
      .addMessageFlow({
        id: 'MF_Invoice',
        sourceRef: 'Seller_SendInvoice',
        targetRef: 'Buyer_Await',
        name: 'Commercial Invoice',
      });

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
    const sendShape = plane.planeElement.find(
      (el: any) => el.bpmnElement?.id === 'Seller_SendInvoice'
    );
    const msgEdge = plane.planeElement.find((el: any) => el.bpmnElement?.id === 'MF_Invoice');

    expect(msgEdge.waypoint[0].y).toBe(sendShape.bounds.y);
    expect(msgEdge.waypoint[0].x).toBeGreaterThanOrEqual(sendShape.bounds.x);
    expect(msgEdge.waypoint[0].x).toBeLessThanOrEqual(sendShape.bounds.x + sendShape.bounds.width);

    expectImageSnapshotMatch(resultXml, '27-message-flow-top-bottom-ports');
  });
});
