import axios from "axios";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000/api/v1";

const api = axios.create({ baseURL: BASE_URL });

// ─── Request interceptor: attach JWT + active org ──────────────────────────────────
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  const orgId = localStorage.getItem("active_org_id");
  if (orgId) config.headers["X-Org-ID"] = orgId;
  return config;
});

// ─── Response interceptor: auto-refresh on 401, surface 429 ────────────────────────────
let _refreshPromise = null;

/**
 * Build a structured error for HTTP 429 responses so any component can show
 * a rate-limit countdown without duplicating logic.
 */
function _rateLimitError(response) {
  const retryAfter = parseInt(response.headers?.["retry-after"] || "60", 10);
  const err = new Error("Too many requests. Please wait before trying again.");
  err.isRateLimit = true;
  err.retryAfter = Number.isFinite(retryAfter) ? retryAfter : 60;
  return err;
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    // Surface 429 before any retry logic so callers receive a rich error object.
    if (err.response?.status === 429) {
      return Promise.reject(_rateLimitError(err.response));
    }

    const original = err.config;
    if (err.response?.status === 401 && !original._retry) {
      original._retry = true;
      const refreshToken = localStorage.getItem("refresh_token");
      if (!refreshToken) { _logout(); return Promise.reject(err); }

      if (!_refreshPromise) {
        _refreshPromise = axios
          .post(`${BASE_URL}/auth/refresh`, { refresh_token: refreshToken })
          .then(({ data }) => {
            localStorage.setItem("access_token", data.access_token);
            localStorage.setItem("refresh_token", data.refresh_token);
            return data.access_token;
          })
          .catch(() => { _logout(); return Promise.reject(new Error("Session expired")); })
          .finally(() => { _refreshPromise = null; });
      }
      try {
        const newToken = await _refreshPromise;
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      } catch { return Promise.reject(err); }
    }
    return Promise.reject(err);
  }
);

async function _logout() {
  // Best-effort: tell the server to revoke both tokens before clearing storage.
  // If the call fails (network error, already expired) we still log out locally.
  try {
    const refreshToken = localStorage.getItem("refresh_token");
    await api.post("/auth/logout", { refresh_token: refreshToken });
  } catch {
    // ignore — local logout proceeds regardless
  } finally {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("user_profile");
    localStorage.removeItem("active_org_id");
    window.location.href = "/login";
  }
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const register = (data) => api.post("/auth/register", data);
export const getMe = () => api.get("/auth/me");
export const login = async (email, password) => {
  const resp = await api.postForm("/auth/token", { username: email, password });
  localStorage.setItem("access_token", resp.data.access_token);
  localStorage.setItem("refresh_token", resp.data.refresh_token);
  // Fetch and cache the user profile so isSuperuser is available immediately
  const { data: profile } = await api.get("/auth/me");
  localStorage.setItem("user_profile", JSON.stringify(profile));
  return resp;
};
export const logout = () => _logout();

// ─── Documents ────────────────────────────────────────────────────────────────
const DOC_PAGE_SIZE = 20;
export const listDocuments = (skip = 0, limit = DOC_PAGE_SIZE) =>
  api.get("/documents/", { params: { skip, limit } });
export const getDocument = (id) => api.get(`/documents/${id}`);
export const downloadDocument = (id) =>
  api.get(`/documents/${id}/download`, { responseType: "blob" });
export const uploadDocument = (file, onProgress) => {
  const form = new FormData();
  form.append("file", file);
  return api.post("/documents/upload", form, {
    headers: { "Content-Type": "multipart/form-data" },
    onUploadProgress: (e) => onProgress && onProgress(Math.round((e.loaded * 100) / e.total)),
  });
};
export const deleteDocument = (id) => api.delete(`/documents/${id}`);

// ─── Admin ────────────────────────────────────────────────────────────────────
export const getAuditLogs = ({ skip = 0, limit = 25, action } = {}) =>
  api.get("/audit-logs/", { params: { skip, limit, ...(action ? { action } : {}) } });

// ─── Admin — Users ─────────────────────────────────────────────────────
export const listUsers = ({ skip = 0, limit = 25, email } = {}) =>
  api.get("/users/", { params: { skip, limit, ...(email ? { email } : {}) } });
export const updateUser = (id, data) => api.patch(`/users/${id}`, data);
export const changeUserPassword = (id, newPassword) =>
  api.post(`/users/${id}/change-password`, { new_password: newPassword });

// ─── Organizations ───────────────────────────────────────────────────────────────
export const listOrgs = () => api.get("/organizations/");
export const createOrg = (name, slug) => api.post("/organizations/", { name, slug });
export const getOrg = (id) => api.get(`/organizations/${id}`);
export const updateOrg = (id, name) => api.patch(`/organizations/${id}`, { name });
export const deleteOrg = (id) => api.delete(`/organizations/${id}`);
export const inviteMember = (orgId, email, role = "member") =>
  api.post(`/organizations/${orgId}/members`, { email, role });
export const updateMemberRole = (orgId, userId, role) =>
  api.patch(`/organizations/${orgId}/members/${userId}`, { role });
export const removeMember = (orgId, userId) =>
  api.delete(`/organizations/${orgId}/members/${userId}`);

// ─── Chat ──────────────────────────────────────────────────────────────────────
export const sendMessage = (question, history) =>
  api.post("/chat/", { question, history, stream: false });
