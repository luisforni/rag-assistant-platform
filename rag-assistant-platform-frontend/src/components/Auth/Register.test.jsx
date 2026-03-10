import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Register from "./Register";

vi.mock("../../hooks/useAuth", () => ({
  useAuth: vi.fn(),
}));

import { useAuth } from "../../hooks/useAuth";

function makeHook(overrides = {}) {
  return {
    registerUser: vi.fn().mockResolvedValue(false),
    loading: false,
    error: null,
    ...overrides,
  };
}

const renderRegister = () =>
  render(
    <MemoryRouter>
      <Register />
    </MemoryRouter>
  );

describe("Register component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue(makeHook());
  });

  it("renders all form fields and the submit button", () => {
    renderRegister();
    expect(screen.getByText(/full name/i)).toBeInTheDocument();
    expect(screen.getByText(/email/i)).toBeInTheDocument();
    const passwordLabels = screen.getAllByText(/password/i);
    expect(passwordLabels.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: /register/i })).toBeInTheDocument();
  });

  it("shows 'Sign in' link to the login page", () => {
    renderRegister();
    expect(screen.getByText(/sign in/i)).toBeInTheDocument();
  });

  it("shows 'Passwords do not match' when passwords differ", async () => {
    const { container } = renderRegister();
    const inputs = container.querySelectorAll("input");
    // inputs: full_name[0], email[1], password[2], confirmPassword[3]
    fireEvent.change(inputs[2], { target: { value: "Secret123" } });
    fireEvent.change(inputs[3], { target: { value: "Different456" } });
    fireEvent.click(container.querySelector("button[type='submit']"));

    await waitFor(() => {
      expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
    });
  });

  it("does not call registerUser when passwords don't match", async () => {
    const registerUser = vi.fn();
    useAuth.mockReturnValue(makeHook({ registerUser }));

    const { container } = renderRegister();
    const inputs = container.querySelectorAll("input");
    fireEvent.change(inputs[2], { target: { value: "Secret123" } });
    fireEvent.change(inputs[3], { target: { value: "Mismatch999" } });
    fireEvent.click(container.querySelector("button[type='submit']"));

    await waitFor(() => {
      expect(registerUser).not.toHaveBeenCalled();
    });
  });

  it("calls registerUser with correct payload when passwords match", async () => {
    const registerUser = vi.fn().mockResolvedValue(true);
    useAuth.mockReturnValue(makeHook({ registerUser }));

    const { container } = renderRegister();
    const inputs = container.querySelectorAll("input");
    fireEvent.change(inputs[0], { target: { value: "John Doe" } });
    fireEvent.change(inputs[1], { target: { value: "john@example.com" } });
    fireEvent.change(inputs[2], { target: { value: "Secret123" } });
    fireEvent.change(inputs[3], { target: { value: "Secret123" } });
    fireEvent.click(container.querySelector("button[type='submit']"));

    await waitFor(() => {
      expect(registerUser).toHaveBeenCalledWith({
        email: "john@example.com",
        full_name: "John Doe",
        password: "Secret123",
      });
    });
  });

  it("shows API error returned by useAuth", () => {
    useAuth.mockReturnValue(makeHook({ error: "Email already registered" }));
    renderRegister();
    expect(screen.getByText(/email already registered/i)).toBeInTheDocument();
  });

  it("disables the submit button and shows loading text while submitting", () => {
    useAuth.mockReturnValue(makeHook({ loading: true }));
    renderRegister();
    const btn = screen.getByRole("button", { name: /creating account/i });
    expect(btn).toBeDisabled();
  });
});
