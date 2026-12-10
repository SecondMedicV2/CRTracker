"use client";
import { RequestState } from "@/components/RequestState";
import { TableFrame } from "@/components/TableFrame";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";

export default function CrmAgents() {
  const { data, error, reload } = useApi<any[]>("/crm-agents");
  const users = useApi<any[]>("/users");
  const callerUsers = (users.data ?? []).filter((u) => u.role === "CALLER" && u.active);
  const [f, setF] = useState({ name: "", user_id: "", team: "", languages: "en,hi", phone: "", priority_order: "100", in_pilot: false });
  const [msg, setMsg] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/crm-agents", {
        method: "POST",
        body: {
          name: f.name,
          user_id: f.user_id ? Number(f.user_id) : null,
          team: f.team,
          languages: f.languages.split(",").map((s) => s.trim()).filter(Boolean),
          phone: f.phone,
          priority_order: Number(f.priority_order) || 100,
          in_pilot: f.in_pilot,
        },
      });
      setF({ ...f, name: "", user_id: "", team: "", phone: "" });
      setMsg("");
      reload();
    } catch (err: any) {
      setMsg(err.message);
    }
  }

  async function toggleActive(a: any) {
    try {
      await api(`/crm-agents/${a.id}`, {
        method: "PUT",
        body: { ...a, active: !a.active },
      });
      reload();
    } catch (err: any) {
      setMsg(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">CRM Agents</h1>
        <p className="mt-1 text-sm text-slate-600">Manage calling agents, link login accounts, and configure language/pilot queue assignment.</p>
      </div>
      <form onSubmit={add} className="grid gap-2 rounded bg-white p-4 shadow md:grid-cols-7">
        <input className="rounded border p-2" placeholder="Agent name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <select aria-label="Linked login user" className="rounded border p-2" value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}>
          <option value="">Link login (optional)</option>
          {callerUsers.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
        </select>
        <input className="rounded border p-2" placeholder="Team / desk" value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })} />
        <input className="rounded border p-2" placeholder="Languages (en,hi)" value={f.languages} onChange={(e) => setF({ ...f, languages: e.target.value })} />
        <input className="rounded border p-2" placeholder="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={f.in_pilot} onChange={(e) => setF({ ...f, in_pilot: e.target.checked })} /> In pilot</label>
        <button className="rounded bg-slate-900 p-2 text-white">Add CRM agent</button>
      </form>
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
      <RequestState loading={!data} error={error} retry={reload} empty={data?.length === 0 ? "No CRM agents added yet." : undefined} />
      {!error && !!data?.length && (
        <TableFrame label="CRM Agents">
          <table className="w-full bg-white text-left text-sm shadow">
            <thead>
              <tr>
                <th className="p-2">Name</th><th>Linked User</th><th>Team</th><th>Languages</th><th>Phone</th><th>Pilot</th><th>Order</th><th>Status</th><th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.map((a) => {
                const u = (users.data ?? []).find((x) => x.id === a.user_id);
                return (
                  <tr key={a.id} className="border-t">
                    <td className="p-2 font-medium">{a.name}</td>
                    <td>{u ? u.email : a.user_id ? `User #${a.user_id}` : "Unlinked"}</td>
                    <td>{a.team}</td>
                    <td>{(a.languages ?? []).join(", ")}</td>
                    <td>{a.phone}</td>
                    <td>{a.in_pilot ? "Yes" : ""}</td>
                    <td>{a.priority_order}</td>
                    <td>{a.active ? "Active" : "Disabled"}</td>
                    <td><button type="button" className="underline" onClick={() => toggleActive(a)}>{a.active ? "Disable" : "Enable"}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}
    </div>
  );
}
