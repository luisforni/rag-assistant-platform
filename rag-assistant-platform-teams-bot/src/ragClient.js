"use strict";
const axios = require("axios");

const RAG_API_URL = process.env.RAG_API_URL || "http://backend:8000/api/v1";
const BOT_EMAIL = process.env.RAG_BOT_EMAIL;
const BOT_PASSWORD = process.env.RAG_BOT_PASSWORD;

if (!BOT_EMAIL || !BOT_PASSWORD) {
  console.error(
    "[ragClient] RAG_BOT_EMAIL and RAG_BOT_PASSWORD must be set. " +
    "Create a service account with scripts/create_service_account.py"
  );
}

/**
 * Manages short-lived access tokens for the bot service account.
 *
 * Flow:
 *   1. First request → log in with email + password, cache access + refresh tokens.
 *   2. Subsequent requests → attach cached access token via request interceptor.
 *   3. 401 received → try token refresh; if that also fails, re-login.
 *   4. All tokens belong to the bot’s registered user → full audit trail.
 *
 * Concurrency: a single _authPromise is shared across concurrent callers so
 * only one login/refresh HTTP call is made at a time.
 */
class TokenManager {
  constructor() {
    this._accessToken = null;
    this._refreshToken = null;
    this._authPromise = null;
  }

  async _login() {
    const params = new URLSearchParams();
    params.append("username", BOT_EMAIL);
    params.append("password", BOT_PASSWORD);
    const { data } = await axios.post(
      `${RAG_API_URL}/auth/token`,
      params,
      { headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeout: 10_000 },
    );
    this._accessToken = data.access_token;
    this._refreshToken = data.refresh_token;
  }

  async _refresh() {
    const { data } = await axios.post(
      `${RAG_API_URL}/auth/refresh`,
      { refresh_token: this._refreshToken },
      { timeout: 10_000 },
    );
    this._accessToken = data.access_token;
    this._refreshToken = data.refresh_token;
  }

  /** Return a valid access token, logging in first if cache is empty. */
  async getToken() {
    if (this._accessToken) return this._accessToken;
    if (!this._authPromise) {
      this._authPromise = this._login().finally(() => { this._authPromise = null; });
    }
    await this._authPromise;
    return this._accessToken;
  }

  /**
   * Called after a 401 response. Tries refresh first; falls back to full re-login.
   * Returns the new access token.
   */
  async handleUnauthorized() {
    this._accessToken = null;
    if (!this._authPromise) {
      const attempt = this._refreshToken ? this._refresh() : Promise.reject(new Error("no refresh token"));
      this._authPromise = attempt
        .catch(() => {
          this._refreshToken = null;
          return this._login();
        })
        .finally(() => { this._authPromise = null; });
    }
    await this._authPromise;
    return this._accessToken;
  }
}

const _tokenManager = new TokenManager();

// axios instance — token is injected per-request, never hardcoded.
const client = axios.create({
  baseURL: RAG_API_URL,
  timeout: 30_000,
});

client.interceptors.request.use(async (config) => {
  config.headers["Authorization"] = `Bearer ${await _tokenManager.getToken()}`;
  return config;
});

client.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    if (err.response?.status === 401 && !original._retry) {
      original._retry = true;
      const newToken = await _tokenManager.handleUnauthorized();
      original.headers["Authorization"] = `Bearer ${newToken}`;
      return client(original);
    }
    return Promise.reject(err);
  },
);

/**
 * Send a question to the RAG backend and return the answer string.
 * @param {string} question
 * @param {Array<{role: string, content: string}>} history
 * @returns {Promise<string>}
 */
async function queryRAG(question, history = []) {
  const { data } = await client.post("/chat/", { question, history });
  return data.answer;
}

module.exports = { queryRAG, TokenManager };
