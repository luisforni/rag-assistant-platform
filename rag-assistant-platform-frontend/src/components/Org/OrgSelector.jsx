import { useState } from "react";
import toast from "react-hot-toast";
import { createOrg } from "../../services/api";

/**
 * Drop-down that lets the user switch between their workspaces and create new ones.
 * Renders compactly in the sidebar of the main layout.
 */
export default function OrgSelector({ orgs, activeOrgId, setActiveOrgId, refresh }) {
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", slug: "" });
  const [saving, setSaving] = useState(false);

  const toSlug = (name) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await createOrg(form.name, form.slug);
      toast.success(`Workspace "${data.name}" created`);
      await refresh();
      setActiveOrgId(data.id);
      setCreating(false);
      setForm({ name: "", slug: "" });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Failed to create workspace");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="px-3 py-2 border-b bg-gray-50 text-xs">
      {/* Selector row */}
      <div className="flex items-center gap-1.5">
        <select
          value={activeOrgId ?? ""}
          onChange={(e) => setActiveOrgId(e.target.value)}
          className="flex-1 bg-white border border-gray-200 rounded px-2 py-1 text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-400 truncate"
        >
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.is_personal ? `🏠 ${o.name}` : `🏢 ${o.name}`}
            </option>
          ))}
        </select>

        <button
          onClick={() => setCreating((c) => !c)}
          title={creating ? "Cancel" : "New workspace"}
          className="shrink-0 px-1.5 py-1 rounded text-blue-600 hover:bg-blue-50 transition font-medium"
        >
          {creating ? "✕" : "+ New"}
        </button>
      </div>

      {/* Create form */}
      {creating && (
        <form onSubmit={handleCreate} className="mt-2 space-y-1.5">
          <input
            required
            placeholder="Workspace name"
            value={form.name}
            onChange={(e) =>
              setForm({ name: e.target.value, slug: toSlug(e.target.value) })
            }
            className="w-full border border-gray-200 rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
          <input
            required
            placeholder="slug (e.g. acme-corp)"
            value={form.slug}
            onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
            pattern="[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]"
            title="3–50 chars: lowercase letters, digits, hyphens"
            className="w-full border border-gray-200 rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
          <button
            type="submit"
            disabled={saving}
            className="w-full bg-blue-600 text-white rounded px-2 py-1 hover:bg-blue-700 disabled:opacity-40 transition"
          >
            {saving ? "Creating…" : "Create"}
          </button>
        </form>
      )}
    </div>
  );
}
