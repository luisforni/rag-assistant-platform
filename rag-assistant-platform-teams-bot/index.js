"use strict";
require("dotenv").config();

const restify = require("restify");
const { BotFrameworkAdapter } = require("botbuilder");
const { RAGBot } = require("./src/bot");

// ---------------------------------------------------------------------------
// Adapter — uses MicrosoftAppId / MicrosoftAppPassword per Bot Framework docs
// ---------------------------------------------------------------------------
const adapter = new BotFrameworkAdapter({
  appId: process.env.MicrosoftAppId || process.env.MICROSOFT_APP_ID,
  appPassword: process.env.MicrosoftAppPassword || process.env.MICROSOFT_APP_PASSWORD,
});

adapter.onTurnError = async (context, error) => {
  console.error("[BotError]", error.message, error.stack);
  await context.sendActivity("An unexpected error occurred. Please try again.");
};

// ---------------------------------------------------------------------------
// Bot instance
// ---------------------------------------------------------------------------
const bot = new RAGBot();

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------
const server = restify.createServer({ name: "RAG Teams Bot" });
server.use(restify.plugins.bodyParser());

server.post("/api/messages", (req, res) => {
  adapter.processActivity(req, res, async (context) => {
    await bot.run(context);
  });
});

// Basic health endpoint for container probes
server.get("/health", (_req, res) => {
  res.send(200, { status: "ok" });
});

const PORT = process.env.PORT || 3978;
server.listen(PORT, () => {
  console.log(`Teams bot listening on port ${PORT}`);
});
