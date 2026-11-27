"use client"

import { useState } from "react"
import { Search, Copy, Check, AlertCircle } from "lucide-react"
import { Card, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Progress } from "@/components/ui/progress"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface SearchResult {
  id: string
  documentId: string
  filename: string
  pageNumber?: number | null
  sectionPath?: string | null
  content: string
  similarity: number
}

export function SearchPanel() {
  const { activeProjectId } = useWorkspace()
  const [query, setQuery] = useState("")
  const [isSearching, setIsSearching] = useState(false)
  const [numResults, setNumResults] = useState(5)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const [results, setResults] = useState<SearchResult[]>([])

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!query.trim() || !activeProjectId || isSearching) return

    setIsSearching(true)
    setError(null)
    setSearched(true)
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          projectId: activeProjectId,
          topK: numResults,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Search failed")
        setResults([])
        return
      }
      setResults(Array.isArray(json.results) ? json.results : [])
    } catch {
      setError("Network error executing search")
    } finally {
      setIsSearching(false)
    }
  }

  const copyToClipboard = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 2000)
    } catch {
      // ignore
    }
  }

  return (
    <Card className="bg-zinc-950/50 border-zinc-800 h-full flex flex-col">
      <CardHeader className="pb-3 border-b border-zinc-800/50">
        <CardTitle className="text-lg flex items-center text-zinc-100">
          <Search className="w-5 h-5 mr-2 text-indigo-400" />
          Test RAG Retrieval
        </CardTitle>
      </CardHeader>

      <div className="p-4 border-b border-zinc-800/50 bg-zinc-900/30">
        <form onSubmit={handleSearch} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="search-query" className="text-zinc-300">
              Semantic Search Query
            </Label>
            <div className="flex space-x-2">
              <Input
                id="search-query"
                placeholder="e.g., What are the main conclusions?"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="bg-zinc-900 border-zinc-700 text-zinc-100"
              />
              <Button
                type="submit"
                disabled={isSearching || !query.trim() || !activeProjectId}
                className="bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                Search
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between text-sm">
            <Label className="text-zinc-400 font-normal">Results limit: {numResults}</Label>
            <input
              type="range"
              min="1"
              max="20"
              value={numResults}
              onChange={(e) => setNumResults(parseInt(e.target.value, 10))}
              className="w-1/2 accent-indigo-500"
            />
          </div>
        </form>
      </div>

      <ScrollArea className="flex-1 p-4 min-h-[260px]">
        {isSearching ? (
          <div className="flex justify-center items-center h-32">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-500" />
          </div>
        ) : error ? (
          <div className="flex items-center gap-2 rounded-md border border-red-900/50 bg-red-950/30 p-3 text-xs text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        ) : results.length > 0 ? (
          <div className="space-y-3">
            {results.map((r, idx) => {
              const key = r.id || `${r.documentId}-${idx}`
              const scorePct = Math.max(0, Math.min(100, Math.round((r.similarity ?? 0) * 100)))
              return (
                <div
                  key={key}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-indigo-300 truncate">{r.filename}</span>
                    <div className="flex items-center gap-2 shrink-0 text-zinc-400">
                      <span>{scorePct}% match</span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(key, r.content)}
                        aria-label="Copy snippet"
                        className="hover:text-zinc-100 cursor-pointer"
                      >
                        {copiedId === key ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <Progress value={scorePct} className="h-1" indicatorClassName="bg-indigo-500" />
                  {(r.pageNumber != null || r.sectionPath) && (
                    <p className="text-[11px] text-zinc-500">
                      {r.pageNumber != null ? `Page ${r.pageNumber}` : ""}
                      {r.pageNumber != null && r.sectionPath ? " · " : ""}
                      {r.sectionPath ?? ""}
                    </p>
                  )}
                  <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                    {r.content}
                  </p>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="text-center py-10 text-xs text-zinc-500">
            {searched
              ? "No matching document chunks found."
              : "Enter a query above to search indexed project documents."}
          </div>
        )}
      </ScrollArea>
    </Card>
  )
}
