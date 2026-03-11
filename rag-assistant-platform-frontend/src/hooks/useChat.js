import { useState, useCallback, useRef, useEffect } from "react";
import { sendMessage } from "../services/api";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000/api/v1";

export function useChat({ stream = true } = {}) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  // Seconds remaining on a 429 rate-limit cooldown (0 = no active limit).
  const [rateLimitSecs, setRateLimitSecs] = useState(0);
  // Ref to cancel in-flight stream
  const abortRef = useRef(null);

  // Count down rateLimitSecs every second until it reaches 0.
  useEffect(() => {
    if (rateLimitSecs <= 0) return;
    const id = setTimeout(() => setRateLimitSecs((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [rateLimitSecs]);

  const send = useCallback(
    async (question) => {
      const userMsg = { role: "user", content: question };
      setMessages((prev) => [...prev, userMsg]);
      setLoading(true);

      if (stream) {
        // Add a placeholder assistant message we'll fill token-by-token
        const placeholderIdx = messages.length + 1;
        setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

        const controller = new AbortController();
        abortRef.current = controller;

        try {
          const history = messages.map((m) => ({ role: m.role, content: m.content }));
          const token = localStorage.getItem("access_token");

          const resp = await fetch(`${BASE_URL}/chat/`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ question, history, stream: true }),
            signal: controller.signal,
          });

          if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
          }

          const reader = resp.body.getReader();
          const decoder = new TextDecoder();

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            const text = decoder.decode(value, { stream: true });
            const lines = text.split("\n").filter((l) => l.startsWith("data: "));

            for (const line of lines) {
              const raw = line.slice(6).trim();
              if (raw === "[DONE]") break;
              try {
                const { token: tok, error } = JSON.parse(raw);
                if (error) throw new Error(error);
                if (tok) {
                  setMessages((prev) =>
                    prev.map((m, i) =>
                      i === prev.length - 1 ? { ...m, content: m.content + tok } : m
                    )
                  );
                }
              } catch {
                // Skip malformed SSE lines
              }
            }
          }
        } catch (err) {
          if (err.name !== "AbortError" && err.message !== "RATE_LIMIT") {
            setMessages((prev) =>
              prev.map((m, i) =>
                i === prev.length - 1
                  ? { ...m, content: "Sorry, I could not process your request. Please try again." }
                  : m
              )
            );
          } else if (err.message === "RATE_LIMIT") {
            // Remove the placeholder assistant bubble — rate-limit banner will be shown instead.
            setMessages((prev) => prev.slice(0, -1));
          }
        } finally {
          abortRef.current = null;
          setLoading(false);
        }
      } else {
        // Non-streaming fallback
        try {
          const history = messages.map((m) => ({ role: m.role, content: m.content }));
          const { data } = await sendMessage(question, history);
          setMessages((prev) => [...prev, { role: "assistant", content: data.answer }]);
        } catch (err) {
          if (err.isRateLimit) {
            setRateLimitSecs(err.retryAfter ?? 60);
            // Remove the user message so a re-send is clean after the cooldown.
            setMessages((prev) => prev.slice(0, -1));
          } else {
            setMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: "Sorry, I could not process your request. Please try again.",
              },
            ]);
          }
        } finally {
          setLoading(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [messages, stream]
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const clearHistory = useCallback(() => setMessages([]), []);

  return { messages, loading, rateLimitSecs, send, clearHistory, stopStreaming };
}

