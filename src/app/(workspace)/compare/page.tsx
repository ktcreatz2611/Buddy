"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ModelSelector, type SelectedComparisonModel } from "@/components/comparison/model-selector"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { GitCompareArrows, Send, AlertCircle, Clock, Loader2 } from "lucide-react"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface RecentComparison {
  id: string
  prompt: string
  status: string
  createdAt: string
  responses: Array<{ id: string; modelName: string }>
}

export default function ComparePage() {
  const router = useRouter()
  const { activeWorkspaceId } = useWorkspace()
  const [prompt, setPrompt] = useState("")
  const [selectedModels, setSelectedModels] = useState<SelectedComparisonModel[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<RecentComparison[]>([])

  useEffect(() => {
    let cancelled = false
    async function loadHistory() {
      try {
        const query = activeWorkspaceId
          ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}`
          : ""
        const res = await fetch(`/api/comparisons${query}`)
        if (!res.ok) return
        const json = await res.json()
        if (!cancelled && Array.isArray(json?.data)) {
          setHistory(json.data)
        }
      } catch {
        // Non-fatal
      }
    }
    void loadHistory()
    return () => {
      cancelled = true
    }
  }, [activeWorkspaceId])

  const canSubmit = prompt.trim().length > 0 && selectedModels.length >= 2

  const handleCompare = async () => {
    if (!canSubmit || isSubmitting) return
    setIsSubmitting(true)
    setError(null)

    try {
      const res = await fetch("/api/comparisons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId ?? undefined,
          prompt: prompt.trim(),
          models: selectedModels.map((m) => ({
            providerId: m.providerId,
            modelId: m.modelId,
            modelKey: m.modelKey,
          })),
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || "Failed to start comparison")
        return
      }

      const comparisonId = data.data?.id || data.id
      router.push(`/compare/${comparisonId}`)
    } catch {
      setError("Network error while starting comparison")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="min-h-full bg-zinc-950 text-zinc-100">
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/15 border border-indigo-500/30">
            <GitCompareArrows className="h-5 w-5 text-indigo-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Compare Models</h1>
            <p className="text-zinc-400 text-sm">
              Send one prompt to 2–4 models and compare responses, speed, and cost side-by-side
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-3 text-sm text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="compare-prompt" className="block text-sm font-medium text-zinc-300 mb-2">
            Your prompt
          </label>
          <div className="relative">
            <Textarea
              id="compare-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  void handleCompare()
                }
              }}
              placeholder="Enter your prompt here... (Ctrl+Enter to compare)"
              className="min-h-[150px] bg-zinc-900 border-zinc-800 text-zinc-100 resize-none focus:border-indigo-500 pb-16"
            />
            <div className="absolute bottom-3 right-3">
              <Button
                type="button"
                onClick={() => void handleCompare()}
                disabled={!canSubmit || isSubmitting}
                className="px-5 bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Send className="h-4 w-4 mr-2" />
                )}
                {isSubmitting ? "Comparing..." : `Compare ${selectedModels.length} Models`}
              </Button>
            </div>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-zinc-300 mb-3">Select models</label>
          <ModelSelector
            selectedModels={selectedModels}
            onSelectionChange={setSelectedModels}
            maxSelections={4}
          />
        </div>

        {history.length > 0 && (
          <div className="pt-4 border-t border-zinc-800">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400 mb-3">
              Recent Comparisons
            </h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {history.slice(0, 6).map((item) => (
                <Link
                  key={item.id}
                  href={`/compare/${item.id}`}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3.5 hover:border-zinc-700 hover:bg-zinc-900 transition-colors"
                >
                  <p className="text-sm text-zinc-200 font-medium line-clamp-2 mb-2">
                    {item.prompt}
                  </p>
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant="outline" className="text-[10px] border-zinc-700">
                        {item.responses?.length ?? 0} models
                      </Badge>
                      <span className="truncate max-w-[160px]">
                        {item.responses?.map((r) => r.modelName).join(", ")}
                      </span>
                    </div>
                    <span className="flex items-center gap-1 shrink-0">
                      <Clock className="h-3 w-3" />
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
