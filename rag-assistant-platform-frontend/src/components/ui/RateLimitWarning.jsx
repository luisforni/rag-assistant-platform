/**
 * RateLimitWarning
 *
 * Shows a countdown banner when the server returns HTTP 429.
 * The `retryAfterSecs` prop is the number of seconds to wait (from the
 * Retry-After response header).  When it reaches 0 the banner changes text
 * but stays visible so the user knows they can try again.
 *
 * Usage:
 *   <RateLimitWarning retryAfterSecs={rateLimitSecs} />
 */
import { useEffect, useState } from "react";

export default function RateLimitWarning({ retryAfterSecs = 0 }) {
  const [secs, setSecs] = useState(retryAfterSecs);

  // Restart the countdown whenever the parent provides a new non-zero value.
  useEffect(() => {
    setSecs(retryAfterSecs);
    if (retryAfterSecs <= 0) return;

    const id = setInterval(() => {
      setSecs((s) => {
        if (s <= 1) {
          clearInterval(id);
          return 0;
        }
        return s - 1;
      });
    }, 1000);

    return () => clearInterval(id);
  }, [retryAfterSecs]);

  if (!retryAfterSecs) return null;

  return (
    <div
      role="alert"
      className="flex items-center gap-2 bg-amber-50 border border-amber-300 text-amber-800 rounded-lg px-3 py-2 text-sm"
    >
      <span aria-hidden>⏳</span>
      <span>
        {secs > 0
          ? `Too many requests — please wait ${secs}s before trying again.`
          : "You can try again now."}
      </span>
    </div>
  );
}
