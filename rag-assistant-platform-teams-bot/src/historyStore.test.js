"use strict";

jest.mock("ioredis");

const Redis = require("ioredis");

// ── Pipeline mock (fluent interface) ─────────────────────────────────────────

const mockPipeline = {
  rpush: jest.fn().mockReturnThis(),
  ltrim: jest.fn().mockReturnThis(),
  expire: jest.fn().mockReturnThis(),
  exec: jest.fn().mockResolvedValue([]),
};

const mockRedis = {
  lrange: jest.fn(),
  del: jest.fn(),
  pipeline: jest.fn().mockReturnValue(mockPipeline),
  on: jest.fn(),
};

Redis.mockImplementation(() => mockRedis);

// ── Tests ────────────────────────────────────────────────────────────────────

describe("historyStore", () => {
  let historyStore;

  beforeEach(() => {
    // Re-require after resetting module registry so _client is null again
    jest.resetModules();
    jest.clearAllMocks();
    // Restore the mock implementation after resetModules
    const FreshRedis = require("ioredis");
    FreshRedis.mockImplementation(() => mockRedis);
    historyStore = require("./historyStore");
  });

  // ── getHistory ─────────────────────────────────────────────────────────────

  describe("getHistory", () => {
    it("returns parsed message objects from the Redis list", async () => {
      const entries = [
        JSON.stringify({ role: "user", content: "Hello?" }),
        JSON.stringify({ role: "assistant", content: "Hi there!" }),
      ];
      mockRedis.lrange.mockResolvedValue(entries);

      const history = await historyStore.getHistory("user-abc");

      expect(mockRedis.lrange).toHaveBeenCalledWith("bot:history:user-abc", 0, -1);
      expect(history).toEqual([
        { role: "user", content: "Hello?" },
        { role: "assistant", content: "Hi there!" },
      ]);
    });

    it("returns an empty array when the list is empty", async () => {
      mockRedis.lrange.mockResolvedValue([]);
      const history = await historyStore.getHistory("user-new");
      expect(history).toEqual([]);
    });

    it("returns an empty array on Redis error (graceful degradation)", async () => {
      mockRedis.lrange.mockRejectedValue(new Error("ECONNREFUSED"));
      const history = await historyStore.getHistory("user-error");
      expect(history).toEqual([]);
    });
  });

  // ── appendHistory ──────────────────────────────────────────────────────────

  describe("appendHistory", () => {
    it("pushes both user and assistant messages to the list", async () => {
      const userMsg = { role: "user", content: "What is RAG?" };
      const botMsg = { role: "assistant", content: "RAG stands for..." };

      await historyStore.appendHistory("user-xyz", userMsg, botMsg);

      expect(mockPipeline.rpush).toHaveBeenCalledWith(
        "bot:history:user-xyz",
        JSON.stringify(userMsg)
      );
      expect(mockPipeline.rpush).toHaveBeenCalledWith(
        "bot:history:user-xyz",
        JSON.stringify(botMsg)
      );
    });

    it("trims the list to the last MAX_TURNS * 2 messages", async () => {
      const userMsg = { role: "user", content: "Hi" };
      const botMsg = { role: "assistant", content: "Hello" };

      await historyStore.appendHistory("user-trim", userMsg, botMsg);

      expect(mockPipeline.ltrim).toHaveBeenCalledWith(
        "bot:history:user-trim",
        -20,   // -(MAX_TURNS * 2) = -(10 * 2)
        -1
      );
    });

    it("refreshes the TTL with expire", async () => {
      const userMsg = { role: "user", content: "Hi" };
      const botMsg = { role: "assistant", content: "Hello" };

      await historyStore.appendHistory("user-ttl", userMsg, botMsg);

      expect(mockPipeline.expire).toHaveBeenCalledWith(
        "bot:history:user-ttl",
        14400  // 4 hours in seconds
      );
    });

    it("executes the pipeline", async () => {
      const userMsg = { role: "user", content: "Hi" };
      const botMsg = { role: "assistant", content: "Hello" };

      await historyStore.appendHistory("user-exec", userMsg, botMsg);

      expect(mockPipeline.exec).toHaveBeenCalled();
    });

    it("does not throw when the pipeline fails (graceful degradation)", async () => {
      mockPipeline.exec.mockRejectedValueOnce(new Error("pipeline error"));

      await expect(
        historyStore.appendHistory(
          "user-err",
          { role: "user", content: "x" },
          { role: "assistant", content: "y" }
        )
      ).resolves.toBeUndefined();
    });
  });

  // ── clearHistory ───────────────────────────────────────────────────────────

  describe("clearHistory", () => {
    it("deletes the user's history key from Redis", async () => {
      mockRedis.del.mockResolvedValue(1);

      await historyStore.clearHistory("user-clear");

      expect(mockRedis.del).toHaveBeenCalledWith("bot:history:user-clear");
    });

    it("does not throw when del fails (graceful degradation)", async () => {
      mockRedis.del.mockRejectedValueOnce(new Error("connection lost"));

      await expect(historyStore.clearHistory("user-del-err")).resolves.toBeUndefined();
    });
  });
});
