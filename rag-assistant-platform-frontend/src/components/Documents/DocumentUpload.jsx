import { useCallback, useEffect, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import toast from "react-hot-toast";
import { listDocuments, uploadDocument, deleteDocument, downloadDocument } from "../../services/api";

const POLLING_INTERVAL_MS = 4000;
const ACTIVE_STATUSES = new Set(["pending", "processing"]);

export default function DocumentUpload() {
  const [docs, setDocs] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const pollingRef = useRef(null);

  const refresh = useCallback(async () => {
    const { data } = await listDocuments();
    setDocs(data.items);
    return data.items;
  }, []);

  // Poll while any document is still being processed
  useEffect(() => {
    const hasActive = docs.some((d) => ACTIVE_STATUSES.has(d.status));

    if (hasActive && !pollingRef.current) {
      pollingRef.current = setInterval(async () => {
        const updated = await refresh();
        if (!updated.some((d) => ACTIVE_STATUSES.has(d.status))) {
          clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
      }, POLLING_INTERVAL_MS);
    } else if (!hasActive && pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [docs, refresh]);

  useEffect(() => { refresh(); }, [refresh]);

  const onDrop = useCallback(async (accepted) => {
    if (!accepted.length) return;
    setUploading(true);
    setProgress(0);
    try {
      await uploadDocument(accepted[0], setProgress);
      toast.success("Document uploaded — indexing in progress");
      await refresh();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Upload failed");
    } finally {
      setUploading(false);
    }
  }, [refresh]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: false,
    accept: {
      "application/pdf": [],
      "text/plain": [],
      "text/markdown": [],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [],
    },
  });

  const handleDelete = async (id) => {
    try {
      await deleteDocument(id);
      toast.success("Document deleted");
      await refresh();
    } catch {
      toast.error("Could not delete document");
    }
  };

  const handleDownload = async (id, filename) => {
    try {
      const { data } = await downloadDocument(id);
      const url = URL.createObjectURL(data);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Could not download document");
    }
  };

  const statusColor = (s) =>
    ({
      pending: "text-yellow-500",
      processing: "text-blue-500",
      ready: "text-green-500",
      failed: "text-red-500",
    }[s] ?? "text-gray-400");

  const statusLabel = (d) => {
    if (d.status === "ready") return `ready · ${d.chunk_count} chunks`;
    if (d.status === "failed") return `failed${d.error_message ? `: ${d.error_message}` : ""}`;
    if (d.status === "processing") return "processing…";
    return d.status;
  };

  return (
    <div className="p-4 space-y-4">
      <h2 className="font-semibold text-gray-700">Knowledge Base</h2>

      {/* Drop zone */}
      <div
        {...getRootProps()}
        className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition ${
          isDragActive ? "border-blue-500 bg-blue-50" : "border-gray-300 hover:border-blue-400"
        }`}
      >
        <input {...getInputProps()} />
        {uploading ? (
          <div className="space-y-2">
            <p className="text-sm text-blue-600">Uploading… {progress}%</p>
            <div className="w-full bg-gray-200 rounded-full h-2">
              <div
                className="bg-blue-500 h-2 rounded-full transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-500">
            Drop a PDF, DOCX, MD or TXT file here, or click to select
          </p>
        )}
      </div>

      {/* Document list */}
      <ul className="space-y-2">
        {docs.map((d) => (
          <li
            key={d.id}
            className="flex items-center justify-between bg-white border border-gray-200 rounded-lg px-3 py-2 shadow-sm"
          >
            <div className="min-w-0 flex-1 mr-2">
              <p className="text-sm font-medium text-gray-700 truncate" title={d.title}>
                {d.title}
              </p>
              <p className={`text-xs ${statusColor(d.status)}`}>{statusLabel(d)}</p>
            </div>
            <div className="flex gap-2 flex-shrink-0">
              {d.status === "ready" && (
                <button
                  onClick={() => handleDownload(d.id, d.filename)}
                  className="text-xs text-blue-400 hover:text-blue-600 transition"
                >
                  Download
                </button>
              )}
              <button
                onClick={() => handleDelete(d.id)}
                className="text-xs text-red-400 hover:text-red-600 transition"
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

