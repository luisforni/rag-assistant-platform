/**
 * E2E tests: Document management
 *
 * Tests listing, uploading, showing status, pagination and deletion
 * — all with mocked API responses so no backend is required.
 */
import path from "path";
import { test, expect, STUB_DOCS } from "./helpers.js";

test.describe("Document list", () => {
  test("renders existing documents with filename and status", async ({ mockPage: page }) => {
    // Navigate to the documents section (adjust selector to match your sidebar link)
    await page.goto("/");
    const docsLink = page.getByRole("link", { name: /documents/i });
    if (await docsLink.isVisible()) await docsLink.click();

    for (const doc of STUB_DOCS) {
      await expect(page.getByText(doc.filename)).toBeVisible();
    }
  });

  test("shows 'No documents yet' when the list is empty", async ({ mockPage: page }) => {
    await page.route("**/api/v1/documents/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], total: 0, skip: 0, limit: 20 }),
      })
    );
    await page.route("**/api/v1/documents/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], total: 0, skip: 0, limit: 20 }),
      })
    );

    await page.goto("/");
    const docsLink = page.getByRole("link", { name: /documents/i });
    if (await docsLink.isVisible()) await docsLink.click();

    await expect(page.getByText(/no documents yet/i)).toBeVisible();
  });

  test("delete button calls DELETE and removes document from list", async ({ mockPage: page }) => {
    let deleteCalled = false;
    await page.route("**/api/v1/documents/doc-001", (route) => {
      if (route.request().method() === "DELETE") {
        deleteCalled = true;
        return route.fulfill({ status: 204, body: "" });
      }
      return route.continue();
    });

    // After deletion the list should refresh without doc-001
    let callCount = 0;
    await page.route("**/api/v1/documents/", (route) => {
      callCount++;
      const items = callCount === 1 ? STUB_DOCS : STUB_DOCS.filter((d) => d.id !== "doc-001");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items, total: items.length, skip: 0, limit: 20 }),
      });
    });

    await page.goto("/");
    const docsLink = page.getByRole("link", { name: /documents/i });
    if (await docsLink.isVisible()) await docsLink.click();

    // Find and click the delete button for report.pdf
    const row = page.getByText("report.pdf").locator("..");
    const deleteBtn = row.getByRole("button", { name: /delete|remove/i });
    if (await deleteBtn.isVisible()) {
      await deleteBtn.click();
      // Confirm dialog if any
      const confirmBtn = page.getByRole("button", { name: /confirm|yes|delete/i });
      if (await confirmBtn.isVisible({ timeout: 500 })) await confirmBtn.click();
    }

    expect(deleteCalled).toBe(true);
    await expect(page.getByText("report.pdf")).not.toBeVisible({ timeout: 5_000 });
  });

  test("shows pagination controls when there are more pages", async ({ mockPage: page }) => {
    const manyDocs = Array.from({ length: 20 }, (_, i) => ({
      id: `doc-${i}`,
      filename: `file-${i}.pdf`,
      status: "ready",
      chunk_count: 5,
    }));

    await page.route("**/api/v1/documents/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: manyDocs, total: 35, skip: 0, limit: 20 }),
      })
    );
    await page.route("**/api/v1/documents/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: manyDocs, total: 35, skip: 0, limit: 20 }),
      })
    );

    await page.goto("/");
    const docsLink = page.getByRole("link", { name: /documents/i });
    if (await docsLink.isVisible()) await docsLink.click();

    // Next button should be visible (total 35 > page size 20)
    await expect(page.getByRole("button", { name: /next/i })).toBeVisible();
    // Prev button should be disabled on first page
    await expect(page.getByRole("button", { name: /prev/i })).toBeDisabled();
  });
});

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------
test.describe("Document upload", () => {
  test("uploads a file and shows it in the list", async ({ mockPage: page }) => {
    let uploadCalled = false;
    await page.route("**/api/v1/documents/upload", (route) => {
      uploadCalled = true;
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "doc-new", filename: "newfile.pdf", status: "processing" }),
      });
    });

    // After upload the list refreshes to include the new document
    let listCall = 0;
    await page.route("**/api/v1/documents/", (route) => {
      listCall++;
      const items =
        listCall === 1
          ? STUB_DOCS
          : [...STUB_DOCS, { id: "doc-new", filename: "newfile.pdf", status: "processing", chunk_count: 0 }];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items, total: items.length, skip: 0, limit: 20 }),
      });
    });

    await page.goto("/");
    const docsLink = page.getByRole("link", { name: /documents/i });
    if (await docsLink.isVisible()) await docsLink.click();

    // Use the hidden file input that react-dropzone renders
    const fileInput = page.locator('input[type="file"]');
    const testFile = {
      name: "newfile.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 fake content"),
    };
    await fileInput.setInputFiles(testFile);

    expect(uploadCalled).toBe(true);
    await expect(page.getByText("newfile.pdf")).toBeVisible({ timeout: 5_000 });
  });

  test("shows an error when uploading an unsupported file type", async ({ mockPage: page }) => {
    await page.route("**/api/v1/documents/upload", (route) =>
      route.fulfill({
        status: 415,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Unsupported file type" }),
      })
    );

    await page.goto("/");
    const docsLink = page.getByRole("link", { name: /documents/i });
    if (await docsLink.isVisible()) await docsLink.click();

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "bad.exe",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("not a document"),
    });

    // Some kind of error feedback should appear
    await expect(
      page.getByText(/unsupported|invalid|error/i)
    ).toBeVisible({ timeout: 5_000 });
  });
});
