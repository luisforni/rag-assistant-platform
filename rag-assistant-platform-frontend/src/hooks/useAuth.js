import { useState, useCallback } from "react";
import { login as apiLogin, register as apiRegister } from "../services/api";






export function useAuth() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const isAuthenticated = !!localStorage.getItem("access_token");

  const loginUser = useCallback(async (email, password) => {
    setLoading(true);
    setError(null);
    try {
      // api.js login() already stores access_token + refresh_token in localStorage
      await apiLogin(email, password);
      return true;
    } catch (err) {
      setError(err.response?.data?.detail || "Login failed");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  const registerUser = useCallback(async (payload) => {
    setLoading(true);
    setError(null);
    try {
      await apiRegister(payload);
      return true;
    } catch (err) {
      setError(err.response?.data?.detail || "Registration failed");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    window.location.href = "/login";
  }, []);

  return { isAuthenticated, loading, error, loginUser, registerUser, logout };
}
