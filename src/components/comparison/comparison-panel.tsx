"use client"

import { useState, useEffect, useCallback } from "react"
import { ResponseColumn } from "./response-column"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Sparkles, Plus, ArrowLeft, AlertCircle, Loader2 } from "lucide-react"
import Link from "next/link"

interface ComparisonResponse {
  id: string
  providerId: string
  modelId: string | null
  modelKey: string
  modelName: string
  content: string
  status: string
}

interface ComparisonData {
  id: string
  prompt: string
  status: string
  responses: ComparisonResponse[]
}

interface ComparisonPanelProps {
  comparisonId: string
}

export function ComparisonPanel({ comparisonId }: ComparisonPanelProps) {
  const [comparison, setComparison] = useState<ComparisonData | null>(null)
  const [activeTab, setActiveTab] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<string | null>(null)

  const fetchComparison = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch(`/api/comparisons/${comparisonId}`, { cache: "no-store" })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setError(json.error || "Failed to load comparison")
        return
      }
      const data = await res.json()
      setComparison(data.data || data)
    } catch {
      setError("Network error loading comparison")
    } finally {
      setLoading(false)
    }
  }, [comparisonId])

  useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await fetchComparison()
    }
    void run()
    return () => {
      active = false
    }
  }, [fetchComparison])

  const handleSynthesize = async () => {
    if (!comparison?.responses.length || actionBusy) return
    const targetModel =
      comparison.responses.find((r) => r.modelId)?.modelId || comparison.responses[0].modelKey
    setActionBusy("synthesize")
    setError(null)
    try {
      const res = await fetch(`/api/comparisons/${comparisonId}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: targetModel }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Synthesis failed")
        return
      }
      await fetchComparison()
      setActiveTab(comparison.responses.length)
    } catch {
      setError("Failed to start synthesis")
    } finally {
      setActionBusy(null)
    }
  }

  const handleCritique = async (targetResponseId: string) => {
    if (!comparison?.responses.length || actionBusy) return
    const critiqueModel = comparison.responses.find((r) => r.modelId)?.modelId
    if (!critiqueModel) {
      setError("No valid model available to run critique")
      return
    }
    setActionBusy(targetResponseId)
    setError(null)
    try {
      const res = await fetch(`/api/comparisons/${comparisonId}/critique`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          responseId: targetResponseId,
          critiqueModelId: critiqueModel,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Critique failed")
        return
      }
      await fetchComparison()
      setActiveTab(comparison.responses.length)
    } catch {
      setError("Failed to start critique")
    } finally {
      setActionBusy(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-zinc-400 gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading comparison...
      </div>
    )
  }

  if (!comparison) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3 text-center px-4">
        <AlertCircle className="h-6 w-6 text-red-400" />
        <p className="text-sm text-red-300">{error || "Comparison not found"}</p>
        <Link href="/compare">
          <Button variant="outline" size="sm">
            Back to Compare
          </Button>
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-950 shrink-0">
        <div className="flex items-center gap-3">
          <Link href="/compare">
            <Button variant="ghost" size="sm" className="h-8">
              <ArrowLeft className="h-4 w-4 mr-1" /> Back
            </Button>
          </Link>
          <Badge variant="outline" className="text-xs">
            {comparison.responses.length} responses
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            disabled={Boolean(actionBusy)}
            onClick={() => void handleSynthesize()}
          >
            {actionBusy === "synthesize" ? (
              <Loader2 className="h-4 w-4 mr-1 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4 mr-1 text-indigo-400" />
            )}
            Synthesize All
          </Button>
          <Link href="/compare">
            <Button variant="outline" size="sm" className="h-8">
              <Plus className="h-4 w-4 mr-1" /> New
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300 shrink-0"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-400 hover:text-red-200 underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/30 shrink-0">
        <p className="text-xs text-zinc-500 mb-1 font-medium uppercase tracking-wider">Prompt</p>
        <p className="text-sm text-zinc-100 whitespace-pre-wrap">{comparison.prompt}</p>
      </div>

      {/* Mobile tabs */}
      <div className="flex md:hidden border-b border-zinc-800 overflow-x-auto shrink-0">
        {comparison.responses.map((r, i) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setActiveTab(i)}
            className={`shrink-0 px-4 py-2 text-sm border-b-2 transition-colors ${
              i === activeTab
                ? "border-indigo-500 text-zinc-100"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {r.modelName}
          </button>
        ))}
      </div>

      {/* Response panels kept mounted on mobile via CSS visibility so streams stay alive */}
      <div className="flex-1 min-h-0 overflow-hidden p-4">
        <div
          className={`grid gap-4 h-full grid-cols-1 ${
            comparison.responses.length >= 4
              ? "md:grid-cols-2 xl:grid-cols-4"
              : comparison.responses.length === 3
                ? "md:grid-cols-3"
                : comparison.responses.length === 2
                  ? "md:grid-cols-2"
                  : ""
          }`}
        >
          {comparison.responses.map((r, idx) => (
            <div
              key={r.id}
              className={idx === activeTab ? "flex h-full min-h-0" : "hidden md:flex h-full min-h-0"}
            >
              <ResponseColumn
                comparisonId={comparisonId}
                responseId={r.id}
                providerId={r.providerId}
                modelName={r.modelName}
                onRetry={fetchComparison}
                onCritique={() => void handleCritique(r.id)}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
