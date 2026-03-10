"use strict";
const axios = require("axios");

const RAG_API_URL = process.env.RAG_API_URL || "http://backend:8000/api/v1";
const RAG_BOT_TOKEN = process.env.RAG_BOT_TOKEN; // Service account JWT

const client = axios.create({
  baseURL: RAG_API_URL,
  headers: { Authorization: `Bearer ${RAG_BOT_TOKEN}` },
  timeout: 30_000,
});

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

module.exports = { queryRAG };
