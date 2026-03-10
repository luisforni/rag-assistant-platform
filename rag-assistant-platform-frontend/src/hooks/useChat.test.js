import { renderHook, act } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { useChat } from "./useChat";

vi.mock("../services/api", () => ({
  sendMessage: vi.fn(),
}));

const { sendMessage } = await import("../services/api");

// ── Non-streaming mode ────────────────────────────────────────────────────────

describe("useChat – non-streaming", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("starts with empty messages and loading=false", () => {
    const { result } = renderHook(() => useChat({ stream: false }));
    expect(result.current.messages).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it("send appends the user message and assistant reply", async () => {
    sendMessage.mockResolvedValueOnce({ data: { answer: "Hi there!" } });
    const { result } = renderHook(() => useChat({ stream: false }));

    await act(async () => {
      await result.current.send("Hello");
    });

    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0]).toEqual({ role: "user", content: "Hello" });
    expect(result.current.messages[1]).toEqual({ role: "assistant", content: "Hi there!" });
    expect(result.current.loading).toBe(false);
  });

  it("send passes conversation history to sendMessage", async () => {
    sendMessage
      .mockResolvedValueOnce({ data: { answer: "First answer" } })
      .mockResolvedValueOnce({ data: { answer: "Second answer" } });

    const { result } = renderHook(() => useChat({ stream: false }));

    await act(async () => { await result.current.send("Q1"); });
    await act(async () => { await result.current.send("Q2"); });

    const [, secondCall] = sendMessage.mock.calls;
    const [, history] = secondCall;
    // history should contain at least the first exchange
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(history.some((m) => m.role === "user")).toBe(true);
  });

  it("send shows fallback assistant message on API error", async () => {
    sendMessage.mockRejectedValueOnce(new Error("Network error"));
    const { result } = renderHook(() => useChat({ stream: false }));

    await act(async () => {
      await result.current.send("Hello");
    });

    const lastMsg = result.current.messages.at(-1);
    expect(lastMsg.role).toBe("assistant");
    expect(lastMsg.content).toMatch(/could not process/i);
  });

  it("clearHistory resets messages to []", async () => {
    sendMessage.mockResolvedValueOnce({ data: { answer: "OK" } });
    const { result } = renderHook(() => useChat({ stream: false }));

    await act(async () => { await result.current.send("Test"); });
    expect(result.current.messages.length).toBeGreaterThan(0);

    act(() => { result.current.clearHistory(); });
    expect(result.current.messages).toEqual([]);
  });
});

// ── Streaming mode ─────────────────────────────────────────────────────────────

describe("useChat – streaming", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("access_token", "test-jwt-token");
  });

  afterEach(() => {
    global.fetch = originalFetch;
    localStorage.clear();
  });

  function makeSseReader(sseBody) {
    const encoder = new TextEncoder();
    const encoded = encoder.encode(sseBody);
    let called = false;
    return {
      read: vi.fn().mockImplementation(() => {
        if (!called) {
          called = true;
          return Promise.resolve({ done: false, value: encoded });
        }
        return Promise.resolve({ done: true, value: undefined });
      }),
    };
  }

  it("send fills the assistant placeholder with SSE tokens", async () => {
    const sseBody = [
      'data: {"token": "Hello"}',
      'data: {"token": " world"}',
      "data: [DONE]",
    ].join("\n") + "\n";

    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      body: { getReader: () => makeSseReader(sseBody) },
    });

    const { result } = renderHook(() => useChat({ stream: true }));

    await act(async () => {
      await result.current.send("Hi");
    });

    const last = result.current.messages.at(-1);
    expect(last.role).toBe("assistant");
    expect(last.content).toBe("Hello world");
  });

  it("send uses the stored JWT in the Authorization header", async () => {
    const sseBody = "data: [DONE]\n";
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      body: { getReader: () => makeSseReader(sseBody) },
    });

    const { result } = renderHook(() => useChat({ stream: true }));
    await act(async () => { await result.current.send("Test"); });

    const [, options] = global.fetch.mock.calls[0];
    expect(options.headers.Authorization).toBe("Bearer test-jwt-token");
  });

  it("shows fallback message when fetch response is not ok", async () => {
    global.fetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 500 });

    const { result } = renderHook(() => useChat({ stream: true }));
    await act(async () => { await result.current.send("Hi"); });

    const last = result.current.messages.at(-1);
    expect(last.role).toBe("assistant");
    expect(last.content).toMatch(/could not process/i);
  });

  it("stopStreaming aborts an in-flight request without adding error message", async () => {
    // Create a reader that never resolves (hangs)
    let rejectRead;
    const hangingReader = {
      read: vi.fn().mockImplementation(
        () => new Promise((_, reject) => { rejectRead = reject; })
      ),
    };

    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      body: { getReader: () => hangingReader },
    });

    const { result } = renderHook(() => useChat({ stream: true }));

    // Start send but don't await — let it hang
    act(() => { result.current.send("Hang"); });

    // Stop it
    act(() => { result.current.stopStreaming(); });

    // Simulate AbortError from the hanging reader
    rejectRead(Object.assign(new Error("Aborted"), { name: "AbortError" }));

    // Wait a tick for state to settle
    await act(async () => {});

    const lastMsg = result.current.messages.at(-1);
    // Should have user + empty placeholder but NOT an error message
    expect(lastMsg.content).not.toMatch(/could not process/i);
  });
});
