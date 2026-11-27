"use client"

import { useState, useRef } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { UploadCloud, File, X, AlertCircle, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface UploadDialogProps {
  onUploaded?: () => void
}

export function UploadDialog({ onUploaded }: UploadDialogProps) {
  const { activeProjectId } = useWorkspace()
  const [isOpen, setIsOpen] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => {
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setError(null)
      setFiles((prev) => [...prev, ...Array.from(e.dataTransfer.files)])
    }
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setError(null)
      setFiles((prev) => [...prev, ...Array.from(e.target.files ?? [])])
    }
    e.target.value = ""
  }

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index))
  }

  const handleUpload = async () => {
    if (!activeProjectId || files.length === 0 || uploading) return
    setUploading(true)
    setError(null)
    setProgress(5)

    try {
      let uploadedCount = 0
      for (const file of files) {
        const formData = new FormData()
        formData.append("file", file)
        formData.append("projectId", activeProjectId)

        const res = await fetch("/api/documents", {
          method: "POST",
          body: formData,
        })

        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(json.error || `Failed to upload ${file.name}`)
        }

        uploadedCount++
        setProgress(Math.round((uploadedCount / files.length) * 100))
      }

      setFiles([])
      setProgress(0)
      setIsOpen(false)
      onUploaded?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed")
    } finally {
      setUploading(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button disabled={!activeProjectId} className="bg-indigo-600 hover:bg-indigo-500 text-white">
          <UploadCloud className="w-4 h-4 mr-2" />
          Upload Document
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px] bg-zinc-950 border-zinc-800 text-zinc-100">
        <DialogHeader>
          <DialogTitle>Upload Document</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Upload PDF, DOCX, XLSX, CSV, Markdown, JSON, TXT, or image files for RAG search.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div
          className={cn(
            "mt-2 p-8 border-2 border-dashed rounded-lg flex flex-col items-center justify-center transition-colors text-center cursor-pointer",
            isDragging
              ? "border-indigo-500 bg-indigo-500/10"
              : "border-zinc-700 hover:border-zinc-500 bg-zinc-900/50",
          )}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            multiple
            accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.markdown,.json,.png,.jpg,.jpeg,.webp,.gif"
            onChange={handleFileSelect}
          />
          <UploadCloud className="w-10 h-10 text-zinc-400 mb-3" />
          <p className="text-sm font-medium text-zinc-200">
            Drop files here or click to browse
          </p>
          <p className="text-xs text-zinc-500 mt-1">Maximum file size: 50 MB</p>
        </div>

        {files.length > 0 && (
          <div className="space-y-2 max-h-40 overflow-y-auto mt-2">
            {files.map((file, i) => (
              <div
                key={`${file.name}-${i}`}
                className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <File className="h-4 w-4 text-zinc-400 shrink-0" />
                  <span className="truncate text-zinc-200">{file.name}</span>
                  <span className="text-zinc-500 shrink-0">
                    ({(file.size / 1024).toFixed(1)} KB)
                  </span>
                </div>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    aria-label={`Remove ${file.name}`}
                    className="text-zinc-500 hover:text-red-400 p-0.5 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {uploading && (
          <div className="space-y-1.5">
            <Progress value={progress} className="h-2" indicatorClassName="bg-indigo-500" />
            <p className="text-xs text-zinc-400 text-right">{progress}% uploaded</p>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            disabled={uploading}
            onClick={() => setIsOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={files.length === 0 || uploading || !activeProjectId}
            onClick={() => void handleUpload()}
            className="bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            {uploading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {uploading ? "Uploading..." : `Upload (${files.length})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
