/**
 * E2E tests: Authentication flows
 *
 * Covers login, register, client-side validation, 429 rate-limit banner
 * and logout — all with mocked API responses.
 */
import { test, expect, STUB_TOKEN, STUB_USER } from "./helpers.js";

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------
test.describe("Login page", () => {
  test("shows login form on /login", async ({ page }) => {
    await page.route("**/api/v1/**", (r) => r.fulfill({ status: 401, body: "" }));
    await page.goto("/login");

    await expect(page.getByRole("heading", { name: /rag assistant/i })).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/password/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
  });

  test("successful login redirects to home", async ({ page }) => {
    // Mock auth endpoints
    await page.route("**/api/v1/auth/token", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(STUB_TOKEN) })
    );
    await page.route("**/api/v1/auth/me", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(STUB_USER) })
    );
    await page.route("**/api/v1/organizations/**", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) })
    );

    await page.goto("/login");
    await page.getByLabel(/email/i).fill("alice@example.com");
    await page.getByLabel(/password/i).fill("Secret123");
    await page.getByRole("button", { name: /sign in/i }).click();

    // Should navigate away from /login
    await expect(page).not.toHaveURL(/\/login/);
  });

  test("shows error message on wrong credentials", async ({ page }) => {
    await page.route("**/api/v1/auth/token", (r) =>
      r.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Invalid credentials" }),
      })
    );

    await page.goto("/login");
    await page.getByLabel(/email/i).fill("bad@example.com");
    await page.getByLabel(/password/i).fill("wrongpass");
    await page.getByRole("button", { name: /sign in/i }).click();

    await expect(page.getByText(/invalid credentials/i)).toBeVisible();
  });

  test("shows rate-limit countdown banner on 429", async ({ page }) => {
    await page.route("**/api/v1/auth/token", (r) =>
      r.fulfill({
        status: 429,
        headers: { "retry-after": "30" },
        contentType: "application/json",
        body: JSON.stringify({ detail: "Rate limit exceeded" }),
      })
    );

    await page.goto("/login");
    await page.getByLabel(/email/i).fill("user@example.com");
    await page.getByLabel(/password/i).fill("anypass");
    await page.getByRole("button", { name: /sign in/i }).click();

    // Banner must appear and show a countdown
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(/too many requests/i);
    await expect(page.getByRole("alert")).toContainText(/30s/);

    // Submit button must be disabled during cooldown
    await expect(page.getByRole("button", { name: /sign in/i })).toBeDisabled();
  });

  test("requires email and password (HTML5 validation)", async ({ page }) => {
    await page.goto("/login");
    // Try to submit empty form
    await page.getByRole("button", { name: /sign in/i }).click();
    // Browser validation prevents submission — we stay on /login
    await expect(page).toHaveURL(/\/login/);
  });
});

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------
test.describe("Register page", () => {
  test("shows register form on /register", async ({ page }) => {
    await page.goto("/register");

    await expect(page.getByRole("heading", { name: /create an account/i })).toBeVisible();
    await expect(page.getByLabel(/full name/i)).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/^password$/i)).toBeVisible();
    await expect(page.getByLabel(/confirm password/i)).toBeVisible();
  });

  test("shows error when passwords do not match", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel(/full name/i).fill("Alice");
    await page.getByLabel(/email/i).fill("alice@example.com");
    await page.getByLabel(/^password$/i).fill("Secret123");
    await page.getByLabel(/confirm password/i).fill("Different999");
    await page.getByRole("button", { name: /register/i }).click();

    await expect(page.getByText(/passwords do not match/i)).toBeVisible();
  });

  test("successful registration redirects to /login", async ({ page }) => {
    await page.route("**/api/v1/auth/register", (r) =>
      r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(STUB_USER) })
    );

    await page.goto("/register");
    await page.getByLabel(/full name/i).fill("Alice Test");
    await page.getByLabel(/email/i).fill("alice@example.com");
    await page.getByLabel(/^password$/i).fill("Secret123");
    await page.getByLabel(/confirm password/i).fill("Secret123");
    await page.getByRole("button", { name: /register/i }).click();

    await expect(page).toHaveURL(/\/login/);
  });

  test("shows rate-limit banner on 429 during registration", async ({ page }) => {
    await page.route("**/api/v1/auth/register", (r) =>
      r.fulfill({
        status: 429,
        headers: { "retry-after": "60" },
        contentType: "application/json",
        body: JSON.stringify({ detail: "Rate limit exceeded" }),
      })
    );

    await page.goto("/register");
    await page.getByLabel(/full name/i).fill("Bob");
    await page.getByLabel(/email/i).fill("bob@example.com");
    await page.getByLabel(/^password$/i).fill("Secret123");
    await page.getByLabel(/confirm password/i).fill("Secret123");
    await page.getByRole("button", { name: /register/i }).click();

    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(/too many requests/i);
    await expect(page.getByRole("button", { name: /register/i })).toBeDisabled();
  });

  test("has link to login page", async ({ page }) => {
    await page.goto("/register");
    await page.getByRole("link", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});

// ---------------------------------------------------------------------------
// Logout
// ---------------------------------------------------------------------------
test.describe("Logout", () => {
  test("clears localStorage and redirects to /login", async ({ mockPage: page }) => {
    await page.goto("/");

    // Trigger logout — find the button or link regardless of exact label
    const logoutBtn = page.getByRole("button", { name: /log ?out|sign ?out/i });
    await logoutBtn.click();

    await expect(page).toHaveURL(/\/login/);

    const token = await page.evaluate(() => localStorage.getItem("access_token"));
    expect(token).toBeNull();
  });
});
