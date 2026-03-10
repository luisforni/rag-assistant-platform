import axios from "axios";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000/api/v1";

const api = axios.create({ baseURL: BASE_URL });

// ─── Request interceptor: attach JWT ─────────────────────────────────────────
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ─── Response interceptor: auto-refresh on 401 ───────────────────────────────
let _refreshPromise = null;

api.interceptors.response.use(
  (res) => res,
  async (err) => {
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

function _logout() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  window.location.href = "/login";
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const register = (data) => api.post("/auth/register", data);
export const login = async (email, password) => {
  const resp = await api.postForm("/auth/token", { username: email, password });
  localStorage.setItem("access_token", resp.data.access_token);
  localStorage.setItem("refresh_token", resp.data.refresh_token);
  return resp;
};
export const logout = () => _logout();

// ─── Documents ────────────────────────────────────────────────────────────────
export const listDocuments = (skip = 0, limit = 100) =>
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

// ─── Chat (non-streaming fallback) ────────────────────────────────────────────
export const sendMessage = (question, history) =>
  api.post("/chat/", { question, history, stream: false });
