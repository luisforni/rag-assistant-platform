import { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useNavigate, Link } from "react-router-dom";
import RateLimitWarning from "../ui/RateLimitWarning";

export default function Register() {
  const { registerUser, loading, error, rateLimitSecs } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    email: "",
    full_name: "",
    password: "",
    confirmPassword: "",
  });
  const [localError, setLocalError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);

    if (form.password !== form.confirmPassword) {
      setLocalError("Passwords do not match.");
      return;
    }

    const ok = await registerUser({
      email: form.email,
      full_name: form.full_name,
      password: form.password,
    });

    if (ok) navigate("/login");
  };

  const field = (label, key, type = "text") => (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        type={type}
        required
        className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg p-8">
        <h1 className="text-2xl font-bold text-gray-800 mb-6">Create an account</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          {field("Full name", "full_name")}
          {field("Email", "email", "email")}
          {field("Password", "password", "password")}
          {field("Confirm password", "confirmPassword", "password")}

          <RateLimitWarning retryAfterSecs={rateLimitSecs} />
          {(error || localError) && !rateLimitSecs && (
            <p className="text-red-500 text-sm">{localError || error}</p>
          )}

          <button
            type="submit"
            disabled={loading || rateLimitSecs > 0}
            className="w-full bg-blue-600 text-white py-2 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 transition"
          >
            {loading ? "Creating account…" : "Register"}
          </button>
        </form>
        <p className="mt-4 text-sm text-gray-600 text-center">
          Already have an account?{" "}
          <Link to="/login" className="text-blue-600 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
