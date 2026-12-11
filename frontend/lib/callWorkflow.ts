const LABELS: Record<string, string> = {
  NOT_CALLED: "Ready to call",
  CALLED: "Contacted",
  CONSENT_GIVEN: "Consent recorded",
  COMPLETED: "Follow-up completed",
  CALL_LATER: "Callback scheduled",
  NOT_REACHABLE: "No answer",
  DECLINED: "Declined",
  WRONG_NUMBER: "Wrong number",
  DO_NOT_CALL: "Do not call",
};

export function callStageLabel(stage: string) {
  return LABELS[stage] ?? stage.replaceAll("_", " ").toLowerCase();
}
