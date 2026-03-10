import ReactMarkdown from "react-markdown";
import clsx from "clsx";

export default function MessageBubble({ role, content }) {
  const isUser = role === "user";
  return (
    <div className={clsx("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={clsx(
          "max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm",
          isUser
            ? "bg-blue-600 text-white rounded-br-none"
            : "bg-white border border-gray-200 text-gray-800 rounded-bl-none"
        )}
      >
        {isUser ? (
          content
        ) : (
          <ReactMarkdown
            components={{
              code: ({ node, ...props }) => (
                <code className="bg-gray-100 text-gray-800 rounded px-1 text-xs" {...props} />
              ),
            }}
          >
            {content}
          </ReactMarkdown>
        )}
      </div>
    </div>
  );
}
