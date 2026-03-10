"use strict";
const { ActivityHandler, MessageFactory } = require("botbuilder");
const { queryRAG } = require("./ragClient");
const { getHistory, appendHistory, clearHistory } = require("./historyStore");

/**
 * RAGBot — forwards user messages to the RAG Assistant backend and
 * returns the AI-generated answer back to the Teams conversation.
 *
 * Conversation history is persisted in Redis so that it survives
 * bot restarts and works correctly in a multi-instance deployment.
 */
class RAGBot extends ActivityHandler {
  constructor() {
    super();

    this.onMessage(async (context, next) => {
      const userId = context.activity.from.id;
      const question = context.activity.text?.trim();

      if (!question) {
        await context.sendActivity("Please send a text message.");
        return next();
      }

      // Special commands
      if (question.toLowerCase() === "/clear") {
        await clearHistory(userId);
        await context.sendActivity("✅ Conversation history cleared.");
        return next();
      }

      if (question.toLowerCase() === "/help") {
        await context.sendActivity(
          "**RAG Assistant Bot**\n\n" +
          "Ask any question about your documents and I'll find the answer.\n\n" +
          "**Commands:**\n" +
          "- `/clear` — Reset conversation history\n" +
          "- `/help` — Show this message"
        );
        return next();
      }

      const history = await getHistory(userId);

      try {
        await context.sendActivity(MessageFactory.text("_Thinking…_"));
        const answer = await queryRAG(question, history);

        await appendHistory(
          userId,
          { role: "user", content: question },
          { role: "assistant", content: answer }
        );

        await context.sendActivity(MessageFactory.text(answer));
      } catch (err) {
        console.error("[RAGBot] query error:", err.message);
        await context.sendActivity(
          "Sorry, I could not reach the RAG service. Please try again in a moment."
        );
      }

      await next();
    });

    this.onMembersAdded(async (context, next) => {
      for (const member of context.activity.membersAdded) {
        if (member.id !== context.activity.recipient.id) {
          await context.sendActivity(
            "👋 Hi! I'm your **RAG Assistant**. Ask me anything about your documents!\n\n" +
            "Type `/help` to see available commands."
          );
        }
      }
      await next();
    });
  }
}

module.exports = { RAGBot };

module.exports = { RAGBot };
