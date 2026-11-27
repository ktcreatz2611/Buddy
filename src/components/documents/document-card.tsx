"use client"

import { useState } from "react"
import {
  FileText,
  Image as ImageIcon,
  Table2,
  Trash2,
  Eye,
  File,
  FileJson,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ChunkViewer } from "./chunk-viewer"

interface DocumentCardProps {
  id: string
  filename: string
  type: string
  size: number
  pages?: number | null
  status: "processing" | "ready" | "error"
  errorMessage?: string | null
  uploadDate: string
  chunks?: number
  onDeleted?: (id: string) => void
}

export function formatFileSize(bytes: number) {
  if (!bytes || bytes <= 0) return "0 Bytes"
  const k = 1024
  const sizes = ["Bytes", "KB", "MB", "GB"]
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`
}

export function DocumentCard({
  id,
  filename,
  type,
  size,
  pages,
  status,
  errorMessage,
  uploadDate,
  chunks,
  onDeleted,
}: DocumentCardProps) {
  const [showChunks, setShowChunks] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const mime = (type || "").toLowerCase()

  const getIcon = () => {
    if (mime.includes("pdf") || mime.includes("word") || mime.includes("text") || mime.includes("markdown")) {
      return <FileText className="w-5 h-5 text-blue-400" />
    }
    if (mime.includes("image")) return <ImageIcon className="w-5 h-5 text-purple-400" />
    if (mime.includes("excel") || mime.includes("csv") || mime.includes("spreadsheet")) {
      return <Table2 className="w-5 h-5 text-green-400" />
    }
    if (mime.includes("json")) return <FileJson className="w-5 h-5 text-yellow-400" />
    return <File className="w-5 h-5 text-zinc-400" />
  }

  const getStatusBadge = () => {
    switch (status) {
      case "processing":
        return (
          <Badge
            variant="outline"
            className="bg-yellow-500/10 text-yellow-500 border-yellow-500/20"
          >
            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
            Processing
          </Badge>
        )
      case "ready":
        return (
          <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20">
            <CheckCircle2 className="w-3 h-3 mr-1" />
            Ready
          </Badge>
        )
      case "error":
        return (
          <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20">
            <AlertCircle className="w-3 h-3 mr-1" />
            Error
          </Badge>
        )
    }
  }

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setDeleting(true)
    try {
      const res = await fetch(`/api/documents/${id}`, { method: "DELETE" })
      if (res.ok) {
        onDeleted?.(id)
      }
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <>
      <Card className="bg-zinc-950/50 border-zinc-800 hover:border-zinc-700 transition-colors flex flex-col">
        <CardHeader className="p-4 pb-2 flex flex-row items-start justify-between space-y-0">
          <div className="flex items-start space-x-3 overflow-hidden">
            <div className="mt-1 shrink-0">{getIcon()}</div>
            <div className="overflow-hidden min-w-0">
              <CardTitle className="text-sm font-medium text-zinc-200 truncate" title={filename}>
                {filename}
              </CardTitle>
              <div className="text-xs text-zinc-500 mt-1 flex items-center flex-wrap gap-x-2">
                <span>{formatFileSize(size)}</span>
                {pages !== undefined && pages !== null && (
                  <>
                    <span>&bull;</span>
                    <span>{pages} pages</span>
                  </>
                )}
                {chunks !== undefined && (
                  <>
                    <span>&bull;</span>
                    <span>{chunks} chunks</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 pt-2 pb-2 flex-1">
          <div className="flex items-center justify-between text-xs text-zinc-500 mt-2">
            <span>{new Date(uploadDate).toLocaleDateString()}</span>
            {getStatusBadge()}
          </div>
          {status === "error" && errorMessage && (
            <p className="mt-2 text-xs text-red-400 line-clamp-2">{errorMessage}</p>
          )}
        </CardContent>
        <CardFooter className="p-3 pt-2 flex justify-end gap-2 border-t border-zinc-800/50 mt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowChunks(true)}
            disabled={status === "processing"}
            className="h-8 text-xs text-zinc-300 hover:text-zinc-100"
          >
            <Eye className="w-3.5 h-3.5 mr-1.5" />
            Chunks
          </Button>
          <Button
            type="button"
            variant={confirmDelete ? "destructive" : "ghost"}
            size="sm"
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
            disabled={deleting}
            className="h-8 text-xs"
          >
            {deleting ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
            )}
            {confirmDelete ? "Confirm Delete" : "Delete"}
          </Button>
        </CardFooter>
      </Card>

      <ChunkViewer
        isOpen={showChunks}
        onClose={() => setShowChunks(false)}
        documentId={id}
        filename={filename}
      />
    </>
  )
}
