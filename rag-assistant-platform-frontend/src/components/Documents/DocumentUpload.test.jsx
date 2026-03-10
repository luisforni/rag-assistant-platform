import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import DocumentUpload from "./DocumentUpload";

// ── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("../../services/api", () => ({
  listDocuments: vi.fn(),
  uploadDocument: vi.fn(),
  deleteDocument: vi.fn(),
  downloadDocument: vi.fn(),
}));

vi.mock("react-dropzone", () => ({
  useDropzone: vi.fn(() => ({
    getRootProps: () => ({ "data-testid": "dropzone" }),
    getInputProps: () => ({}),
    isDragActive: false,
  })),
}));

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

import { listDocuments, deleteDocument, downloadDocument } from "../../services/api";
import toast from "react-hot-toast";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const DOC_READY = {
  id: "doc-1",
  title: "report.pdf",
  filename: "report.pdf",
  status: "ready",
  chunk_count: 5,
  size_bytes: 2048,
};
const DOC_PENDING = {
  id: "doc-2",
  title: "draft.txt",
  filename: "draft.txt",
  status: "pending",
  chunk_count: 0,
  size_bytes: 512,
};

function pageOf(...docs) {
  return Promise.resolve({
    data: { items: docs, total: docs.length, skip: 0, limit: 100 },
  });
}

function emptyPage() {
  return Promise.resolve({
    data: { items: [], total: 0, skip: 0, limit: 100 },
  });
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("DocumentUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.URL.createObjectURL = vi.fn(() => "blob:fake-url");
    global.URL.revokeObjectURL = vi.fn();
  });

  it("renders the drop-zone hint text", async () => {
    listDocuments.mockReturnValue(emptyPage());
    render(<DocumentUpload />);
    expect(screen.getByText(/Drop a PDF/i)).toBeInTheDocument();
  });

  it("renders an empty list when there are no documents", async () => {
    listDocuments.mockReturnValue(emptyPage());
    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
    });
  });

  it("renders document titles returned by the API", async () => {
    listDocuments.mockReturnValue(pageOf(DOC_READY, DOC_PENDING));
    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText("report.pdf")).toBeInTheDocument();
      expect(screen.getByText("draft.txt")).toBeInTheDocument();
    });
  });

  it("shows Download button only for 'ready' documents", async () => {
    listDocuments.mockReturnValue(pageOf(DOC_READY, DOC_PENDING));
    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText("report.pdf")).toBeInTheDocument();
    });
    const downloadBtns = screen.getAllByText("Download");
    expect(downloadBtns).toHaveLength(1);
  });

  it("does not show Download button for pending documents", async () => {
    listDocuments.mockReturnValue(pageOf(DOC_PENDING));
    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText("draft.txt")).toBeInTheDocument();
    });
    expect(screen.queryByText("Download")).not.toBeInTheDocument();
  });

  it("shows correct status label for ready document", async () => {
    listDocuments.mockReturnValue(pageOf(DOC_READY));
    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText(/ready · 5 chunks/i)).toBeInTheDocument();
    });
  });

  it("shows correct status label for failed document", async () => {
    const DOC_FAILED = { ...DOC_PENDING, id: "doc-3", status: "failed", error_message: "bad format" };
    listDocuments.mockReturnValue(pageOf(DOC_FAILED));
    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText(/failed.*bad format/i)).toBeInTheDocument();
    });
  });

  it("calls deleteDocument and refreshes the list on Delete click", async () => {
    listDocuments
      .mockReturnValueOnce(pageOf(DOC_READY))
      .mockReturnValueOnce(emptyPage());
    deleteDocument.mockResolvedValue({});

    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText("report.pdf")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Delete"));

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledWith("doc-1");
      expect(toast.success).toHaveBeenCalledWith("Document deleted");
    });
  });

  it("shows toast error when deleteDocument fails", async () => {
    listDocuments.mockReturnValue(pageOf(DOC_READY));
    deleteDocument.mockRejectedValue(new Error("server error"));

    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText("report.pdf")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Delete"));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Could not delete document");
    });
  });

  it("calls downloadDocument and triggers anchor click on Download", async () => {
    const blob = new Blob(["pdf content"]);
    downloadDocument.mockResolvedValue({ data: blob });
    listDocuments.mockReturnValue(pageOf(DOC_READY));

    render(<DocumentUpload />);
    await waitFor(() => {
      expect(screen.getByText("Download")).toBeInTheDocument();
    });

    const clickSpy = vi.fn();
    const mockAnchor = { href: "", download: "", click: clickSpy };
    vi.spyOn(document, "createElement").mockReturnValueOnce(mockAnchor);

    fireEvent.click(screen.getByText("Download"));

    await waitFor(() => {
      expect(downloadDocument).toHaveBeenCalledWith("doc-1");
      expect(clickSpy).toHaveBeenCalled();
      expect(mockAnchor.download).toBe("report.pdf");
    });
  });
});
