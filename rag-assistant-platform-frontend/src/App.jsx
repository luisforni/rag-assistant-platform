import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import Login from "./components/Auth/Login";
import Register from "./components/Auth/Register";
import ChatWindow from "./components/Chat/ChatWindow";
import DocumentUpload from "./components/Documents/DocumentUpload";
import { useAuth } from "./hooks/useAuth";

function ProtectedLayout() {
  const { isAuthenticated, logout } = useAuth();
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
        <div className="flex-1 overflow-y-auto">
          <DocumentUpload />
        </div>
      </aside>

      {/* Main Chat */}
      <main className="flex-1 flex flex-col">
        <ChatWindow />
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

