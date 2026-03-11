import { useEffect, useRef, useState } from "react";
import { useChat } from "../../hooks/useChat";
import MessageBubble from "./MessageBubble";
import RateLimitWarning from "../ui/RateLimitWarning";

export default function ChatWindow() {
  const { messages, loading, rateLimitSecs, send, clearHistory, stopStreaming } = useChat({ stream: true });
  const [input, setInput] = useState("");
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const handleSend = (e) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || loading) return;
    setInput("");
    send(q);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-4 py-3 bg-white">
        <h2 className="font-semibold text-gray-700">AI Assistant</h2>
        <button
          onClick={clearHistory}
          className="text-xs text-gray-400 hover:text-red-500 transition"
        >
          Clear chat
        </button>
      </div>

      {/* Rate-limit banner */}
      {rateLimitSecs > 0 && (
        <div className="px-4 pt-2">
          <RateLimitWarning retryAfterSecs={rateLimitSecs} />
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50">
        {messages.length === 0 && (
          <p className="text-center text-sm text-gray-400 mt-10">
            Ask me anything about your uploaded documents.
          </p>
        )}
        {messages.map((m, i) => (
          <MessageBubble key={i} role={m.role} content={m.content} />
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-white border border-gray-200 rounded-2xl rounded-bl-none px-4 py-3 shadow-sm">
              <span className="inline-flex gap-1">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="w-2 h-2 rounded-full bg-blue-400 animate-bounce"
                    style={{ animationDelay: `${i * 0.15}s` }}
                  />
                ))}
              </span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <form onSubmit={handleSend} className="border-t bg-white px-4 py-3 flex gap-2">
        <input
          className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder={rateLimitSecs > 0 ? `Rate limited — wait ${rateLimitSecs}s…` : "Type your question…"}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading || rateLimitSecs > 0}
        />
        {loading ? (
          <button
            type="button"
            onClick={stopStreaming}
            className="bg-red-500 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-red-600 transition"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim() || rateLimitSecs > 0}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40 transition"
          >
            Send
          </button>
        )}
      </form>
    </div>
  );
}
