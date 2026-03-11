import { BrowserRouter, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import Login from "./components/Auth/Login";
import Register from "./components/Auth/Register";
import ChatWindow from "./components/Chat/ChatWindow";
import DocumentUpload from "./components/Documents/DocumentUpload";
import AdminPanel from "./components/Admin/AdminPanel";
import OrgSelector from "./components/Org/OrgSelector";
import { useAuth } from "./hooks/useAuth";
import { useOrg } from "./hooks/useOrg";

function ProtectedLayout() {
  const { isAuthenticated, isSuperuser, currentUser, logout } = useAuth();
  const { orgs, activeOrgId, setActiveOrgId, refresh: refreshOrgs } = useOrg();
  if (!isAuthenticated) return <Navigate to="/login" replace />;

  return (
    <div className="flex h-screen bg-gray-100">
      {/* Sidebar */}
      <aside className="w-72 bg-white border-r flex flex-col">
        <div className="p-4 border-b flex items-center justify-between">
          <span className="font-bold text-blue-600">RAG Assistant</span>
          <button onClick={logout} className="text-xs text-gray-400 hover:text-red-500 transition">
            Logout
          </button>
        </div>

        {/* Workspace selector */}
        <OrgSelector
          orgs={orgs}
          activeOrgId={activeOrgId}
          setActiveOrgId={setActiveOrgId}
          refresh={refreshOrgs}
        />

        {/* Navigation */}
        <nav className="flex gap-1 px-3 pt-3">
          <NavLink
            to="/chat"
            className={({ isActive }) =>
              `flex-1 text-center text-xs py-1.5 rounded-lg font-medium transition ${
                isActive ? "bg-blue-600 text-white" : "text-gray-500 hover:bg-gray-100"
              }`
            }
          >
            Chat
          </NavLink>
          {isSuperuser && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                `flex-1 text-center text-xs py-1.5 rounded-lg font-medium transition ${
                  isActive ? "bg-blue-600 text-white" : "text-gray-500 hover:bg-gray-100"
                }`
              }
            >
              Admin
            </NavLink>
          )}
        </nav>

        {/* Documents sidebar (always visible on chat route) */}
        <div className="flex-1 overflow-y-auto">
          <DocumentUpload />
        </div>

        {/* User badge */}
        {currentUser && (
          <div className="p-3 border-t text-xs text-gray-400 truncate">
            {currentUser.email}
            {isSuperuser && (
              <span className="ml-2 bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded text-[10px] font-medium">
                superuser
              </span>
            )}
          </div>
        )}
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col overflow-y-auto">
        <Routes>
          <Route path="/chat" element={<ChatWindow />} />
          <Route
            path="/admin"
            element={
              isSuperuser
                ? <AdminPanel />
                : <Navigate to="/chat" replace />
            }
          />
          <Route path="*" element={<Navigate to="/chat" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Toaster position="top-right" />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/*" element={<ProtectedLayout />} />
      </Routes>
    </BrowserRouter>
  );
}

