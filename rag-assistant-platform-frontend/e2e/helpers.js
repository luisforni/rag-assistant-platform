/**
 * Shared Playwright helpers and API mock fixtures.
 *
 * Every route mock can be overridden per-test via page.route().
 */
import { test as base } from "@playwright/test";

// ---------------------------------------------------------------------------
// Canonical stub data
// ---------------------------------------------------------------------------
export const STUB_USER = {
  id: "user-001",
  email: "alice@example.com",
  full_name: "Alice Test",
  is_superuser: false,
};

export const STUB_TOKEN = {
  access_token: "stub-access-token",
  refresh_token: "stub-refresh-token",
  token_type: "bearer",
};

export const STUB_ORG = {
  id: "org-001",
  name: "Personal",
  slug: "personal-alice",
  is_personal: true,
};

export const STUB_DOCS = [
  { id: "doc-001", filename: "report.pdf", status: "ready", chunk_count: 12 },
  { id: "doc-002", filename: "notes.docx", status: "processing", chunk_count: 0 },
];

// ---------------------------------------------------------------------------
// Custom fixture: `authenticated` page
// Registers all default API mocks and pre-populates localStorage with tokens.
// ---------------------------------------------------------------------------
export const test = base.extend({
  /**
   * `mockPage` — a page with all backend API calls intercepted.
   * Tests receive a fully-mocked authenticated context.
   */
  mockPage: async ({ page }, use) => {
    // Intercept ALL /api/v1/* requests before any navigation
    await page.route("**/api/v1/auth/token", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(STUB_TOKEN) })
    );
    await page.route("**/api/v1/auth/register", (route) =>
      route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(STUB_USER) })
    );
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(STUB_USER) })
    );
    await page.route("**/api/v1/auth/refresh", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(STUB_TOKEN) })
    );
    await page.route("**/api/v1/auth/logout", (route) =>
      route.fulfill({ status: 204, body: "" })
    );

    // Organizations
    await page.route("**/api/v1/organizations/**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([STUB_ORG]) })
    );
    await page.route("**/api/v1/organizations/", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([STUB_ORG]) })
    );

    // Documents list (no query-string variant needed — Playwright matches on URL prefix)
    await page.route("**/api/v1/documents/**", (route) => {
      if (route.request().method() === "DELETE") {
        return route.fulfill({ status: 204, body: "" });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: STUB_DOCS, total: 2, skip: 0, limit: 20 }),
      });
    });
    await page.route("**/api/v1/documents/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: STUB_DOCS, total: 2, skip: 0, limit: 20 }),
      })
    );

    // Document upload
    await page.route("**/api/v1/documents/upload", (route) =>
      route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "doc-003", filename: "upload.pdf", status: "processing" }),
      })
    );

    // Chat
    await page.route("**/api/v1/chat/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'data: {"token": "Hello"}\n\ndata: {"token": " world"}\n\ndata: [DONE]\n\n',
      })
    );

    // Seed localStorage so the app considers the user authenticated
    await page.goto("/");
    await page.evaluate(
      ({ token, user, orgId }) => {
        localStorage.setItem("access_token", token.access_token);
        localStorage.setItem("refresh_token", token.refresh_token);
        localStorage.setItem("user_profile", JSON.stringify(user));
        localStorage.setItem("active_org_id", orgId);
      },
      { token: STUB_TOKEN, user: STUB_USER, orgId: STUB_ORG.id }
    );

    await use(page);
  },
});

export { expect } from "@playwright/test";
