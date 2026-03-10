import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MessageBubble from "./MessageBubble";

// Simplify react-markdown output so tests are deterministic
vi.mock("react-markdown", () => ({
  default: ({ children }) => <span data-testid="markdown">{children}</span>,
}));

describe("MessageBubble", () => {
  it("renders user message text", () => {
    render(<MessageBubble role="user" content="Hello world" />);
    expect(screen.getByText("Hello world")).toBeInTheDocument();
  });

  it("renders assistant message through react-markdown", () => {
    render(<MessageBubble role="assistant" content="**Bold answer**" />);
    const md = screen.getByTestId("markdown");
    expect(md).toBeInTheDocument();
    expect(md.textContent).toContain("**Bold answer**");
  });

  it("user bubble aligns to the right (justify-end)", () => {
    const { container } = render(<MessageBubble role="user" content="Hi" />);
    expect(container.firstChild.className).toContain("justify-end");
  });

  it("assistant bubble aligns to the left (justify-start)", () => {
    const { container } = render(<MessageBubble role="assistant" content="Hi" />);
    expect(container.firstChild.className).toContain("justify-start");
  });

  it("user bubble has blue background", () => {
    const { container } = render(<MessageBubble role="user" content="Hi" />);
    const bubble = container.querySelector("[class*='bg-blue']");
    expect(bubble).toBeInTheDocument();
  });

  it("assistant bubble has white background with border", () => {
    const { container } = render(<MessageBubble role="assistant" content="Hi" />);
    const bubble = container.querySelector("[class*='bg-white']");
    expect(bubble).toBeInTheDocument();
  });

  it("renders empty content without crashing", () => {
    expect(() => render(<MessageBubble role="user" content="" />)).not.toThrow();
    expect(() => render(<MessageBubble role="assistant" content="" />)).not.toThrow();
  });
});
