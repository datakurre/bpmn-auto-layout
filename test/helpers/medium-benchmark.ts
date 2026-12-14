import { BpmnBuilder } from '../../src/bpmn-builder';
import { countDiagramElements, type ScaledProcessResult } from './scale-motifs';

function findElementById(definitions: any, id: string): any {
  const queue: any[] = [...(definitions.rootElements || [])];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== 'object') {
      continue;
    }
    if (current.id === id) {
      return current;
    }
    for (const key of ['flowElements', 'artifacts', 'participants', 'messageFlows']) {
      if (Array.isArray(current[key])) {
        queue.push(...current[key]);
      }
    }
  }
  return undefined;
}

function addBlackBoxParticipant(builder: BpmnBuilder, id: string, name: string): void {
  builder.addCollaboration();
  const moddle = builder.getModdle();
  const collab = builder.getDefinitions().rootElements[0];
  const participant = moddle.create('bpmn:Participant', { id, name });
  collab.participants.push(participant);
}

function addCondition(builder: BpmnBuilder, flowId: string, body: string): void {
  const flow = findElementById(builder.getDefinitions(), flowId);
  if (flow) {
    flow.conditionExpression = builder.getModdle().create('bpmn:FormalExpression', { body });
  }
}

function setDefaultFlow(builder: BpmnBuilder, gatewayId: string, flowId: string): void {
  const defs = builder.getDefinitions();
  const gateway = findElementById(defs, gatewayId);
  const flow = findElementById(defs, flowId);
  if (gateway && flow) {
    gateway.default = flow;
  }
}

function attachDataInput(
  builder: BpmnBuilder,
  ids: { id: string; sourceId: string; taskId: string }
): void {
  const defs = builder.getDefinitions();
  const task = findElementById(defs, ids.taskId);
  const source = findElementById(defs, ids.sourceId);
  if (!task || !source) {
    return;
  }
  if (!task.dataInputAssociations) {
    task.dataInputAssociations = [];
  }
  const dia = builder.getModdle().create('bpmn:DataInputAssociation', {
    id: ids.id,
    sourceRef: [source],
  });
  task.dataInputAssociations.push(dia);
}

function attachDataOutput(
  builder: BpmnBuilder,
  ids: { id: string; taskId: string; targetId: string }
): void {
  const defs = builder.getDefinitions();
  const task = findElementById(defs, ids.taskId);
  const target = findElementById(defs, ids.targetId);
  if (!task || !target) {
    return;
  }
  if (!task.dataOutputAssociations) {
    task.dataOutputAssociations = [];
  }
  const doa = builder.getModdle().create('bpmn:DataOutputAssociation', {
    id: ids.id,
    targetRef: target,
  });
  task.dataOutputAssociations.push(doa);
}

function buildCustomerPortalPool(builder: BpmnBuilder): void {
  builder
    .addParticipant('Pool_Customer', 'Proc_Customer', 'Customer & Partner Portal')
    // Lane 1: Procurement Portal
    .addStartEvent('Cust_Start', 'Procurement Need Identified')
    .addExclusiveGateway('Cust_ReviseMerge', 'Draft Entry')
    .addTask('Cust_DraftOrder', 'Draft Purchase Request', 'bpmn:UserTask')
    .addExclusiveGateway('Cust_BudgetSplit', 'Budget Tier?')
    .addTask('Cust_CfoApproval', 'Obtain CFO Sign-Off', 'bpmn:UserTask')
    .addTask('Cust_AutoBudget', 'Verify Department Budget', 'bpmn:BusinessRuleTask')
    .addExclusiveGateway('Cust_BudgetJoin', 'Budget Cleared')
    .addTask('Cust_SubmitOrder', 'Submit Order Request', 'bpmn:SendTask')
    .addEventBasedGateway('Cust_AwaitVendor', 'Await Vendor Response')
    // Event-based gateway branch 1: Order Confirmed -> Fork delivery + invoice
    .addIntermediateCatchEvent(
      'Cust_CatchConfirm',
      'Order Confirmed',
      'bpmn:MessageEventDefinition'
    )
    .addParallelGateway('Cust_ForkSettlement', 'Fork Receipt & AP')
    .addSubProcess('Sub_CustReceiving', 'Goods Receiving & Inspection', (sub) => {
      sub
        .addStartEvent('CustRec_Start', 'Parcel Arrived')
        .addTask('CustRec_Scan', 'Scan Inbound Packing Slip', 'bpmn:ManualTask')
        .addExclusiveGateway('CustRec_QcSplit', 'Inspection Result?')
        .addTask('CustRec_Accept', 'Record Goods Receipt', 'bpmn:ServiceTask')
        .addTask('CustRec_Dispute', 'File Quality Discrepancy', 'bpmn:UserTask')
        .addExclusiveGateway('CustRec_QcJoin', 'QC Recorded')
        .addEndEvent('CustRec_End', 'Receipt Logged')
        .addSequenceFlow('CRF_1', 'CustRec_Start', 'CustRec_Scan')
        .addSequenceFlow('CRF_2', 'CustRec_Scan', 'CustRec_QcSplit')
        .addSequenceFlow({
          id: 'CRF_3',
          sourceRef: 'CustRec_QcSplit',
          targetRef: 'CustRec_Accept',
          name: 'Passed',
        })
        .addSequenceFlow({
          id: 'CRF_4',
          sourceRef: 'CustRec_QcSplit',
          targetRef: 'CustRec_Dispute',
          name: 'Damaged',
        })
        .addSequenceFlow('CRF_5', 'CustRec_Accept', 'CustRec_QcJoin')
        .addSequenceFlow('CRF_6', 'CustRec_Dispute', 'CustRec_QcJoin')
        .addSequenceFlow('CRF_7', 'CustRec_QcJoin', 'CustRec_End');
    })
    .addBoundaryEvent({
      id: 'Cust_BndDamage',
      attachedToRef: 'Sub_CustReceiving',
      name: 'Critical Defect',
      eventDefinitionType: 'bpmn:ErrorEventDefinition',
      cancelActivity: true,
    })
    .addTask('Cust_ReturnClaim', 'Issue Return Claim', 'bpmn:SendTask')
    .addEndEvent('Cust_EndClaim', 'Claim Filed', 'bpmn:EscalationEventDefinition')
    .addBoundaryEvent({
      id: 'Cust_BndRecDelay',
      attachedToRef: 'Sub_CustReceiving',
      name: 'Dock Delay',
      eventDefinitionType: 'bpmn:EscalationEventDefinition',
      cancelActivity: false,
    })
    .addTask('Cust_LogDockDelay', 'Notify Receiving Desk', 'bpmn:SendTask')
    .addExclusiveGateway('Cust_RecMerge', 'Receiving Complete')
    // Event-based gateway branch 2: Revision Requested -> Loop back
    .addIntermediateCatchEvent(
      'Cust_CatchRevision',
      'Revision Requested',
      'bpmn:MessageEventDefinition'
    )
    .addTask('Cust_ApplyEdits', 'Amend Order Specifications', 'bpmn:UserTask')
    // Event-based gateway branch 3: SLA Timer + Recovery Signal
    .addIntermediateCatchEvent('Cust_CatchSla', '48h Vendor SLA', 'bpmn:TimerEventDefinition')
    .addTask('Cust_SendEscalation', 'Send SLA Escalation', 'bpmn:SendTask')
    .addIntermediateCatchEvent(
      'Cust_CatchRecovery',
      'Vendor Recovery',
      'bpmn:SignalEventDefinition'
    )
    .addEndEvent('Cust_EndEscalated', 'Escalation Closed')
    // Lane 2: Accounts Payable
    .addTask('Cust_ReceiveInvoice', 'Receive Commercial Invoice', 'bpmn:ReceiveTask')
    .addTask('Cust_ThreeWayMatch', 'Execute Three-Way Match', 'bpmn:BusinessRuleTask')
    .addExclusiveGateway('Cust_InvoiceGate', 'Invoice Matched?')
    .addTask('Cust_ReleaseWire', 'Authorize Wire Transfer', 'bpmn:ServiceTask')
    .addTask('Cust_RequestCredit', 'Request Credit Memo', 'bpmn:UserTask')
    .addExclusiveGateway('Cust_InvoiceJoin', 'AP Cleared')
    // Synchronization & Completion
    .addParallelGateway('Cust_SyncClose', 'Sync Delivery & Payment')
    .addTask('Cust_ArchivePo', 'Archive Procurement Record', 'bpmn:ServiceTask')
    .addEndEvent('Cust_EndClosed', 'Procurement Completed')
    // Artifacts & Event Sub-Process in Customer Pool
    .addDataObject('DataObj_Catalog', 'Approved Vendor Catalog')
    .addDataObjectReference('Doc_Catalog', 'Vendor Catalog', 'DataObj_Catalog')
    .addDataStoreReference('Store_CustErp', 'Customer ERP')
    .addTextAnnotation('Note_CustPolicy', 'Orders above $25k require CFO countersignature')
    .addAssociation('Assoc_CustNote', 'Note_CustPolicy', 'Cust_BudgetSplit')
    .addEventSubProcess('EventSub_CustCancel', 'Emergency Order Cancellation', (sub) => {
      sub
        .addStartEvent('CustCan_Start', 'Budget Freeze Signal', 'bpmn:SignalEventDefinition')
        .addTask('CustCan_Notify', 'Broadcast Cancellation Notice', 'bpmn:SendTask')
        .addEndEvent('CustCan_End', 'Order Terminated', 'bpmn:TerminateEventDefinition')
        .addSequenceFlow('CCF_1', 'CustCan_Start', 'CustCan_Notify')
        .addSequenceFlow('CCF_2', 'CustCan_Notify', 'CustCan_End');
    })
    .addLane(
      'Lane_CustProcurement',
      [
        'Cust_Start',
        'Cust_ReviseMerge',
        'Cust_DraftOrder',
        'Cust_BudgetSplit',
        'Cust_CfoApproval',
        'Cust_AutoBudget',
        'Cust_BudgetJoin',
        'Cust_SubmitOrder',
        'Cust_AwaitVendor',
        'Cust_CatchConfirm',
        'Cust_ForkSettlement',
        'Sub_CustReceiving',
        'Cust_BndDamage',
        'Cust_ReturnClaim',
        'Cust_EndClaim',
        'Cust_BndRecDelay',
        'Cust_LogDockDelay',
        'Cust_RecMerge',
        'Cust_CatchRevision',
        'Cust_ApplyEdits',
        'Cust_CatchSla',
        'Cust_SendEscalation',
        'Cust_CatchRecovery',
        'Cust_EndEscalated',
        'Cust_SyncClose',
        'Cust_ArchivePo',
        'Cust_EndClosed',
      ],
      'Procurement Portal'
    )
    .addLane(
      'Lane_CustAP',
      [
        'Cust_ReceiveInvoice',
        'Cust_ThreeWayMatch',
        'Cust_InvoiceGate',
        'Cust_ReleaseWire',
        'Cust_RequestCredit',
        'Cust_InvoiceJoin',
        'EventSub_CustCancel',
      ],
      'Accounts Payable'
    )
    // Sequence flows
    .addSequenceFlow('CF_Start', 'Cust_Start', 'Cust_ReviseMerge')
    .addSequenceFlow('CF_MergeDraft', 'Cust_ReviseMerge', 'Cust_DraftOrder')
    .addSequenceFlow('CF_ToBudget', 'Cust_DraftOrder', 'Cust_BudgetSplit')
    .addSequenceFlow({
      id: 'CF_BudgetHigh',
      sourceRef: 'Cust_BudgetSplit',
      targetRef: 'Cust_CfoApproval',
      name: '> $25k',
    })
    .addSequenceFlow({
      id: 'CF_BudgetStd',
      sourceRef: 'Cust_BudgetSplit',
      targetRef: 'Cust_AutoBudget',
      name: 'Standard',
    })
    .addSequenceFlow('CF_CfoJoin', 'Cust_CfoApproval', 'Cust_BudgetJoin')
    .addSequenceFlow('CF_AutoJoin', 'Cust_AutoBudget', 'Cust_BudgetJoin')
    .addSequenceFlow('CF_ToSubmit', 'Cust_BudgetJoin', 'Cust_SubmitOrder')
    .addSequenceFlow('CF_ToWait', 'Cust_SubmitOrder', 'Cust_AwaitVendor')
    .addSequenceFlow('CF_WaitConfirm', 'Cust_AwaitVendor', 'Cust_CatchConfirm')
    .addSequenceFlow('CF_WaitRevise', 'Cust_AwaitVendor', 'Cust_CatchRevision')
    .addSequenceFlow('CF_WaitSla', 'Cust_AwaitVendor', 'Cust_CatchSla')
    .addSequenceFlow('CF_ConfirmFork', 'Cust_CatchConfirm', 'Cust_ForkSettlement')
    .addSequenceFlow('CF_ForkRec', 'Cust_ForkSettlement', 'Sub_CustReceiving')
    .addSequenceFlow('CF_ForkInv', 'Cust_ForkSettlement', 'Cust_ReceiveInvoice')
    .addSequenceFlow('CF_RecMerge', 'Sub_CustReceiving', 'Cust_RecMerge')
    .addSequenceFlow('CF_BndRecDelay', 'Cust_BndRecDelay', 'Cust_LogDockDelay')
    .addSequenceFlow('CF_DelayMerge', 'Cust_LogDockDelay', 'Cust_RecMerge')
    .addSequenceFlow('CF_RecSync', 'Cust_RecMerge', 'Cust_SyncClose')
    .addSequenceFlow('CF_BndClaim', 'Cust_BndDamage', 'Cust_ReturnClaim')
    .addSequenceFlow('CF_ClaimEnd', 'Cust_ReturnClaim', 'Cust_EndClaim')
    .addSequenceFlow('CF_ReviseEdit', 'Cust_CatchRevision', 'Cust_ApplyEdits')
    .addSequenceFlow({
      id: 'CF_ReviseLoop',
      sourceRef: 'Cust_ApplyEdits',
      targetRef: 'Cust_ReviseMerge',
      name: 'Resubmit',
    })
    .addSequenceFlow('CF_SlaEsc', 'Cust_CatchSla', 'Cust_SendEscalation')
    .addSequenceFlow('CF_EscRecov', 'Cust_SendEscalation', 'Cust_CatchRecovery')
    .addSequenceFlow('CF_RecovEnd', 'Cust_CatchRecovery', 'Cust_EndEscalated')
    .addSequenceFlow('CF_InvMatch', 'Cust_ReceiveInvoice', 'Cust_ThreeWayMatch')
    .addSequenceFlow('CF_InvGate', 'Cust_ThreeWayMatch', 'Cust_InvoiceGate')
    .addSequenceFlow({
      id: 'CF_InvOk',
      sourceRef: 'Cust_InvoiceGate',
      targetRef: 'Cust_ReleaseWire',
      name: 'Matched',
    })
    .addSequenceFlow({
      id: 'CF_InvDiff',
      sourceRef: 'Cust_InvoiceGate',
      targetRef: 'Cust_RequestCredit',
      name: 'Variance',
    })
    .addSequenceFlow('CF_WireJoin', 'Cust_ReleaseWire', 'Cust_InvoiceJoin')
    .addSequenceFlow('CF_CreditJoin', 'Cust_RequestCredit', 'Cust_InvoiceJoin')
    .addSequenceFlow('CF_ApSync', 'Cust_InvoiceJoin', 'Cust_SyncClose')
    .addSequenceFlow('CF_SyncArchive', 'Cust_SyncClose', 'Cust_ArchivePo')
    .addSequenceFlow('CF_ArchiveEnd', 'Cust_ArchivePo', 'Cust_EndClosed');

  addCondition(builder, 'CF_BudgetHigh', 'orderTotal > 25000');
  setDefaultFlow(builder, 'Cust_BudgetSplit', 'CF_BudgetStd');
  setDefaultFlow(builder, 'Cust_InvoiceGate', 'CF_InvOk');
  attachDataInput(builder, {
    id: 'DIA_CustCatalog',
    sourceId: 'Doc_Catalog',
    taskId: 'Cust_DraftOrder',
  });
  attachDataOutput(builder, {
    id: 'DOA_CustErp',
    taskId: 'Cust_ArchivePo',
    targetId: 'Store_CustErp',
  });
}

function addEnterpriseIntakeLane(builder: BpmnBuilder): void {
  builder
    .addStartEvent('Ord_Start', 'Order Request Received', 'bpmn:MessageEventDefinition')
    .addExclusiveGateway('Ord_IntakeMerge', 'Intake Entry')
    .addTask('Ord_Validate', 'Validate Order Schema', 'bpmn:ServiceTask')
    .addTask('Ord_Enrich', 'Enrich Customer Profile', 'bpmn:ScriptTask')
    .addExclusiveGateway('Ord_TierSplit', 'Priority Tier?')
    .addTask('Ord_VipTrack', 'Apply VIP Fast-Track', 'bpmn:ServiceTask')
    .addTask('Ord_CheckSku', 'Verify SKU & Pricing', 'bpmn:BusinessRuleTask')
    .addTask('Ord_CustomScope', 'Scope Custom Terms', 'bpmn:UserTask')
    .addTask('Ord_SendRevision', 'Request Order Revision', 'bpmn:SendTask')
    .addEndEvent('Ord_EndRevision', 'Revision Requested', 'bpmn:MessageEventDefinition')
    .addExclusiveGateway('Ord_TierJoin', 'Intake Verified')
    .addTask('Ord_SendConfirm', 'Send Order Confirmation', 'bpmn:SendTask')
    .addParallelGateway('Ord_MainFork', 'Dispatch Workstreams')
    .addParallelGateway('Ord_MainSync', 'Converge Fulfillment & Settlement')
    .addTask('Ord_NotifyDone', 'Send Completion Notice', 'bpmn:SendTask')
    .addEndEvent('Ord_EndSuccess', 'Order Completed')
    .addDataObject('DataObj_OrderSpec', 'Order Specification')
    .addDataObjectReference('Doc_OrderSpec', 'Order Payload', 'DataObj_OrderSpec')
    .addDataStoreReference('Store_Crm', 'Enterprise CRM')
    .addSequenceFlow('OF_Start', 'Ord_Start', 'Ord_IntakeMerge')
    .addSequenceFlow('OF_MergeVal', 'Ord_IntakeMerge', 'Ord_Validate')
    .addSequenceFlow('OF_ValEnrich', 'Ord_Validate', 'Ord_Enrich')
    .addSequenceFlow('OF_EnrichTier', 'Ord_Enrich', 'Ord_TierSplit')
    .addSequenceFlow({
      id: 'OF_TierVip',
      sourceRef: 'Ord_TierSplit',
      targetRef: 'Ord_VipTrack',
      name: 'VIP Express',
    })
    .addSequenceFlow({
      id: 'OF_TierStd',
      sourceRef: 'Ord_TierSplit',
      targetRef: 'Ord_CheckSku',
      name: 'Standard',
    })
    .addSequenceFlow({
      id: 'OF_TierCustom',
      sourceRef: 'Ord_TierSplit',
      targetRef: 'Ord_CustomScope',
      name: 'Enterprise Custom',
    })
    .addSequenceFlow({
      id: 'OF_TierIncomplete',
      sourceRef: 'Ord_TierSplit',
      targetRef: 'Ord_SendRevision',
      name: 'Incomplete',
    })
    .addSequenceFlow('OF_RevEnd', 'Ord_SendRevision', 'Ord_EndRevision')
    .addSequenceFlow('OF_VipJoin', 'Ord_VipTrack', 'Ord_TierJoin')
    .addSequenceFlow('OF_SkuJoin', 'Ord_CheckSku', 'Ord_TierJoin')
    .addSequenceFlow('OF_CustomJoin', 'Ord_CustomScope', 'Ord_TierJoin')
    .addSequenceFlow('OF_JoinConfirm', 'Ord_TierJoin', 'Ord_SendConfirm')
    .addSequenceFlow('OF_ToMainFork', 'Ord_SendConfirm', 'Ord_MainFork')
    .addSequenceFlow('OF_SyncNotify', 'Ord_MainSync', 'Ord_NotifyDone')
    .addSequenceFlow('OF_NotifyEnd', 'Ord_NotifyDone', 'Ord_EndSuccess');

  addCondition(builder, 'OF_TierVip', 'tier == "VIP"');
  addCondition(builder, 'OF_TierCustom', 'tier == "CUSTOM"');
  addCondition(builder, 'OF_TierIncomplete', '!payload.complete');
  setDefaultFlow(builder, 'Ord_TierSplit', 'OF_TierStd');
  attachDataInput(builder, {
    id: 'DIA_OrderSpec',
    sourceId: 'Doc_OrderSpec',
    taskId: 'Ord_Validate',
  });
  attachDataInput(builder, {
    id: 'DIA_Crm',
    sourceId: 'Store_Crm',
    taskId: 'Ord_Enrich',
  });
}

function addEnterpriseRiskLane(builder: BpmnBuilder): void {
  builder
    .addInclusiveGateway('Risk_InclSplit', 'Select Controls')
    .addParallelGateway('Risk_ParFork', 'Fork Risk Engines')
    .addTask('Risk_Credit', 'Compute Credit Score', 'bpmn:ServiceTask')
    .addTask('Risk_Fraud', 'Run Fraud Heuristics', 'bpmn:ServiceTask')
    .addTask('Risk_Sanctions', 'Screen Sanctions Lists', 'bpmn:ServiceTask')
    .addParallelGateway('Risk_ParJoin', 'Sync Risk Scores')
    .addExclusiveGateway('Risk_ThresholdGate', 'Risk Level?')
    .addTask('Risk_Underwrite', 'Manual Underwriter Review', 'bpmn:UserTask')
    .addTask('Risk_AutoClear', 'Auto-Clear Low Risk', 'bpmn:BusinessRuleTask')
    .addExclusiveGateway('Risk_InnerMerge', 'Risk Evaluated')
    .addAdHocSubProcess('Sub_AdHocCompliance', 'Ad-Hoc Compliance Audits', (sub) => {
      sub
        .addTask('AdHoc_Tax', 'Verify Tax Exemption', 'bpmn:BusinessRuleTask')
        .addTask('AdHoc_Export', 'Check Export Controls', 'bpmn:ManualTask')
        .addTask('AdHoc_Legal', 'Review Contract Riders', 'bpmn:UserTask');
    })
    .addTask('Risk_AuditLog', 'Record Control Snapshot', 'bpmn:ScriptTask')
    .addBoundaryEvent({
      id: 'Risk_BndAmend',
      attachedToRef: 'Risk_AuditLog',
      name: 'Amendment Notice',
      eventDefinitionType: 'bpmn:MessageEventDefinition',
      cancelActivity: true,
    })
    .addInclusiveGateway('Risk_InclJoin', 'Controls Converged')
    .addExclusiveGateway('Risk_ReviewMerge', 'Approval Entry')
    .addTask('Risk_DraftMemo', 'Prepare Approval Memo', 'bpmn:UserTask')
    .addTask('Risk_FinalApprove', 'Commercial Approval Sign-Off', 'bpmn:UserTask')
    .addBoundaryEvent({
      id: 'Risk_BndSla',
      attachedToRef: 'Risk_FinalApprove',
      name: '4h SLA Timer',
      eventDefinitionType: 'bpmn:TimerEventDefinition',
      cancelActivity: false,
    })
    .addTask('Risk_AlertDirector', 'Alert Risk Director', 'bpmn:SendTask')
    .addExclusiveGateway('Risk_PostApproveMerge', 'Review Ready')
    .addExclusiveGateway('Risk_ApprovedGate', 'Approved?')
    .addIntermediateThrowEvent(
      'Risk_ThrowRework',
      'Return for Revision',
      'bpmn:MessageEventDefinition'
    )
    .addTask('Risk_HandleAmend', 'Process Order Amendment', 'bpmn:UserTask')
    .addEndEvent('Risk_EndAmended', 'Amendment Logged')
    .addTask('Risk_SendDecline', 'Send Rejection Notice', 'bpmn:SendTask')
    .addEndEvent('Risk_EndDeclined', 'Order Declined', 'bpmn:ErrorEventDefinition')
    .addIntermediateThrowEvent(
      'Risk_ThrowApproved',
      'Publish Approval',
      'bpmn:SignalEventDefinition'
    )
    .addTextAnnotation('Note_DualSignOff', 'Tier-1 jurisdictions require dual compliance sign-off')
    .addAssociation('Assoc_DualSignOff', 'Note_DualSignOff', 'Risk_Credit')
    // Sequence flows
    .addSequenceFlow('RF_ForkIn', 'Ord_MainFork', 'Risk_InclSplit')
    .addSequenceFlow({
      id: 'RF_InclRisk',
      sourceRef: 'Risk_InclSplit',
      targetRef: 'Risk_ParFork',
      name: 'Credit & Fraud',
    })
    .addSequenceFlow({
      id: 'RF_InclAdHoc',
      sourceRef: 'Risk_InclSplit',
      targetRef: 'Sub_AdHocCompliance',
      name: 'Regulatory Audit',
    })
    .addSequenceFlow('RF_Par1', 'Risk_ParFork', 'Risk_Credit')
    .addSequenceFlow('RF_Par2', 'Risk_ParFork', 'Risk_Fraud')
    .addSequenceFlow('RF_Par3', 'Risk_ParFork', 'Risk_Sanctions')
    .addSequenceFlow('RF_Par1J', 'Risk_Credit', 'Risk_ParJoin')
    .addSequenceFlow('RF_Par2J', 'Risk_Fraud', 'Risk_ParJoin')
    .addSequenceFlow('RF_Par3J', 'Risk_Sanctions', 'Risk_ParJoin')
    .addSequenceFlow('RF_ToThreshold', 'Risk_ParJoin', 'Risk_ThresholdGate')
    .addSequenceFlow({
      id: 'RF_LowRisk',
      sourceRef: 'Risk_ThresholdGate',
      targetRef: 'Risk_AutoClear',
      name: 'Low Risk',
    })
    .addSequenceFlow({
      id: 'RF_HighRisk',
      sourceRef: 'Risk_ThresholdGate',
      targetRef: 'Risk_Underwrite',
      name: 'Elevated',
    })
    .addSequenceFlow('RF_AutoMerge', 'Risk_AutoClear', 'Risk_InnerMerge')
    .addSequenceFlow('RF_UwMerge', 'Risk_Underwrite', 'Risk_InnerMerge')
    .addSequenceFlow('RF_InnerToIncl', 'Risk_InnerMerge', 'Risk_InclJoin')
    .addSequenceFlow('RF_AdHocToAudit', 'Sub_AdHocCompliance', 'Risk_AuditLog')
    .addSequenceFlow('RF_AuditToIncl', 'Risk_AuditLog', 'Risk_InclJoin')
    .addSequenceFlow('RF_ToReviewMerge', 'Risk_InclJoin', 'Risk_ReviewMerge')
    .addSequenceFlow('RF_MergeMemo', 'Risk_ReviewMerge', 'Risk_DraftMemo')
    .addSequenceFlow('RF_MemoApprove', 'Risk_DraftMemo', 'Risk_FinalApprove')
    .addSequenceFlow('RF_ApproveMerge', 'Risk_FinalApprove', 'Risk_PostApproveMerge')
    .addSequenceFlow('RF_ToApprovedGate', 'Risk_PostApproveMerge', 'Risk_ApprovedGate')
    .addSequenceFlow({
      id: 'RF_Rework',
      sourceRef: 'Risk_ApprovedGate',
      targetRef: 'Risk_ThrowRework',
      name: 'Needs Rework',
    })
    .addSequenceFlow('RF_ReturnLoop', 'Risk_ThrowRework', 'Risk_ReviewMerge')
    .addSequenceFlow('RF_SlaAlert', 'Risk_BndSla', 'Risk_AlertDirector')
    .addSequenceFlow('RF_AlertMerge', 'Risk_AlertDirector', 'Risk_PostApproveMerge')
    .addSequenceFlow('RF_AmendHandle', 'Risk_BndAmend', 'Risk_HandleAmend')
    .addSequenceFlow('RF_AmendEnd', 'Risk_HandleAmend', 'Risk_EndAmended')
    .addSequenceFlow({
      id: 'RF_Declined',
      sourceRef: 'Risk_ApprovedGate',
      targetRef: 'Risk_SendDecline',
      name: 'Rejected',
    })
    .addSequenceFlow('RF_DeclineEnd', 'Risk_SendDecline', 'Risk_EndDeclined')
    .addSequenceFlow({
      id: 'RF_Approved',
      sourceRef: 'Risk_ApprovedGate',
      targetRef: 'Risk_ThrowApproved',
      name: 'Approved',
    })
    .addSequenceFlow('RF_ApprovedSync', 'Risk_ThrowApproved', 'Ord_MainSync');

  setDefaultFlow(builder, 'Risk_ThresholdGate', 'RF_LowRisk');
  setDefaultFlow(builder, 'Risk_ApprovedGate', 'RF_Approved');
}

function addEnterpriseFulfillmentLane(builder: BpmnBuilder): void {
  builder
    .addExclusiveGateway('Ful_ChannelSplit', 'Delivery Type?')
    .addTask('Ful_DigitalProvision', 'Provision Digital License', 'bpmn:ServiceTask')
    .addTask('Ful_AllocStock', 'Allocate Warehouse Stock', 'bpmn:ServiceTask')
    .addTask('Ful_PickPack', 'Pick & Pack Shipment', 'bpmn:ManualTask')
    .addTask('Ful_InspectPack', 'Verify Parcel Weight', 'bpmn:UserTask')
    .addExclusiveGateway('Ful_ChannelJoin', 'Fulfillment Ready')
    .addSubProcess('Sub_CoreFulfillment', 'Core Fulfillment Pipeline', (sub) => {
      sub
        .addStartEvent('SubF_Start', 'Begin Execution')
        .addTask('SubF_Manifest', 'Build Shipping Manifest', 'bpmn:ServiceTask')
        .addSubProcess('Sub_InventorySync', 'Warehouse & Customs Sync', (inner) => {
          inner
            .addStartEvent('SubI_Start', 'Sync Start')
            .addParallelGateway('SubI_Fork', 'Fork Sync')
            .addTask('SubI_Ledger', 'Decrement Stock Ledger', 'bpmn:ServiceTask')
            .addTask('SubI_Labels', 'Print Customs Labels', 'bpmn:ServiceTask')
            .addParallelGateway('SubI_Join', 'Sync Done')
            .addEndEvent('SubI_End', 'Synced')
            .addSequenceFlow('SIF_1', 'SubI_Start', 'SubI_Fork')
            .addSequenceFlow('SIF_2', 'SubI_Fork', 'SubI_Ledger')
            .addSequenceFlow('SIF_3', 'SubI_Fork', 'SubI_Labels')
            .addSequenceFlow('SIF_4', 'SubI_Ledger', 'SubI_Join')
            .addSequenceFlow('SIF_5', 'SubI_Labels', 'SubI_Join')
            .addSequenceFlow('SIF_6', 'SubI_Join', 'SubI_End');
        })
        .addTask('SubF_Dispatch', 'Hand Over to Carrier', 'bpmn:SendTask')
        .addEndEvent('SubF_End', 'Dispatched')
        .addSequenceFlow('SFF_1', 'SubF_Start', 'SubF_Manifest')
        .addSequenceFlow('SFF_2', 'SubF_Manifest', 'Sub_InventorySync')
        .addSequenceFlow('SFF_3', 'Sub_InventorySync', 'SubF_Dispatch')
        .addSequenceFlow('SFF_4', 'SubF_Dispatch', 'SubF_End');
    })
    .addBoundaryEvent({
      id: 'Ful_BndStockout',
      attachedToRef: 'Ful_AllocStock',
      name: 'Stockout Error',
      eventDefinitionType: 'bpmn:ErrorEventDefinition',
      cancelActivity: true,
    })
    .addTask('Ful_Backorder', 'Trigger Supplier Backorder', 'bpmn:UserTask')
    .addEndEvent('Ful_EndBackorder', 'Fulfillment Aborted', 'bpmn:ErrorEventDefinition')
    .addBoundaryEvent({
      id: 'Ful_BndDelay',
      attachedToRef: 'Sub_CoreFulfillment',
      name: 'Dispatch Delay',
      eventDefinitionType: 'bpmn:EscalationEventDefinition',
      cancelActivity: false,
    })
    .addTask('Ful_NotifyDelay', 'Notify Customer Delay', 'bpmn:SendTask')
    .addExclusiveGateway('Ful_PostSubMerge', 'Sync Dispatch')
    // Carrier handoff receipt followed by non-interrupting timer boundary inside retry loop
    .addTask('Ful_ReceiveAck', 'Receive Carrier Confirmation', 'bpmn:ReceiveTask')
    .addExclusiveGateway('Ful_AckMerge', 'Await Handoff')
    .addTask('Ful_VerifyAck', 'Verify Handoff Compliance', 'bpmn:UserTask')
    .addBoundaryEvent({
      id: 'Ful_BndAckSla',
      attachedToRef: 'Ful_VerifyAck',
      name: '2h Carrier SLA',
      eventDefinitionType: 'bpmn:TimerEventDefinition',
      cancelActivity: false,
    })
    .addTask('Ful_PingCarrier', 'Ping Carrier Operations', 'bpmn:SendTask')
    .addExclusiveGateway('Ful_AckGate', 'Handoff Verified?')
    .addExclusiveGateway('Ful_PostAckJoin', 'Handoff Cleared')
    .addIntermediateCatchEvent('Ful_CoolingTimer', 'Delivery Window', 'bpmn:TimerEventDefinition')
    // Sequence flows
    .addSequenceFlow('FF_ForkIn', 'Ord_MainFork', 'Ful_AllocStock')
    .addSequenceFlow('FF_AllocSplit', 'Ful_AllocStock', 'Ful_ChannelSplit')
    .addSequenceFlow({
      id: 'FF_Physical',
      sourceRef: 'Ful_ChannelSplit',
      targetRef: 'Ful_PickPack',
      name: 'Physical',
    })
    .addSequenceFlow({
      id: 'FF_Digital',
      sourceRef: 'Ful_ChannelSplit',
      targetRef: 'Ful_DigitalProvision',
      name: 'Digital',
    })
    .addSequenceFlow('FF_DigitalJoin', 'Ful_DigitalProvision', 'Ful_ChannelJoin')
    .addSequenceFlow('FF_Inspect', 'Ful_PickPack', 'Ful_InspectPack')
    .addSequenceFlow('FF_PhysJoin', 'Ful_InspectPack', 'Ful_ChannelJoin')
    .addSequenceFlow('FF_ToCoreSub', 'Ful_ChannelJoin', 'Sub_CoreFulfillment')
    .addSequenceFlow('FF_BndErr', 'Ful_BndStockout', 'Ful_Backorder')
    .addSequenceFlow('FF_BackorderEnd', 'Ful_Backorder', 'Ful_EndBackorder')
    .addSequenceFlow('FF_BndEsc', 'Ful_BndDelay', 'Ful_NotifyDelay')
    .addSequenceFlow('FF_DelayMerge', 'Ful_NotifyDelay', 'Ful_PostSubMerge')
    .addSequenceFlow('FF_SubMerge', 'Sub_CoreFulfillment', 'Ful_PostSubMerge')
    .addSequenceFlow('FF_SubToRecAck', 'Ful_PostSubMerge', 'Ful_ReceiveAck')
    .addSequenceFlow('FF_RecToAckMerge', 'Ful_ReceiveAck', 'Ful_AckMerge')
    .addSequenceFlow('FF_AckMergeToTask', 'Ful_AckMerge', 'Ful_VerifyAck')
    .addSequenceFlow('FF_AckToGate', 'Ful_VerifyAck', 'Ful_AckGate')
    .addSequenceFlow({
      id: 'FF_AckRetry',
      sourceRef: 'Ful_AckGate',
      targetRef: 'Ful_AckMerge',
      name: 'Retry',
    })
    .addSequenceFlow({
      id: 'FF_AckOk',
      sourceRef: 'Ful_AckGate',
      targetRef: 'Ful_PostAckJoin',
      name: 'Verified',
    })
    .addSequenceFlow('FF_AckSlaPing', 'Ful_BndAckSla', 'Ful_PingCarrier')
    .addSequenceFlow('FF_PingJoin', 'Ful_PingCarrier', 'Ful_PostAckJoin')
    .addSequenceFlow('FF_ToTimer', 'Ful_PostAckJoin', 'Ful_CoolingTimer')
    .addSequenceFlow('FF_ToMainSync', 'Ful_CoolingTimer', 'Ord_MainSync');

  setDefaultFlow(builder, 'Ful_ChannelSplit', 'FF_Physical');
  setDefaultFlow(builder, 'Ful_AckGate', 'FF_AckOk');
}

function addEnterpriseFinanceLane(builder: BpmnBuilder): void {
  builder
    .addTask('Fin_HoldFunds', 'Authorize Payment Hold', 'bpmn:ServiceTask')
    .addBoundaryEvent({
      id: 'Fin_BndCompHold',
      attachedToRef: 'Fin_HoldFunds',
      eventDefinitionType: 'bpmn:CompensateEventDefinition',
    })
    .addCompensationTask('Comp_ReleaseHold', 'Release Payment Hold')
    .addAssociation('Assoc_CompHold', 'Fin_BndCompHold', 'Comp_ReleaseHold')
    .addTask('Fin_Capture', 'Capture Settlement Funds', 'bpmn:ServiceTask')
    .addBoundaryEvent({
      id: 'Fin_BndCompCapture',
      attachedToRef: 'Fin_Capture',
      eventDefinitionType: 'bpmn:CompensateEventDefinition',
    })
    .addCompensationSubProcess('Comp_RefundSub', 'Automated Refund Procedure', (sub) => {
      sub
        .addStartEvent('CompSub_Start', 'Start Refund')
        .addTask('CompSub_Calc', 'Calculate Refund Ledger', 'bpmn:ScriptTask')
        .addTask('CompSub_Issue', 'Issue Clearinghouse Refund', 'bpmn:ServiceTask')
        .addEndEvent('CompSub_End', 'Refund Issued')
        .addSequenceFlow('CSF_1', 'CompSub_Start', 'CompSub_Calc')
        .addSequenceFlow('CSF_2', 'CompSub_Calc', 'CompSub_Issue')
        .addSequenceFlow('CSF_3', 'CompSub_Issue', 'CompSub_End');
    })
    .addAssociation('Assoc_CompCapture', 'Fin_BndCompCapture', 'Comp_RefundSub')
    .addTask('Fin_IssueInvoice', 'Issue Commercial Invoice', 'bpmn:SendTask')
    .addTask('Fin_PostLedger', 'Post General Ledger', 'bpmn:ServiceTask')
    .addDataStoreReference('Store_Ledger', 'General Ledger DB')
    .addExclusiveGateway('Fin_ReconGate', 'Ledger Balanced?')
    .addTask('Fin_ArchiveDossier', 'Archive Audit Dossier', 'bpmn:CallActivity')
    .addIntermediateThrowEvent(
      'Fin_ThrowCompensate',
      'Trigger Compensation',
      'bpmn:CompensateEventDefinition'
    )
    .addTask('Fin_LogException', 'Open Finance Exception', 'bpmn:UserTask')
    .addEndEvent('Fin_EndReversed', 'Settlement Reversed', 'bpmn:EscalationEventDefinition')
    // Process-level Event Sub-Process with internal branching
    .addEventSubProcess('EventSub_Incident', 'Global Incident Recovery', (sub) => {
      sub
        .addStartEvent('EvInc_Start', 'System Fault', 'bpmn:ErrorEventDefinition')
        .addExclusiveGateway('EvInc_Severity', 'Severity?')
        .addTask('EvInc_Replay', 'Replay Dead-Letter Queue', 'bpmn:ServiceTask')
        .addTask('EvInc_PageOps', 'Page On-Call SRE', 'bpmn:SendTask')
        .addExclusiveGateway('EvInc_Merge', 'Handled')
        .addEndEvent('EvInc_End', 'Process Terminated', 'bpmn:TerminateEventDefinition')
        .addSequenceFlow('EIF_1', 'EvInc_Start', 'EvInc_Severity')
        .addSequenceFlow({
          id: 'EIF_Low',
          sourceRef: 'EvInc_Severity',
          targetRef: 'EvInc_Replay',
          name: 'Transient',
        })
        .addSequenceFlow({
          id: 'EIF_High',
          sourceRef: 'EvInc_Severity',
          targetRef: 'EvInc_PageOps',
          name: 'Critical',
        })
        .addSequenceFlow('EIF_2', 'EvInc_Replay', 'EvInc_Merge')
        .addSequenceFlow('EIF_3', 'EvInc_PageOps', 'EvInc_Merge')
        .addSequenceFlow('EIF_4', 'EvInc_Merge', 'EvInc_End');
    })
    // Disconnected reference artifacts packed in bottom lane
    .addTextAnnotation('Note_SoxPolicy', 'SOX & ISO-27001 audit retention: 7 years')
    .addDataObjectReference('Doc_OtcPolicy', 'Order-to-Cash Policy')
    // Sequence flows (with deep collinear bypass for prepaid contracts)
    .addExclusiveGateway('Fin_PrepaidSplit', 'Billing Terms?')
    .addExclusiveGateway('Fin_BillingJoin', 'Billing Ready')
    .addSequenceFlow('FNF_ForkIn', 'Ord_MainFork', 'Fin_PrepaidSplit')
    .addSequenceFlow({
      id: 'FNF_StandardBill',
      sourceRef: 'Fin_PrepaidSplit',
      targetRef: 'Fin_HoldFunds',
      name: 'Standard',
    })
    .addSequenceFlow({
      id: 'FNF_PrepaidBypass',
      sourceRef: 'Fin_PrepaidSplit',
      targetRef: 'Fin_BillingJoin',
      name: 'Prepaid Bypass',
    })
    .addSequenceFlow('FNF_HoldCap', 'Fin_HoldFunds', 'Fin_Capture')
    .addSequenceFlow('FNF_CapInv', 'Fin_Capture', 'Fin_IssueInvoice')
    .addSequenceFlow('FNF_InvPost', 'Fin_IssueInvoice', 'Fin_PostLedger')
    .addSequenceFlow('FNF_PostJoin', 'Fin_PostLedger', 'Fin_BillingJoin')
    .addSequenceFlow('FNF_JoinRecon', 'Fin_BillingJoin', 'Fin_ReconGate')
    .addSequenceFlow({
      id: 'FNF_Balanced',
      sourceRef: 'Fin_ReconGate',
      targetRef: 'Fin_ArchiveDossier',
      name: 'Balanced',
    })
    .addSequenceFlow('FNF_ArchiveSync', 'Fin_ArchiveDossier', 'Ord_MainSync')
    .addSequenceFlow({
      id: 'FNF_Variance',
      sourceRef: 'Fin_ReconGate',
      targetRef: 'Fin_ThrowCompensate',
      name: 'Discrepancy',
    })
    .addSequenceFlow('FNF_CompLog', 'Fin_ThrowCompensate', 'Fin_LogException')
    .addSequenceFlow('FNF_LogEnd', 'Fin_LogException', 'Fin_EndReversed');

  setDefaultFlow(builder, 'Fin_ReconGate', 'FNF_Balanced');
  attachDataOutput(builder, {
    id: 'DOA_Ledger',
    taskId: 'Fin_ArchiveDossier',
    targetId: 'Store_Ledger',
  });
}

function buildEnterprisePlatformPool(builder: BpmnBuilder): void {
  builder
    .addProcess('Proc_Enterprise', 'Enterprise Order-to-Cash Platform')
    .addParticipant('Pool_Enterprise', 'Proc_Enterprise', 'Enterprise Order-to-Cash Platform');

  addEnterpriseIntakeLane(builder);
  addEnterpriseRiskLane(builder);
  addEnterpriseFulfillmentLane(builder);
  addEnterpriseFinanceLane(builder);

  builder
    .addLane(
      'Lane_EntIntake',
      [
        'Ord_Start',
        'Ord_IntakeMerge',
        'Ord_Validate',
        'Ord_Enrich',
        'Ord_TierSplit',
        'Ord_VipTrack',
        'Ord_CheckSku',
        'Ord_CustomScope',
        'Ord_SendRevision',
        'Ord_EndRevision',
        'Ord_TierJoin',
        'Ord_SendConfirm',
        'Ord_MainFork',
        'Ord_MainSync',
        'Ord_NotifyDone',
        'Ord_EndSuccess',
      ],
      'Intake & Triage'
    )
    .addLane(
      'Lane_EntRisk',
      [
        'Risk_InclSplit',
        'Risk_ParFork',
        'Risk_Credit',
        'Risk_Fraud',
        'Risk_Sanctions',
        'Risk_ParJoin',
        'Risk_ThresholdGate',
        'Risk_Underwrite',
        'Risk_BndSla',
        'Risk_AlertDirector',
        'Risk_PostApproveMerge',
        'Risk_AutoClear',
        'Risk_InnerMerge',
        'Sub_AdHocCompliance',
        'Risk_AuditLog',
        'Risk_InclJoin',
        'Risk_ReviewMerge',
        'Risk_DraftMemo',
        'Risk_FinalApprove',
        'Risk_BndAmend',
        'Risk_ApprovedGate',
        'Risk_ThrowRework',
        'Risk_HandleAmend',
        'Risk_EndAmended',
        'Risk_SendDecline',
        'Risk_EndDeclined',
        'Risk_ThrowApproved',
      ],
      'Risk & Compliance'
    )
    .addLane(
      'Lane_EntFulfillment',
      [
        'Ful_ChannelSplit',
        'Ful_DigitalProvision',
        'Ful_AllocStock',
        'Ful_PickPack',
        'Ful_InspectPack',
        'Ful_ChannelJoin',
        'Sub_CoreFulfillment',
        'Ful_BndStockout',
        'Ful_Backorder',
        'Ful_EndBackorder',
        'Ful_BndDelay',
        'Ful_NotifyDelay',
        'Ful_PostSubMerge',
        'Ful_ReceiveAck',
        'Ful_AckMerge',
        'Ful_VerifyAck',
        'Ful_BndAckSla',
        'Ful_PingCarrier',
        'Ful_AckGate',
        'Ful_PostAckJoin',
        'Ful_CoolingTimer',
      ],
      'Fulfillment & Operations'
    )
    .addLane(
      'Lane_EntFinance',
      [
        'Fin_PrepaidSplit',
        'Fin_HoldFunds',
        'Fin_BndCompHold',
        'Comp_ReleaseHold',
        'Fin_Capture',
        'Fin_BndCompCapture',
        'Comp_RefundSub',
        'Fin_IssueInvoice',
        'Fin_PostLedger',
        'Fin_BillingJoin',
        'Fin_ReconGate',
        'Fin_ArchiveDossier',
        'Fin_ThrowCompensate',
        'Fin_LogException',
        'Fin_EndReversed',
        'EventSub_Incident',
      ],
      'Finance & Settlement'
    );
}

function buildLogisticsPool(builder: BpmnBuilder): void {
  builder
    .addProcess('Proc_Logistics', 'Logistics & Carrier Network')
    .addParticipant('Pool_Logistics', 'Proc_Logistics', 'Logistics & Carrier Network')
    // Lane 1: Dispatch Planning
    .addStartEvent('Log_Start', 'Dispatch Order Received', 'bpmn:MessageEventDefinition')
    .addTask('Log_ValidateAddr', 'Validate Destination & Customs', 'bpmn:ServiceTask')
    .addExclusiveGateway('Log_ModeSplit', 'Freight Mode?')
    .addTask('Log_BookAir', 'Reserve Air Cargo Slot', 'bpmn:ServiceTask')
    .addTask('Log_AssignGround', 'Optimize Ground Fleet', 'bpmn:BusinessRuleTask')
    .addTask('Log_BookOcean', 'Schedule Maritime Container', 'bpmn:UserTask')
    .addExclusiveGateway('Log_ModeJoin', 'Carrier Selected')
    .addTask('Log_SendAck', 'Confirm Carrier Handoff', 'bpmn:SendTask')
    .addIntermediateThrowEvent('Log_LinkThrow', 'To Transit', 'bpmn:LinkEventDefinition')
    // Lane 2: Carrier Execution (continues cleanly via Link Catch)
    .addIntermediateCatchEvent('Log_LinkCatch', 'From Dispatch', 'bpmn:LinkEventDefinition')
    .addParallelGateway('Log_ForkTransit', 'Start Transit & Telemetry')
    .addTask('Log_LoadHub', 'Load Cargo at Hub', 'bpmn:ManualTask')
    .addSubProcess('Sub_CustomsClearance', 'Customs & Cold-Chain Check', (sub) => {
      sub
        .addStartEvent('Custm_Start', 'Border Arrival')
        .addTask('Custm_Inspect', 'Verify Export Declarations', 'bpmn:UserTask')
        .addTask('Custm_Release', 'Release Bonded Freight', 'bpmn:ServiceTask')
        .addEndEvent('Custm_End', 'Cleared')
        .addSequenceFlow('CMF_1', 'Custm_Start', 'Custm_Inspect')
        .addSequenceFlow('CMF_2', 'Custm_Inspect', 'Custm_Release')
        .addSequenceFlow('CMF_3', 'Custm_Release', 'Custm_End');
    })
    .addBoundaryEvent({
      id: 'Log_BndCustomsHold',
      attachedToRef: 'Sub_CustomsClearance',
      name: 'Customs Hold',
      eventDefinitionType: 'bpmn:TimerEventDefinition',
      cancelActivity: false,
    })
    .addTask('Log_FileBroker', 'Escalate to Customs Broker', 'bpmn:UserTask')
    .addEndEvent('Log_EndBroker', 'Broker Engaged')
    .addTask('Log_Telemetry', 'Stream GPS Telemetry', 'bpmn:ServiceTask')
    .addTask('Log_NotifyEta', 'Publish Live ETA Updates', 'bpmn:ServiceTask')
    .addParallelGateway('Log_SyncTransit', 'Arrival Confirmed')
    .addExclusiveGateway('Log_DeliverMerge', 'Delivery Attempt')
    .addTask('Log_FinalMile', 'Execute Final-Mile Delivery', 'bpmn:ManualTask')
    .addExclusiveGateway('Log_PodGate', 'Proof of Delivery?')
    .addTask('Log_SendPod', 'Transmit Signed POD', 'bpmn:SendTask')
    .addEndEvent('Log_EndDelivered', 'Shipment Delivered')
    .addTask('Log_Reschedule', 'Schedule Redelivery Window', 'bpmn:UserTask')
    .addDataStoreReference('Store_Tms', 'Transport Management DB')
    .addLane(
      'Lane_LogDispatch',
      [
        'Log_Start',
        'Log_ValidateAddr',
        'Log_ModeSplit',
        'Log_BookAir',
        'Log_AssignGround',
        'Log_BookOcean',
        'Log_ModeJoin',
        'Log_SendAck',
        'Log_LinkThrow',
      ],
      'Dispatch Planning'
    )
    .addLane(
      'Lane_LogCarrier',
      [
        'Log_LinkCatch',
        'Log_ForkTransit',
        'Log_LoadHub',
        'Sub_CustomsClearance',
        'Log_BndCustomsHold',
        'Log_FileBroker',
        'Log_EndBroker',
        'Log_Telemetry',
        'Log_NotifyEta',
        'Log_SyncTransit',
        'Log_DeliverMerge',
        'Log_FinalMile',
        'Log_PodGate',
        'Log_SendPod',
        'Log_EndDelivered',
        'Log_Reschedule',
      ],
      'Carrier Execution'
    )
    // Sequence flows
    .addSequenceFlow('LF_1', 'Log_Start', 'Log_ValidateAddr')
    .addSequenceFlow('LF_2', 'Log_ValidateAddr', 'Log_ModeSplit')
    .addSequenceFlow({
      id: 'LF_Air',
      sourceRef: 'Log_ModeSplit',
      targetRef: 'Log_BookAir',
      name: 'Air Freight',
    })
    .addSequenceFlow({
      id: 'LF_Ground',
      sourceRef: 'Log_ModeSplit',
      targetRef: 'Log_AssignGround',
      name: 'Ground Fleet',
    })
    .addSequenceFlow({
      id: 'LF_Ocean',
      sourceRef: 'Log_ModeSplit',
      targetRef: 'Log_BookOcean',
      name: 'Ocean Bulk',
    })
    .addSequenceFlow('LF_AirJ', 'Log_BookAir', 'Log_ModeJoin')
    .addSequenceFlow('LF_GndJ', 'Log_AssignGround', 'Log_ModeJoin')
    .addSequenceFlow('LF_OcnJ', 'Log_BookOcean', 'Log_ModeJoin')
    .addSequenceFlow('LF_ToAck', 'Log_ModeJoin', 'Log_SendAck')
    .addSequenceFlow('LF_ToLink', 'Log_SendAck', 'Log_LinkThrow')
    .addSequenceFlow('LF_CatchFork', 'Log_LinkCatch', 'Log_ForkTransit')
    .addSequenceFlow('LF_ForkTel', 'Log_ForkTransit', 'Log_Telemetry')
    .addSequenceFlow('LF_ForkPhys', 'Log_ForkTransit', 'Log_LoadHub')
    .addSequenceFlow('LF_HubCustoms', 'Log_LoadHub', 'Sub_CustomsClearance')
    .addSequenceFlow('LF_CustomsSync', 'Sub_CustomsClearance', 'Log_SyncTransit')
    .addSequenceFlow('LF_BndBroker', 'Log_BndCustomsHold', 'Log_FileBroker')
    .addSequenceFlow('LF_BrokerEnd', 'Log_FileBroker', 'Log_EndBroker')
    .addSequenceFlow('LF_TelEta', 'Log_Telemetry', 'Log_NotifyEta')
    .addSequenceFlow('LF_EtaSync', 'Log_NotifyEta', 'Log_SyncTransit')
    .addSequenceFlow('LF_SyncDel', 'Log_SyncTransit', 'Log_DeliverMerge')
    .addSequenceFlow('LF_MergeDel', 'Log_DeliverMerge', 'Log_FinalMile')
    .addSequenceFlow('LF_DelPod', 'Log_FinalMile', 'Log_PodGate')
    .addSequenceFlow({
      id: 'LF_PodOk',
      sourceRef: 'Log_PodGate',
      targetRef: 'Log_SendPod',
      name: 'Signed',
    })
    .addSequenceFlow('LF_PodEnd', 'Log_SendPod', 'Log_EndDelivered')
    .addSequenceFlow({
      id: 'LF_PodRetry',
      sourceRef: 'Log_PodGate',
      targetRef: 'Log_Reschedule',
      name: 'Failed Attempt',
    })
    .addSequenceFlow('LF_ReschedLoop', 'Log_Reschedule', 'Log_DeliverMerge');

  setDefaultFlow(builder, 'Log_ModeSplit', 'LF_Ground');
  setDefaultFlow(builder, 'Log_PodGate', 'LF_PodOk');
  attachDataOutput(builder, {
    id: 'DOA_Tms',
    taskId: 'Log_ValidateAddr',
    targetId: 'Store_Tms',
  });
}

function addCollaborationMessageFlows(builder: BpmnBuilder): void {
  builder
    .addMessageFlow({
      id: 'MF_OrderReq',
      sourceRef: 'Cust_SubmitOrder',
      targetRef: 'Ord_Start',
      name: 'Purchase Order',
    })
    .addMessageFlow({
      id: 'MF_RevReq',
      sourceRef: 'Ord_SendRevision',
      targetRef: 'Cust_CatchRevision',
      name: 'Revision Request',
    })
    .addMessageFlow({
      id: 'MF_Confirm',
      sourceRef: 'Ord_SendConfirm',
      targetRef: 'Cust_CatchConfirm',
      name: 'Order Confirmation',
    })
    .addMessageFlow({
      id: 'MF_Invoice',
      sourceRef: 'Fin_IssueInvoice',
      targetRef: 'Cust_ReceiveInvoice',
      name: 'Commercial Invoice',
    })
    .addMessageFlow({
      id: 'MF_Dispatch',
      sourceRef: 'SubF_Dispatch',
      targetRef: 'Log_Start',
      name: 'Dispatch Manifest',
    })
    .addMessageFlow({
      id: 'MF_CarrierAck',
      sourceRef: 'Log_SendAck',
      targetRef: 'Ful_ReceiveAck',
      name: 'Carrier Acknowledgment',
    })
    .addMessageFlow({
      id: 'MF_ClearingCapture',
      sourceRef: 'Fin_Capture',
      targetRef: 'Pool_Clearinghouse',
      name: 'Settlement Batch',
    })
    .addMessageFlow({
      id: 'MF_ClearingConfirm',
      sourceRef: 'Pool_Clearinghouse',
      targetRef: 'Fin_PostLedger',
      name: 'Clearing Confirmation',
    });
}

/**
 * Composes an ambitious, deterministic, multi-pool enterprise collaboration
 * exercising rich branching (multi-way XOR, nested OR/AND/XOR, Event-Based
 * gateways, default/conditional flows, bypass corridors, return-path loops)
 * alongside every cross-iteration BPMN construct (white-box & black-box pools,
 * swimlanes, message flows, nested SubProcess, AdHocSubProcess, EventSubProcess,
 * interrupting/non-interrupting boundary events, compensation tasks & subprocesses,
 * link/timer/signal/message/escalation events, and data/text artifacts).
 */
export async function composeMediumBenchmark(): Promise<ScaledProcessResult> {
  const builder = new BpmnBuilder('Proc_Customer');

  buildCustomerPortalPool(builder);
  buildEnterprisePlatformPool(builder);
  buildLogisticsPool(builder);
  addBlackBoxParticipant(builder, 'Pool_Clearinghouse', 'Payment Clearinghouse');
  addCollaborationMessageFlows(builder);

  const xml = await builder.toXml();
  const { nodeCount, edgeCount } = countDiagramElements(xml);
  return { xml, nodeCount, edgeCount };
}
