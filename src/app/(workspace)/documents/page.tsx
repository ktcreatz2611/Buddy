"use client"

import * as React from "react"
import { UploadDialog } from "@/components/documents/upload-dialog"
import { DocumentCard } from "@/components/documents/document-card"
import { SearchPanel } from "@/components/documents/search-panel"
import { useWorkspace } from "@/components/providers/workspace-provider"
import { Input } from "@/components/ui/input"
import { Loader2, Search, AlertCircle } from "lucide-react"

interface DocumentRecord {
  id: string
  filename: string
  mimeType: string
  sizeBytes: number
  pageCount: number | null
  status: "processing" | "ready" | "error"
  errorMessage?: string | null
  createdAt: string
  chunkCount?: number
}

export default function DocumentsPage() {
  const { activeProjectId } = useWorkspace()
  const [documents, setDocuments] = React.useState<DocumentRecord[]>([])
  const [loadedProjectId, setLoadedProjectId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [filterText, setFilterText] = React.useState("")

  const fetchDocuments = React.useCallback(async () => {
    if (!activeProjectId) {
      setDocuments([])
      return
    }
    try {
      const res = await fetch(
        `/api/documents?projectId=${encodeURIComponent(activeProjectId)}`,
        { cache: "no-store" },
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Failed to load documents")
        setLoadedProjectId(activeProjectId)
        return
      }
      setError(null)
      setDocuments(Array.isArray(json.documents) ? json.documents : [])
      setLoadedProjectId(activeProjectId)
    } catch {
      setError("Network error loading documents")
      setLoadedProjectId(activeProjectId)
    }
  }, [activeProjectId])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await fetchDocuments()
    }
    void run()
    return () => {
      active = false
    }
  }, [fetchDocuments])

  const loading = Boolean(activeProjectId) && loadedProjectId !== activeProjectId

  // Poll automatically while any document is processing
  React.useEffect(() => {
    const hasProcessing = documents.some((d) => d.status === "processing")
    if (!hasProcessing) return
    const timer = setInterval(() => {
      void fetchDocuments()
    }, 3000)
    return () => clearInterval(timer)
  }, [documents, fetchDocuments])

  const filteredDocs = documents.filter((d) =>
    d.filename.toLowerCase().includes(filterText.toLowerCase()),
  )

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100 p-6 md:p-8 max-w-6xl mx-auto w-full space-y-6 overflow-y-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100">Documents</h1>
          <p className="text-zinc-400 text-sm">
            Manage and search project documents for retrieval-augmented generation.
          </p>
        </div>
        <UploadDialog onUploaded={() => void fetchDocuments()} />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-zinc-100">
              Library ({documents.length})
            </h2>
            {documents.length > 0 && (
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                <Input
                  placeholder="Filter by filename..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  className="pl-8 h-8 text-xs bg-zinc-900 border-zinc-800"
                />
              </div>
            )}
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12 text-zinc-400 text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading documents...
            </div>
          ) : filteredDocs.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-zinc-800 rounded-lg bg-zinc-900/20">
              <p className="text-zinc-500 text-sm">
                {documents.length === 0
                  ? "No documents uploaded yet."
                  : "No documents match your filter."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredDocs.map((doc) => (
                <DocumentCard
                  key={doc.id}
                  id={doc.id}
                  filename={doc.filename}
                  type={doc.mimeType}
                  size={doc.sizeBytes}
                  pages={doc.pageCount}
                  status={doc.status}
                  errorMessage={doc.errorMessage}
                  uploadDate={doc.createdAt}
                  chunks={doc.chunkCount}
                  onDeleted={(deletedId) =>
                    setDocuments((prev) => prev.filter((d) => d.id !== deletedId))
                  }
                />
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-1">
          <SearchPanel />
        </div>
      </div>
    </div>
  )
}
