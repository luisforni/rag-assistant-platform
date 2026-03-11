"use strict";

jest.mock("axios");

const axios = require("axios");

// Simulate the interceptors API that axios.create() returns
const mockInterceptors = {
  request: { use: jest.fn() },
  response: { use: jest.fn() },
};
const mockPost = jest.fn();
const mockClient = { post: mockPost, interceptors: mockInterceptors };

axios.create.mockReturnValue(mockClient);
axios.post = jest.fn(); // used directly by TokenManager for login/refresh

// Import AFTER mock is configured
const { queryRAG, TokenManager } = require("./ragClient");

// ---------------------------------------------------------------------------
// TokenManager
// ---------------------------------------------------------------------------
describe("TokenManager", () => {
  let manager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new TokenManager();
  });

  it("logs in and returns an access token on first getToken()", async () => {
    axios.post.mockResolvedValueOnce({
      data: { access_token: "access-abc", refresh_token: "refresh-xyz" },
    });

    const token = await manager.getToken();
    expect(token).toBe("access-abc");
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining("/auth/token"),
      expect.any(URLSearchParams),
      expect.any(Object),
    );
  });

  it("returns cached token without re-logging in on subsequent calls", async () => {
    axios.post.mockResolvedValueOnce({
      data: { access_token: "access-abc", refresh_token: "refresh-xyz" },
    });
    await manager.getToken();
    await manager.getToken(); // second call — should use cache
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  it("handleUnauthorized refreshes the token using the stored refresh token", async () => {
    axios.post.mockResolvedValueOnce({
      data: { access_token: "old-access", refresh_token: "refresh-xyz" },
    });
    await manager.getToken();

    axios.post.mockResolvedValueOnce({
      data: { access_token: "new-access", refresh_token: "new-refresh" },
    });
    const newToken = await manager.handleUnauthorized();
    expect(newToken).toBe("new-access");
    expect(axios.post).toHaveBeenLastCalledWith(
      expect.stringContaining("/auth/refresh"),
      expect.objectContaining({ refresh_token: "refresh-xyz" }),
      expect.any(Object),
    );
  });

  it("handleUnauthorized falls back to full re-login when refresh fails", async () => {
    axios.post.mockResolvedValueOnce({
      data: { access_token: "old-access", refresh_token: "bad-refresh" },
    });
    await manager.getToken();

    axios.post
      .mockRejectedValueOnce(new Error("refresh expired"))
      .mockResolvedValueOnce({ data: { access_token: "relogin-token", refresh_token: "new-refresh" } });

    const newToken = await manager.handleUnauthorized();
    expect(newToken).toBe("relogin-token");
  });

  it("serialises concurrent getToken() calls into a single login", async () => {
    axios.post.mockResolvedValueOnce({
      data: { access_token: "shared-token", refresh_token: "shared-refresh" },
    });
    const [t1, t2, t3] = await Promise.all([
      manager.getToken(),
      manager.getToken(),
      manager.getToken(),
    ]);
    expect(t1).toBe("shared-token");
    expect(t2).toBe("shared-token");
    expect(t3).toBe("shared-token");
    expect(axios.post).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// queryRAG
// ---------------------------------------------------------------------------
describe("queryRAG", () => {
  beforeEach(() => jest.clearAllMocks());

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
    expect(mockPost).toHaveBeenCalledWith("/chat/", { question: "Follow-up?", history });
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

  it("creates the axios client with correct base URL and timeout", () => {
    expect(axios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: expect.any(String),
        timeout: expect.any(Number),
      })
    );
  });
});
