import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  getAuditLogs,
  listUsers,
  updateUser,
  changeUserPassword,
} from "../../services/api";

const PAGE_SIZE = 25;

// â”€â”€â”€ Shared primitives â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const ACTION_COLORS = {
  "auth.login":      "bg-blue-100 text-blue-700",
  "auth.logout":     "bg-gray-100 text-gray-600",
  "auth.register":   "bg-green-100 text-green-700",
  "document.upload": "bg-purple-100 text-purple-700",
  "document.delete": "bg-red-100 text-red-700",
  "user.update":     "bg-amber-100 text-amber-700",
  "user.change_password": "bg-orange-100 text-orange-700",
};

function ActionBadge({ action }) {
  const cls = ACTION_COLORS[action] ?? "bg-gray-100 text-gray-500";
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${cls}`}>
      {action}
    </span>
  );
}

function Pagination({ skip, total, limit, onPrev, onNext }) {
  const page = Math.floor(skip / limit) + 1;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="flex items-center justify-between text-sm text-gray-500 mt-3">
      <span>
        {total === 0
          ? "No entries"
          : `${skip + 1}â€“${Math.min(skip + limit, total)} of ${total}`}
      </span>
      <div className="flex gap-2">
        <button onClick={onPrev} disabled={skip === 0}
          className="px-3 py-1 rounded border disabled:opacity-40 hover:bg-gray-50 transition">
          â† Prev
        </button>
        <span className="px-3 py-1">{page} / {totalPages}</span>
        <button onClick={onNext} disabled={skip + limit >= total}
          className="px-3 py-1 rounded border disabled:opacity-40 hover:bg-gray-50 transition">
          Next â†’
        </button>
      </div>
    </div>
  );
}

// â”€â”€â”€ Audit Logs tab â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function AuditLogsTab() {
  const [logs, setLogs]       = useState([]);
  const [total, setTotal]     = useState(0);
  const [skip, setSkip]       = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState(null);
  const [filter, setFilter]   = useState("");
  const [search, setSearch]   = useState("");

  const fetchLogs = useCallback(async (offset, actionFilter) => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await getAuditLogs({
        skip: offset,
        limit: PAGE_SIZE,
        action: actionFilter || undefined,
      });
      setLogs(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchLogs(skip, search); }, [fetchLogs, skip, search]);

  const handleSearch = (e) => {
    e.preventDefault();
    setSkip(0);
    setSearch(filter.trim());
  };

  return (
    <div>
      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-5">
        {[
          { label: "Total entries", value: total },
          { label: "Page size", value: PAGE_SIZE },
          { label: "Current page", value: Math.floor(skip / PAGE_SIZE) + 1 },
          { label: "Total pages", value: Math.max(1, Math.ceil(total / PAGE_SIZE)) },
        ].map(({ label, value }) => (
          <div key={label} className="bg-white rounded-xl border p-4 shadow-sm">
            <p className="text-xs text-gray-400 uppercase tracking-wide">{label}</p>
            <p className="text-2xl font-semibold text-gray-700 mt-1">{value}</p>
          </div>
        ))}
      </div>

      {/* Filter */}
      <form onSubmit={handleSearch} className="flex gap-2 mb-4">
        <input type="text" placeholder="Filter by action prefix, e.g. document"
          value={filter} onChange={(e) => setFilter(e.target.value)}
          className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        <button type="submit"
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition">
          Search
        </button>
        {search && (
          <button type="button"
            onClick={() => { setFilter(""); setSearch(""); setSkip(0); }}
            className="px-4 py-2 rounded-lg text-sm border hover:bg-gray-50 transition">
            Clear
          </button>
        )}
      </form>

      {/* Table */}
      <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
        {loading && <div className="p-8 text-center text-sm text-gray-400">Loadingâ€¦</div>}
        {error   && <div className="p-6 text-center text-sm text-red-500">{error}</div>}
        {!loading && !error && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b">
                <tr>
                  {["Timestamp", "Action", "User ID", "Resource", "IP"].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No entries found.</td></tr>
                ) : logs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50 transition">
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{new Date(log.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3 whitespace-nowrap"><ActionBadge action={log.action} /></td>
                    <td className="px-4 py-3 text-gray-500 font-mono text-xs max-w-[160px] truncate" title={log.user_id}>{log.user_id ?? "â€”"}</td>
                    <td className="px-4 py-3 text-gray-500 text-xs">
                      {log.resource_type
                        ? <span>{log.resource_type}{log.resource_id && <span className="text-gray-400"> Â· {log.resource_id.slice(0, 8)}â€¦</span>}</span>
                        : "â€”"}
                    </td>
                    <td className="px-4 py-3 text-gray-400 font-mono text-xs">{log.ip_address ?? "â€”"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pagination skip={skip} total={total} limit={PAGE_SIZE}
        onPrev={() => setSkip((s) => Math.max(0, s - PAGE_SIZE))}
        onNext={() => setSkip((s) => s + PAGE_SIZE)} />
    </div>
  );
}

// â”€â”€â”€ Password modal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function PasswordModal({ user, onClose }) {
  const [pw, setPw]       = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await changeUserPassword(user.id, pw);
      toast.success(`Password updated for ${user.email}`);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Failed to change password");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
        <h3 className="font-semibold text-gray-800 mb-1">Change password</h3>
        <p className="text-xs text-gray-400 mb-4">{user.email}</p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            placeholder="New password (â‰¥8 chars, 1 uppercase, 1 digit)"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            required
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm border hover:bg-gray-50 transition">
              Cancel
            </button>
            <button type="submit" disabled={saving || pw.length < 8}
              className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40 transition">
              {saving ? "Savingâ€¦" : "Update"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// â”€â”€â”€ Users tab â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function UsersTab() {
  const [users, setUsers]         = useState([]);
  const [total, setTotal]         = useState(0);
  const [skip, setSkip]           = useState(0);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState(null);
  const [emailFilter, setEmailFilter] = useState("");
  const [searchEmail, setSearchEmail] = useState("");
  const [pwTarget, setPwTarget]   = useState(null); // user for password modal

  const fetchUsers = useCallback(async (offset, email) => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await listUsers({ skip: offset, limit: PAGE_SIZE, email: email || undefined });
      setUsers(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchUsers(skip, searchEmail); }, [fetchUsers, skip, searchEmail]);

  const handleSearch = (e) => { e.preventDefault(); setSkip(0); setSearchEmail(emailFilter.trim()); };

  const toggleField = async (user, field) => {
    try {
      const { data } = await updateUser(user.id, { [field]: !user[field] });
      setUsers((prev) => prev.map((u) => (u.id === user.id ? data : u)));
      toast.success(`${field} updated for ${user.email}`);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Update failed");
    }
  };

  return (
    <div>
      {pwTarget && <PasswordModal user={pwTarget} onClose={() => { setPwTarget(null); fetchUsers(skip, searchEmail); }} />}

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-5">
        {[
          { label: "Total users", value: total },
          { label: "Page size", value: PAGE_SIZE },
          { label: "Current page", value: Math.floor(skip / PAGE_SIZE) + 1 },
          { label: "Total pages", value: Math.max(1, Math.ceil(total / PAGE_SIZE)) },
        ].map(({ label, value }) => (
          <div key={label} className="bg-white rounded-xl border p-4 shadow-sm">
            <p className="text-xs text-gray-400 uppercase tracking-wide">{label}</p>
            <p className="text-2xl font-semibold text-gray-700 mt-1">{value}</p>
          </div>
        ))}
      </div>

      {/* Search */}
      <form onSubmit={handleSearch} className="flex gap-2 mb-4">
        <input type="text" placeholder="Filter by email"
          value={emailFilter} onChange={(e) => setEmailFilter(e.target.value)}
          className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        <button type="submit"
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition">
          Search
        </button>
        {searchEmail && (
          <button type="button"
            onClick={() => { setEmailFilter(""); setSearchEmail(""); setSkip(0); }}
            className="px-4 py-2 rounded-lg text-sm border hover:bg-gray-50 transition">
            Clear
          </button>
        )}
      </form>

      {/* Table */}
      <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
        {loading && <div className="p-8 text-center text-sm text-gray-400">Loadingâ€¦</div>}
        {error   && <div className="p-6 text-center text-sm text-red-500">{error}</div>}
        {!loading && !error && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b">
                <tr>
                  {["Email", "Name", "Active", "Superuser", "Joined", "Actions"].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {users.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No users found.</td></tr>
                ) : users.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-50 transition">
                    <td className="px-4 py-3 text-gray-700 font-medium">{u.email}</td>
                    <td className="px-4 py-3 text-gray-500">{u.full_name}</td>

                    {/* Active toggle */}
                    <td className="px-4 py-3">
                      <button
                        onClick={() => toggleField(u, "is_active")}
                        className={`w-10 h-5 rounded-full transition-colors ${u.is_active ? "bg-green-400" : "bg-gray-300"}`}
                        title={u.is_active ? "Click to deactivate" : "Click to activate"}
                      >
                        <span className={`block w-4 h-4 m-0.5 rounded-full bg-white shadow transition-transform ${u.is_active ? "translate-x-5" : "translate-x-0"}`} />
                      </button>
                    </td>

                    {/* Superuser toggle */}
                    <td className="px-4 py-3">
                      <button
                        onClick={() => toggleField(u, "is_superuser")}
                        className={`w-10 h-5 rounded-full transition-colors ${u.is_superuser ? "bg-amber-400" : "bg-gray-300"}`}
                        title={u.is_superuser ? "Click to remove superuser" : "Click to grant superuser"}
                      >
                        <span className={`block w-4 h-4 m-0.5 rounded-full bg-white shadow transition-transform ${u.is_superuser ? "translate-x-5" : "translate-x-0"}`} />
                      </button>
                    </td>

                    <td className="px-4 py-3 text-gray-400 text-xs whitespace-nowrap">
                      {new Date(u.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => setPwTarget(u)}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        Change pwd
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pagination skip={skip} total={total} limit={PAGE_SIZE}
        onPrev={() => setSkip((s) => Math.max(0, s - PAGE_SIZE))}
        onNext={() => setSkip((s) => s + PAGE_SIZE)} />
    </div>
  );
}

// â”€â”€â”€ Main AdminPanel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const TABS = ["Audit Logs", "Users"];

export default function AdminPanel() {
  const [tab, setTab] = useState("Audit Logs");

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-800">Admin Panel</h1>
        <p className="text-sm text-gray-500 mt-1">Visible to superusers only</p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 mb-6 border-b">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition -mb-px border-b-2 ${
              tab === t
                ? "border-blue-600 text-blue-600 bg-white"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Audit Logs" && <AuditLogsTab />}
      {tab === "Users"      && <UsersTab />}
    </div>
  );
}

