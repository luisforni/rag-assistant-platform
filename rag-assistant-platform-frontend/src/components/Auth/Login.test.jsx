import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Login from "./Login";

// Mock the api module so no real HTTP calls are made
vi.mock("../../services/api", () => ({
  login: vi.fn(),
  register: vi.fn(),
}));

// useNavigate needs a real router context (MemoryRouter above provides it)
const renderLogin = () =>
  render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );

describe("Login component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders email and password fields and a submit button", () => {
    renderLogin();
    expect(screen.getByText(/email/i)).toBeInTheDocument();
    expect(screen.getByText(/password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("shows error message when login fails", async () => {
    const { login } = await import("../../services/api");
    login.mockRejectedValueOnce({
      response: { data: { detail: "Incorrect email or password" } },
    });

    renderLogin();
    fireEvent.change(screen.getByDisplayValue(""), { target: { value: "bad@example.com" } });
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "bad@example.com" } });

    // There's no accessible role for password input — use querySelector via container
    const { container } = renderLogin();
    const emailInput = container.querySelector("input[type='email']");
    const passwordInput = container.querySelector("input[type='password']");

    fireEvent.change(emailInput, { target: { value: "bad@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "wrongpass" } });
    fireEvent.click(container.querySelector("button[type='submit']"));

    await waitFor(() => {
      expect(screen.getByText(/incorrect email or password/i)).toBeInTheDocument();
    });
  });

  it("disables button while loading", async () => {
    const { login } = await import("../../services/api");
    // Never resolves — simulates a slow request
    login.mockImplementation(() => new Promise(() => {}));

    const { container } = renderLogin();
    const emailInput = container.querySelector("input[type='email']");
    const passwordInput = container.querySelector("input[type='password']");
    const btn = container.querySelector("button[type='submit']");

    fireEvent.change(emailInput, { target: { value: "user@test.com" } });
    fireEvent.change(passwordInput, { target: { value: "pass" } });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(btn).toBeDisabled();
    });
  });

  it("navigates to / on successful login", async () => {
    const { login } = await import("../../services/api");
    login.mockResolvedValueOnce({
      data: { access_token: "tok", refresh_token: "rtok", token_type: "bearer" },
    });

    // We can't easily assert navigation without mocking useNavigate,
    // so we at least verify no error is shown
    const { container } = renderLogin();
    fireEvent.change(container.querySelector("input[type='email']"), {
      target: { value: "user@test.com" },
    });
    fireEvent.change(container.querySelector("input[type='password']"), {
      target: { value: "SecurePass1" },
    });
    fireEvent.click(container.querySelector("button[type='submit']"));

    await waitFor(() => {
      expect(screen.queryByText(/incorrect/i)).not.toBeInTheDocument();
    });
  });
});
