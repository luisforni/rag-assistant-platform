import { renderHook, act } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { useAuth } from "./useAuth";

vi.mock("../services/api", () => ({
  login: vi.fn(),
  register: vi.fn(),
}));

// Import after mock so we get the mocked versions
const { login: mockLogin, register: mockRegister } = await import("../services/api");

describe("useAuth", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("isAuthenticated is false when no token in localStorage", () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.isAuthenticated).toBe(false);
  });

  it("isAuthenticated is true when access_token is present", () => {
    localStorage.setItem("access_token", "sometoken");
    const { result } = renderHook(() => useAuth());
    expect(result.current.isAuthenticated).toBe(true);
  });

  it("loginUser returns true on success and clears error", async () => {
    mockLogin.mockResolvedValueOnce({ data: {} });
    const { result } = renderHook(() => useAuth());

    let ok;
    await act(async () => {
      ok = await result.current.loginUser("a@b.com", "pass");
    });

    expect(ok).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("loginUser returns false and sets error on failure", async () => {
    mockLogin.mockRejectedValueOnce({
      response: { data: { detail: "Invalid credentials" } },
    });
    const { result } = renderHook(() => useAuth());

    let ok;
    await act(async () => {
      ok = await result.current.loginUser("a@b.com", "bad");
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe("Invalid credentials");
    expect(result.current.loading).toBe(false);
  });

  it("loginUser falls back to 'Login failed' when no detail in error", async () => {
    mockLogin.mockRejectedValueOnce(new Error("Network error"));
    const { result } = renderHook(() => useAuth());

    let ok;
    await act(async () => {
      ok = await result.current.loginUser("a@b.com", "pass");
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe("Login failed");
  });

  it("registerUser returns true on success", async () => {
    mockRegister.mockResolvedValueOnce({ data: { id: "1" } });
    const { result } = renderHook(() => useAuth());

    let ok;
    await act(async () => {
      ok = await result.current.registerUser({ email: "new@b.com", password: "pass" });
    });

    expect(ok).toBe(true);
    expect(mockRegister).toHaveBeenCalledWith({ email: "new@b.com", password: "pass" });
  });

  it("registerUser returns false and sets error on failure", async () => {
    mockRegister.mockRejectedValueOnce({
      response: { data: { detail: "Already registered" } },
    });
    const { result } = renderHook(() => useAuth());

    let ok;
    await act(async () => {
      ok = await result.current.registerUser({ email: "x@y.com", password: "p" });
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe("Already registered");
  });

  it("logout removes tokens from localStorage and redirects to /login", () => {
    localStorage.setItem("access_token", "tok");
    localStorage.setItem("refresh_token", "ref");

    // jsdom doesn't support navigation via window.location.href assignment
    // so we spy on it via Object.defineProperty
    const hrefSetter = vi.fn();
    Object.defineProperty(window, "location", {
      writable: true,
      value: { ...window.location, set href(v) { hrefSetter(v); } },
    });

    const { result } = renderHook(() => useAuth());
    act(() => { result.current.logout(); });

    expect(localStorage.getItem("access_token")).toBeNull();
    expect(localStorage.getItem("refresh_token")).toBeNull();
    expect(hrefSetter).toHaveBeenCalledWith("/login");
  });
});
