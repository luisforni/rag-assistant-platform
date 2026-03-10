"use strict";

/**
 * Conversation history store backed by Redis.
 *
 * Each user gets a Redis list (RPUSH / LRANGE / LTRIM) with a configurable TTL.
 * This survives bot restarts and scales horizontally across multiple bot instances.
 */
const Redis = require("ioredis");

const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379/2";
const HISTORY_TTL_SEC = 60 * 60 * 4; // 4 hours
const MAX_TURNS = 10; // keep the last N turns (each turn = 2 messages)

let _client;

function getRedisClient() {
  if (!_client) {
    _client = new Redis(REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 3,
      enableOfflineQueue: false,
    });
    _client.on("error", (err) => {
      console.error("[RedisHistory] connection error:", err.message);
    });
  }
  return _client;
}

/**
 * Key pattern: bot:history:<userId>
 * Value: JSON-encoded array stored as individual list entries.
 */
function _key(userId) {
  return `bot:history:${userId}`;
}

/**
 * Retrieve conversation history for a user.
 * @param {string} userId
 * @returns {Promise<Array<{role: string, content: string}>>}
 */
async function getHistory(userId) {
  try {
    const redis = getRedisClient();
    const raw = await redis.lrange(_key(userId), 0, -1);
    return raw.map((entry) => JSON.parse(entry));
  } catch (err) {
    console.warn("[RedisHistory] getHistory failed, returning empty:", err.message);
    return [];
  }
}

/**
 * Append new messages and refresh the TTL.
 * @param {string} userId
 * @param {{role: string, content: string}} userMsg
 * @param {{role: string, content: string}} assistantMsg
 */
async function appendHistory(userId, userMsg, assistantMsg) {
  try {
    const redis = getRedisClient();
    const key = _key(userId);
    const pipeline = redis.pipeline();
    pipeline.rpush(key, JSON.stringify(userMsg));
    pipeline.rpush(key, JSON.stringify(assistantMsg));
    // Keep only the last MAX_TURNS * 2 messages (trim from the left)
    pipeline.ltrim(key, -(MAX_TURNS * 2), -1);
    pipeline.expire(key, HISTORY_TTL_SEC);
    await pipeline.exec();
  } catch (err) {
    console.warn("[RedisHistory] appendHistory failed:", err.message);
  }
}

/**
 * Clear the conversation history for a user.
 * @param {string} userId
 */
async function clearHistory(userId) {
  try {
    const redis = getRedisClient();
    await redis.del(_key(userId));
  } catch (err) {
    console.warn("[RedisHistory] clearHistory failed:", err.message);
  }
}

module.exports = { getHistory, appendHistory, clearHistory };
