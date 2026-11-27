"use client"

import { useState, useEffect } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Badge } from "@/components/ui/badge"
import { Search, ChevronDown, ChevronUp, Loader2, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"

interface ChunkViewerProps {
  isOpen: boolean
  onClose: () => void
  documentId: string
  filename: string
}

interface DocumentChunkItem {
  id: string
  chunkIndex: number
  pageNumber?: number | null
  sectionPath?: string | null
  tokenCount?: number | null
  content: string
}

export function ChunkViewer({ isOpen, onClose, documentId, filename }: ChunkViewerProps) {
  const [chunks, setChunks] = useState<DocumentChunkItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [expandedChunk, setExpandedChunk] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen || !documentId) return
    let cancelled = false

    async function fetchChunks() {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(`/api/documents/${documentId}/chunks`, { cache: "no-store" })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          if (!cancelled) setError(json.error || "Failed to load chunks")
          return
        }
        if (!cancelled) {
          setChunks(Array.isArray(json.chunks) ? json.chunks : [])
        }
      } catch {
        if (!cancelled) setError("Network error loading chunks")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void fetchChunks()
    return () => {
      cancelled = true
    }
  }, [isOpen, documentId])

  const filteredChunks = chunks.filter((c) => {
    const q = searchTerm.toLowerCase()
    return (
      c.content.toLowerCase().includes(q) ||
      (c.sectionPath ?? "").toLowerCase().includes(q)
    )
  })

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[700px] max-h-[85vh] flex flex-col bg-zinc-950 border-zinc-800 text-zinc-100 p-0 overflow-hidden">
        <DialogHeader className="p-6 pb-4 border-b border-zinc-800 shrink-0">
          <DialogTitle className="flex items-center justify-between pr-6 gap-2">
            <span className="truncate">Chunks: {filename}</span>
            <Badge variant="secondary" className="bg-zinc-800 text-zinc-300 shrink-0">
              {chunks.length} Total
            </Badge>
          </DialogTitle>
          <div className="relative mt-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <Input
              placeholder="Search in chunks..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 bg-zinc-900 border-zinc-800 text-zinc-200"
            />
          </div>
        </DialogHeader>

        <ScrollArea className="flex-1 min-h-0 p-6 pt-3">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-zinc-400 text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading chunks...
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-md border border-red-900/60 bg-red-950/30 p-3 text-sm text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredChunks.map((chunk) => {
                const tokenCount = chunk.tokenCount ?? Math.ceil(chunk.content.length / 4)
                return (
                  <div
                    key={chunk.id}
                    className="bg-zinc-900/50 border border-zinc-800 rounded-md p-4"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center space-x-2 text-xs text-zinc-400">
                        <span className="font-medium text-zinc-300">
                          Chunk {chunk.chunkIndex + 1}
                        </span>
                        {chunk.pageNumber != null && (
                          <>
                            <span>&bull;</span>
                            <span>Page {chunk.pageNumber}</span>
                          </>
                        )}
                        {chunk.sectionPath && (
                          <>
                            <span>&bull;</span>
                            <span className="truncate max-w-[260px]">{chunk.sectionPath}</span>
                          </>
                        )}
                      </div>
                      <Badge
                        variant="outline"
                        className="text-[10px] h-5 border-zinc-700 text-zinc-400"
                      >
                        {tokenCount} tokens
                      </Badge>
                    </div>
                    <div>
                      <p
                        className={`text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap ${
                          expandedChunk !== chunk.id ? "line-clamp-4" : ""
                        }`}
                      >
                        {chunk.content}
                      </p>
                      {chunk.content.length > 220 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 mt-1.5 text-xs text-indigo-400 hover:text-indigo-300 p-0 hover:bg-transparent"
                          onClick={() =>
                            setExpandedChunk(expandedChunk === chunk.id ? null : chunk.id)
                          }
                        >
                          {expandedChunk === chunk.id ? (
                            <>
                              <ChevronUp className="w-3 h-3 mr-1" /> Show Less
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3 h-3 mr-1" /> Show More
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
              {filteredChunks.length === 0 && (
                <div className="text-center py-10 text-zinc-500 text-sm">
                  {chunks.length === 0
                    ? "No chunks extracted for this document yet."
                    : "No chunks match your search."}
                </div>
              )}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
