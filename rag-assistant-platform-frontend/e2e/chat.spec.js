/**
 * E2E tests: Chat window
 *
 * Tests the streaming SSE chat interaction, rate-limit banner, empty state,
 * clear history, and stop-streaming button — all with mocked API responses.
 */
import { test, expect } from "./helpers.js";

test.describe("Chat window", () => {
  test.beforeEach(async ({ mockPage: page }) => {
    await page.goto("/");
  });

  test("shows empty-state prompt when there are no messages", async ({ mockPage: page }) => {
    await expect(
      page.getByText(/ask me anything about your uploaded documents/i)
    ).toBeVisible();
  });

  test("sends a message and streams the response token by token", async ({ mockPage: page }) => {
    // Override the chat route with a multi-token SSE response
    await page.route("**/api/v1/chat/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: [
          'data: {"token": "The"}',
          'data: {"token": " answer"}',
          'data: {"token": " is 42."}',
          "data: [DONE]",
          "",
        ].join("\n\n"),
      })
    );

    const input = page.getByPlaceholder(/type your question/i);
    await input.fill("What is the meaning of life?");
    await page.keyboard.press("Enter");

    // User bubble must appear immediately
    await expect(page.getByText("What is the meaning of life?")).toBeVisible();

    // Assistant response assembles from tokens
    await expect(page.getByText(/the answer is 42/i)).toBeVisible({ timeout: 8_000 });

    // Input is cleared after send
    await expect(input).toHaveValue("");
  });

  test("shows fallback error message when the API returns a 500", async ({ mockPage: page }) => {
    await page.route("**/api/v1/chat/", (route) =>
      route.fulfill({ status: 500, body: "" })
    );

    await page.getByPlaceholder(/type your question/i).fill("hello");
    await page.keyboard.press("Enter");

    await expect(
      page.getByText(/sorry.*could not process your request/i)
    ).toBeVisible({ timeout: 8_000 });
  });

  test("shows rate-limit banner and disables input on 429", async ({ mockPage: page }) => {
    await page.route("**/api/v1/chat/", (route) =>
      route.fulfill({
        status: 429,
        headers: { "retry-after": "45" },
        body: "",
      })
    );

    await page.getByPlaceholder(/type your question/i).fill("question");
    await page.keyboard.press("Enter");

    await expect(page.getByRole("alert")).toBeVisible({ timeout: 8_000 });
    await expect(page.getByRole("alert")).toContainText(/too many requests/i);

    // Input and Send must be disabled during cooldown
    await expect(page.getByRole("button", { name: /send/i })).toBeDisabled();
    await expect(page.getByPlaceholder(/rate limited/i)).toBeDisabled();
  });

  test("clear history button removes all messages", async ({ mockPage: page }) => {
    // Send one message first
    await page.route("**/api/v1/chat/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'data: {"token": "Hi"}\n\ndata: [DONE]\n\n',
      })
    );

    await page.getByPlaceholder(/type your question/i).fill("Hi there");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Hi there")).toBeVisible();

    await page.getByRole("button", { name: /clear chat/i }).click();

    // Empty state reappears
    await expect(
      page.getByText(/ask me anything about your uploaded documents/i)
    ).toBeVisible();
    // No message bubbles remain
    await expect(page.getByText("Hi there")).not.toBeVisible();
  });

  test("Send button is disabled while loading", async ({ mockPage: page }) => {
    // Use a delayed response to inspect the in-flight state
    let resolveRoute;
    await page.route("**/api/v1/chat/", (route) => {
      resolveRoute = () =>
        route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'data: {"token": "ok"}\n\ndata: [DONE]\n\n',
        });
    });

    await page.getByPlaceholder(/type your question/i).fill("test");
    await page.keyboard.press("Enter");

    // Stop button should appear while the request is in-flight
    await expect(page.getByRole("button", { name: /stop/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /send/i })).not.toBeVisible();

    // Resolve and check normal state is restored
    resolveRoute?.();
    await expect(page.getByRole("button", { name: /send/i })).toBeVisible({ timeout: 8_000 });
  });
});
