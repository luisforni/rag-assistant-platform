"use strict";

/**
 * Tests for ragClient.js — mocks axios so no real HTTP calls are made.
 */

jest.mock("axios");

const axios = require("axios");

// axios.create() returns a mock instance with a .post() method
const mockPost = jest.fn();
axios.create.mockReturnValue({ post: mockPost });

// Import AFTER mock is configured so the module-level axios.create() call
// returns our mock instance.
const { queryRAG } = require("./ragClient");

describe("queryRAG", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns the answer string on success", async () => {
    mockPost.mockResolvedValue({ data: { answer: "Paris is the capital of France." } });

    const result = await queryRAG("What is the capital of France?");

    expect(result).toBe("Paris is the capital of France.");
    expect(mockPost).toHaveBeenCalledWith("/chat/", {
      question: "What is the capital of France?",
      history: [],
    });
  });

  it("passes conversation history to the API", async () => {
    mockPost.mockResolvedValue({ data: { answer: "Follow-up answer." } });
    const history = [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi!" },
    ];

    await queryRAG("Follow-up?", history);

    expect(mockPost).toHaveBeenCalledWith("/chat/", {
      question: "Follow-up?",
      history,
    });
  });

  it("uses an empty array as default history", async () => {
    mockPost.mockResolvedValue({ data: { answer: "OK" } });

    await queryRAG("No history here");

    const [, body] = mockPost.mock.calls[0];
    expect(body.history).toEqual([]);
  });

  it("propagates errors from the API", async () => {
    mockPost.mockRejectedValue(new Error("Connection refused"));

    await expect(queryRAG("Will fail")).rejects.toThrow("Connection refused");
  });

  it("creates the axios client with correct base URL from env", () => {
    // The create() was called during module load — verify it was called
    expect(axios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: expect.any(String),
        timeout: expect.any(Number),
      })
    );
  });
});
