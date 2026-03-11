import { useState, useCallback, useEffect } from "react";
import { login as apiLogin, register as apiRegister } from "../services/api";

function _getStoredProfile() {
  try {
    const raw = localStorage.getItem("user_profile");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function useAuth() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // Seconds remaining on a rate-limit cooldown (0 = no active limit).
  const [rateLimitSecs, setRateLimitSecs] = useState(0);

  // Count down rateLimitSecs every second until it reaches 0.
  useEffect(() => {
    if (rateLimitSecs <= 0) return;
    const id = setTimeout(() => setRateLimitSecs((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [rateLimitSecs]);

  const isAuthenticated = !!localStorage.getItem("access_token");
  const currentUser = _getStoredProfile();             // { id, email, full_name, is_superuser, … }
  const isSuperuser = currentUser?.is_superuser === true;

  const loginUser = useCallback(async (email, password) => {
    setLoading(true);
    setError(null);
    try {
      // api.js login() stores access_token, refresh_token AND user_profile in localStorage
      await apiLogin(email, password);
      return true;
    } catch (err) {
      if (err.isRateLimit) {
        setRateLimitSecs(err.retryAfter ?? 60);
        setError(err.message);
      } else {
        setError(err.response?.data?.detail || "Login failed");
        setRateLimitSecs(0);
      }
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
      if (err.isRateLimit) {
        setRateLimitSecs(err.retryAfter ?? 60);
        setError(err.message);
      } else {
        setError(err.response?.data?.detail || "Registration failed");
        setRateLimitSecs(0);
      }
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("user_profile");
    window.location.href = "/login";
  }, []);

  return {
    isAuthenticated, isSuperuser, currentUser,
    loading, error, rateLimitSecs,
    loginUser, registerUser, logout,
  };
}
