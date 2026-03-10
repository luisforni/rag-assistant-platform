"use strict";

/**
 * Tests for RAGBot message handling.
 *
 * Uses module-level variable capture to grab the handlers registered by the
 * RAGBot constructor without needing the real Bot Framework adapter.
 */

let _onMessageFn;
let _onMembersAddedFn;

jest.mock("botbuilder", () => ({
  ActivityHandler: class {
    onMessage(fn) { _onMessageFn = fn; }
    onMembersAdded(fn) { _onMembersAddedFn = fn; }
  },
  MessageFactory: {
    text: (msg) => ({ text: msg }),
  },
}));

jest.mock("./ragClient", () => ({ queryRAG: jest.fn() }));
jest.mock("./historyStore", () => ({
  getHistory: jest.fn(),
  appendHistory: jest.fn(),
  clearHistory: jest.fn(),
}));

const { queryRAG } = require("./ragClient");
const { getHistory, appendHistory, clearHistory } = require("./historyStore");

// Import AFTER mocks are in place so the constructor captures our mock fns.
const { RAGBot } = require("./bot");

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeContext(text, userId = "user-123") {
  return {
    activity: {
      from: { id: userId },
      text,
      membersAdded: [],
      recipient: { id: "bot-id" },
    },
    sendActivity: jest.fn().mockResolvedValue(undefined),
  };
}

// ── Suite ──────────────────────────────────────────────────────────────────────

describe("RAGBot", () => {
  let next;

  beforeEach(() => {
    jest.clearAllMocks();
    getHistory.mockResolvedValue([]);
    appendHistory.mockResolvedValue(undefined);
    clearHistory.mockResolvedValue(undefined);
    next = jest.fn().mockResolvedValue(undefined);
    // Instantiate bot to register handlers
    new RAGBot();
  });

  // ── Normal question ──────────────────────────────────────────────────────────

  it("sends the RAG answer for a normal question", async () => {
    queryRAG.mockResolvedValue("RAG stands for Retrieval-Augmented Generation.");
    const ctx = makeContext("What is RAG?");

    await _onMessageFn(ctx, next);

    expect(queryRAG).toHaveBeenCalledWith("What is RAG?", []);
    expect(ctx.sendActivity).toHaveBeenCalledWith(
      expect.objectContaining({ text: "RAG stands for Retrieval-Augmented Generation." })
    );
    expect(appendHistory).toHaveBeenCalledWith(
      "user-123",
      { role: "user", content: "What is RAG?" },
      { role: "assistant", content: "RAG stands for Retrieval-Augmented Generation." }
    );
    expect(next).toHaveBeenCalled();
  });

  it("passes conversation history to queryRAG", async () => {
    const history = [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi!" },
    ];
    getHistory.mockResolvedValue(history);
    queryRAG.mockResolvedValue("Answer with context.");
    const ctx = makeContext("Follow-up question?");

    await _onMessageFn(ctx, next);

    expect(queryRAG).toHaveBeenCalledWith("Follow-up question?", history);
  });

  // ── /clear command ───────────────────────────────────────────────────────────

  it("clears history on /clear command", async () => {
    const ctx = makeContext("/clear");

    await _onMessageFn(ctx, next);

    expect(clearHistory).toHaveBeenCalledWith("user-123");
    expect(queryRAG).not.toHaveBeenCalled();
    expect(ctx.sendActivity).toHaveBeenCalledWith(
      expect.stringContaining("cleared")
    );
    expect(next).toHaveBeenCalled();
  });

  it("/clear is case-insensitive", async () => {
    const ctx = makeContext("  /CLEAR  ".trim());
    await _onMessageFn(ctx, next);
    expect(clearHistory).toHaveBeenCalled();
  });

  // ── /help command ────────────────────────────────────────────────────────────

  it("responds with help text on /help command", async () => {
    const ctx = makeContext("/help");

    await _onMessageFn(ctx, next);

    expect(queryRAG).not.toHaveBeenCalled();
    expect(ctx.sendActivity).toHaveBeenCalledWith(
      expect.stringContaining("/clear")
    );
    expect(next).toHaveBeenCalled();
  });

  // ── Empty message ────────────────────────────────────────────────────────────

  it("asks for text when message is empty", async () => {
    const ctx = makeContext("");

    await _onMessageFn(ctx, next);

    expect(queryRAG).not.toHaveBeenCalled();
    expect(ctx.sendActivity).toHaveBeenCalledWith(
      expect.stringContaining("text message")
    );
    expect(next).toHaveBeenCalled();
  });

  it("handles null text gracefully", async () => {
    const ctx = makeContext(null);
    await _onMessageFn(ctx, next);
    expect(queryRAG).not.toHaveBeenCalled();
  });

  // ── Error handling ───────────────────────────────────────────────────────────

  it("sends an error message when queryRAG rejects", async () => {
    queryRAG.mockRejectedValue(new Error("Network timeout"));
    const ctx = makeContext("What happened?");

    await _onMessageFn(ctx, next);

    expect(ctx.sendActivity).toHaveBeenCalledWith(
      expect.stringContaining("could not reach")
    );
    expect(appendHistory).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });

  // ── Members added ────────────────────────────────────────────────────────────

  it("greets new members on membersAdded event", async () => {
    const ctx = {
      activity: {
        membersAdded: [{ id: "new-user" }],
        recipient: { id: "bot-id" },
      },
      sendActivity: jest.fn().mockResolvedValue(undefined),
    };

    await _onMembersAddedFn(ctx, next);

    expect(ctx.sendActivity).toHaveBeenCalled();
    const call = ctx.sendActivity.mock.calls[0][0];
    expect(typeof call === "string" ? call : JSON.stringify(call)).toMatch(/RAG Assistant/i);
  });

  it("does not greet the bot itself", async () => {
    const ctx = {
      activity: {
        membersAdded: [{ id: "bot-id" }],  // same as recipient
        recipient: { id: "bot-id" },
      },
      sendActivity: jest.fn().mockResolvedValue(undefined),
    };

    await _onMembersAddedFn(ctx, next);

    expect(ctx.sendActivity).not.toHaveBeenCalled();
  });
});
