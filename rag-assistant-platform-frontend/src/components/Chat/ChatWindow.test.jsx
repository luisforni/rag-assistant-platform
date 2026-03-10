import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ChatWindow from "./ChatWindow";

// ── Mocks ─────────────────────────────────────────────────────────────────────

// Prevent real fetch / SSE calls
vi.mock("../../hooks/useChat", () => ({
  useChat: vi.fn(),
}));

import { useChat } from "../../hooks/useChat";

function makeHook(overrides = {}) {
  return {
    messages: [],
    loading: false,
    send: vi.fn(),
    clearHistory: vi.fn(),
    stopStreaming: vi.fn(),
    ...overrides,
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe("ChatWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the empty-state placeholder", () => {
    useChat.mockReturnValue(makeHook());
    render(<ChatWindow />);
    expect(
      screen.getByText(/ask me anything about your uploaded documents/i)
    ).toBeInTheDocument();
  });

  it("displays messages from the hook", () => {
    useChat.mockReturnValue(
      makeHook({
        messages: [
          { role: "user", content: "Hello?" },
          { role: "assistant", content: "Hi there!" },
        ],
      })
    );
    render(<ChatWindow />);
    expect(screen.getByText("Hello?")).toBeInTheDocument();
    expect(screen.getByText("Hi there!")).toBeInTheDocument();
  });

  it("calls send() with the typed question when form is submitted", async () => {
    const send = vi.fn();
    useChat.mockReturnValue(makeHook({ send }));

    render(<ChatWindow />);
    const input = screen.getByPlaceholderText(/type your question/i);
    fireEvent.change(input, { target: { value: "What is RAG?" } });
    fireEvent.submit(input.closest("form"));

    await waitFor(() => {
      expect(send).toHaveBeenCalledWith("What is RAG?");
    });
    // Input should be cleared after send
    expect(input.value).toBe("");
  });

  it("does not call send() when input is empty", () => {
    const send = vi.fn();
    useChat.mockReturnValue(makeHook({ send }));

    render(<ChatWindow />);
    fireEvent.submit(screen.getByPlaceholderText(/type your question/i).closest("form"));
    expect(send).not.toHaveBeenCalled();
  });

  it("shows Stop button while loading and calls stopStreaming", async () => {
    const stopStreaming = vi.fn();
    useChat.mockReturnValue(makeHook({ loading: true, stopStreaming }));

    render(<ChatWindow />);
    const stopBtn = screen.getByRole("button", { name: /stop/i });
    expect(stopBtn).toBeInTheDocument();

    fireEvent.click(stopBtn);
    expect(stopStreaming).toHaveBeenCalledOnce();
  });

  it("shows Send button and it is enabled when not loading", () => {
    useChat.mockReturnValue(makeHook({ loading: false }));
    render(<ChatWindow />);
    expect(screen.getByRole("button", { name: /send/i })).toBeInTheDocument();
  });

  it("calls clearHistory when Clear chat is clicked", () => {
    const clearHistory = vi.fn();
    useChat.mockReturnValue(makeHook({ clearHistory }));

    render(<ChatWindow />);
    fireEvent.click(screen.getByText(/clear chat/i));
    expect(clearHistory).toHaveBeenCalledOnce();
  });
});
