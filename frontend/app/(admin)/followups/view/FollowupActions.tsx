"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { callStageLabel } from "@/lib/callWorkflow";
import { useApi } from "@/lib/useApi";

const fmt = (d?: string) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "");

export default function FollowupActions({ fid }: { fid: string }) {
  const wf = useApi<any>(`/followups/${fid}/workflow`);
  const comments = useApi<any[]>(`/followups/${fid}/comments`);
  const [msg, setMsg] = useState("");
  const [notes, setNotes] = useState("");
  const [comment, setComment] = useState("");
  const [shared, setShared] = useState(false);
  const w = wf.data;
  const run = (p: Promise<any>) => p.then(() => { setMsg(""); wf.reload(); comments.reload(); }).catch((e) => setMsg(e.message));
  if (!w) return null;
  const open = !["COMPLETED", "RETEST_RECOMMENDED", "RETEST_ORDERED", "DECLINED", "WRONG_NUMBER"].includes(w.stage);

  return (
    <section className="space-y-3 rounded bg-white p-4 text-sm shadow">
      <h2 className="text-lg font-semibold">Call and outcome</h2>
      {msg && <p role="alert" className="text-red-600">{msg}</p>}
      <div>
        Stage <b>{callStageLabel(w.stage)}</b> · consent {w.consent ? `recorded ${fmt(w.consent.given_at)}` : "not recorded"}
        {w.accepted_at ? <> · accepted</> : <> · <button className="underline" onClick={() => run(api(`/followups/${fid}/accept`, { method: "POST" }))}>Accept this case</button></>}
      </div>
      {!w.consent && open && (
        <button className="rounded border px-3 py-1" onClick={() => run(api(`/followups/${fid}/consent`, { method: "POST" }))}>Record consent</button>
      )}
      {open && (
        <div className="space-y-2 rounded border p-3">
          <textarea className="h-16 w-full rounded border p-1" placeholder="Call notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button className="rounded bg-slate-900 px-3 py-1 text-white disabled:opacity-40" disabled={!w.consent}
              onClick={() => run(api(`/followups/${fid}/calls`, { method: "POST", body: { outcome: "COMPLETED", notes } }))}>Mark completed</button>
            <button className="rounded border px-3 py-1"
              onClick={() => run(api(`/followups/${fid}/calls`, { method: "POST", body: { outcome: "CALL_LATER", call_later_at: new Date(Date.now() + 86400_000).toISOString(), notes } }))}>Schedule callback (+1d)</button>
          </div>
          {!w.consent && <p className="text-xs text-slate-600">Record consent before marking completed.</p>}
        </div>
      )}
      {(w.recommendations ?? []).map((r: any) => (
        <div key={r.id}>Recommended: {r.test_codes.join(", ")} · {r.ordered ? `ordered (${r.ordered_ref || "no reference"})` : (
          <button className="underline" onClick={() => { const ref = prompt("Order reference (optional)") ?? ""; run(api(`/retest-recommendations/${r.id}/ordered`, { method: "POST", body: { ordered_ref: ref } })); }}>Mark as ordered</button>)}</div>
      ))}
      <div>
        <div className="font-medium">Comments</div>
        <ul className="space-y-1">{(comments.data ?? []).map((c) => <li key={c.id} className={c.urgent ? "font-medium text-red-700" : ""}>{c.by} ({c.role === "CALLER" ? "CRM Agent" : c.role}, {fmt(c.at)}): {c.text}</li>)}</ul>
        <textarea className="mt-1 h-14 w-full rounded border p-1" placeholder="Add a note" value={comment} onChange={(e) => setComment(e.target.value)} />
        <label className="mr-3"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> CRM agent can read this</label>
        <button className="rounded border px-3 py-1 disabled:opacity-40" disabled={!comment.trim()}
          onClick={() => run(api(`/followups/${fid}/comments`, { method: "POST", body: { text: comment, for_caller: shared } }).then(() => setComment("")))}>Add note</button>
      </div>
    </section>
  );
}
