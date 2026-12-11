"use client";
import { RequestState } from "@/components/RequestState";
import { TableFrame } from "@/components/TableFrame";
import TierBadge from "@/components/TierBadge";
import Link from "next/link";
import { useContext, useState } from "react";
import { api } from "@/lib/api";
import { callStageLabel } from "@/lib/callWorkflow";
import { RoleContext } from "@/lib/navigation";
import { useApi } from "@/lib/useApi";

const TIERS = [
  ["URGENT", "Urgent"],
  ["EARLY", "Early follow-up"],
  ["TREATMENT_RESPONSE", "Treatment response"],
  ["METABOLIC", "Metabolic follow-up"],
  ["LONG_TERM", "Long-term monitoring"],
];

export default function AgentQueue() {
  const role = useContext(RoleContext);
  const [protocolTier, setProtocolTier] = useState("");
  const [agentId, setAgentId] = useState("");
  const [msg, setMsg] = useState("");
  const agents = useApi<any[]>(role === "ADMIN" ? "/crm-agents" : "/agent/queue");
  const qs = new URLSearchParams({
    ...(protocolTier && { protocol_tier: protocolTier }),
    ...(role === "ADMIN" && agentId && { agent_id: agentId }),
  }).toString();
  const { data, error, reload } = useApi<any[]>(`/agent/queue${qs ? `?${qs}` : ""}`);
  const full = data?.[0] ? "retest_tier" in data[0] : role === "ADMIN";

  async function acceptCase(id: number) {
    setMsg("");
    try {
      await api(`/followups/${id}/accept`, { method: "POST" });
      reload();
    } catch (err: any) {
      setMsg(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">My queue</h1>
          <p className="text-sm text-slate-600">Assigned CRM calling cases: urgent and escalations first, then retest potential and due date.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {role === "ADMIN" && (
            <select aria-label="CRM agent filter" className="rounded border bg-white px-2 py-1 text-sm" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <option value="">All CRM agents</option>
              {(agents.data ?? []).map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          {full && (
            <select aria-label="Urgency tier filter" className="rounded border bg-white px-2 py-1 text-sm" value={protocolTier} onChange={(e) => setProtocolTier(e.target.value)}>
              <option value="">All urgency tiers</option>
              {TIERS.map(([code, lbl]) => <option key={code} value={code}>{lbl}</option>)}
            </select>
          )}
        </div>
      </div>
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
      <RequestState loading={!data} error={error} retry={reload} empty={data?.length === 0 ? "No cases assigned to you right now." : undefined} />
      {!error && !!data?.length && (
        <TableFrame label="Assigned calling cases">
          <table className="w-full bg-white text-left text-sm shadow">
            <thead>
              <tr>
                <th className="p-2">{full ? "Patient" : "Customer"}</th>
                <th>Urgency</th>
                <th>Priority</th>
                {full && <th>Potential</th>}
                <th>Status</th>
                <th>Retest schedule</th>
                <th>Comments</th>
                <th>Accepted</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.id} className={`border-t ${f.priority === "ESCALATION" || f.protocol_tier === "URGENT" ? "bg-red-50" : ""}`}>
                  <td className="p-2">
                    {full ? <Link className="underline" href={`/followups/view?id=${f.id}`}>{f.patient_name}</Link> : f.patient_name}
                  </td>
                  <td><TierBadge label={f.protocol_tier_label} colour={f.protocol_tier_colour} /></td>
                  <td className={f.priority === "ESCALATION" ? "font-medium text-red-700" : ""}>{f.priority === "ESCALATION" ? "Escalation" : "Routine"}</td>
                  {full && <td>{f.retest_tier} ({f.retest_score})</td>}
                  <td>{callStageLabel(f.stage)}</td>
                  <td className="text-xs">
                    {f.retest_status === "SCHEDULE_PENDING" ? (
                      <span className="inline-block rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">Retest date pending</span>
                    ) : f.retest_window_start ? (
                      <span>{f.retest_window_start}{f.retest_window_end && f.retest_window_end !== f.retest_window_start ? ` → ${f.retest_window_end}` : ""}</span>
                    ) : "—"}
                  </td>
                  <td>{f.unread_comments > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{f.unread_comments} new</span>}</td>
                  <td>
                    {f.accepted ? "Yes" : (
                      <button type="button" className="underline text-sky-700" onClick={() => acceptCase(f.id)}>Accept</button>
                    )}
                  </td>
                  <td className="p-2">
                    <Link href={`/caller-card/view?id=${f.id}`} className="inline-block rounded bg-sky-600 px-3 py-1 text-white hover:bg-sky-700">Open Call</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </div>
  );
}
