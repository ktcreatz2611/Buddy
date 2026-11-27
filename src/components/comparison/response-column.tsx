"use client"

import { MessageContent } from "@/components/chat/message-content"
import { MetricsBar } from "./metrics-bar"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useComparisonStream } from "@/hooks/use-comparison-stream"
import {
  Square,
  RotateCcw,
  Copy,
  MessageSquare,
  Check,
  Loader2,
  AlertCircle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useState } from "react"

const ACCENT_BORDERS = [
  "border-t-indigo-500",
  "border-t-emerald-500",
  "border-t-amber-500",
  "border-t-sky-500",
  "border-t-rose-500",
  "border-t-violet-500",
]

function getDeterministicBorderClass(label: string): string {
  let hash = 0
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0
  }
  return ACCENT_BORDERS[hash % ACCENT_BORDERS.length]
}

interface ResponseColumnProps {
  comparisonId: string
  responseId: string
  providerId: string
  modelName: string
  onStop?: () => void
  onRetry?: () => void
  onCritique?: () => void
}

export function ResponseColumn({
  comparisonId,
  responseId,
  providerId,
  modelName,
  onStop,
  onRetry,
  onCritique,
}: ResponseColumnProps) {
  const { content, status, error, metrics } = useComparisonStream(comparisonId, responseId)
  const [copied, setCopied] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)

  const borderColor = getDeterministicBorderClass(modelName || providerId)
  const isStreaming = status === "streaming"
  const isComplete = status === "complete"
  const isError = status === "error"
  const isStopped = status === "stopped"

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable
    }
  }

  const handleStop = async () => {
    setActionError(null)
    try {
      const res = await fetch(
        `/api/comparisons/${comparisonId}/responses/${responseId}/stop`,
        { method: "POST" },
      )
      if (!res.ok) {
        setActionError("Failed to stop generation")
        return
      }
      onStop?.()
    } catch {
      setActionError("Failed to stop generation")
    }
  }

  const handleRetry = async () => {
    setActionError(null)
    setRetrying(true)
    try {
      const res = await fetch(
        `/api/comparisons/${comparisonId}/responses/${responseId}/retry`,
        { method: "POST" },
      )
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setActionError(json.error || "Failed to retry generation")
        return
      }
      onRetry?.()
    } catch {
      setActionError("Network error retrying generation")
    } finally {
      setRetrying(false)
    }
  }

  return (
    <div
      className={cn(
        "flex flex-col w-full rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden border-t-2 min-h-[300px]",
        borderColor,
        isStreaming && "ring-1 ring-indigo-500/30 animate-pulse-border",
      )}
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800 bg-zinc-900 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-sm text-zinc-100 truncate">{modelName}</span>
          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 shrink-0">
            {providerId}
          </Badge>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isStreaming && (
            <div className="flex items-center gap-1 text-xs text-indigo-400">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Streaming</span>
            </div>
          )}
          {isComplete && (
            <div className="flex items-center gap-1 text-xs text-emerald-400">
              <Check className="h-3 w-3" />
              <span>Done</span>
            </div>
          )}
          {isStopped && <span className="text-xs text-zinc-400">Stopped</span>}
          {isError && (
            <div className="flex items-center gap-1 text-xs text-red-400">
              <AlertCircle className="h-3 w-3" />
              <span>Error</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 min-h-0">
        {actionError && (
          <div className="mb-3 rounded border border-red-900/60 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-300">
            {actionError}
          </div>
        )}
        {isError && error ? (
          <div className="rounded-lg bg-red-950/30 border border-red-900/50 p-3 text-sm text-red-300">
            <p className="font-medium mb-1">Generation failed</p>
            <p className="text-red-400">{error}</p>
          </div>
        ) : content ? (
          <MessageContent content={content} />
        ) : isStopped ? (
          <p className="text-sm text-zinc-500 italic">Stopped before any output was produced.</p>
        ) : (
          <div className="flex items-center gap-2 text-zinc-500 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Waiting for response...</span>
          </div>
        )}
      </div>

      <MetricsBar
        latencyMs={metrics.latencyMs}
        inputTokens={metrics.inputTokens}
        outputTokens={metrics.outputTokens}
        totalTokens={metrics.totalTokens}
        estimatedCost={metrics.estimatedCost}
        tokensPerSec={metrics.tokensPerSec}
        status={status}
      />

      <div className="flex items-center gap-1 px-2 py-1.5 border-t border-zinc-800">
        {isStreaming && (
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={handleStop}>
            <Square className="h-3 w-3 mr-1" /> Stop
          </Button>
        )}
        {(isError || isComplete || isStopped) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            disabled={retrying}
            onClick={handleRetry}
          >
            {retrying ? (
              <Loader2 className="h-3 w-3 mr-1 animate-spin" />
            ) : (
              <RotateCcw className="h-3 w-3 mr-1" />
            )}
            Retry
          </Button>
        )}
        {content && (
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={handleCopy}>
            {copied ? <Check className="h-3 w-3 mr-1 text-emerald-400" /> : <Copy className="h-3 w-3 mr-1" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        )}
        {isComplete && onCritique && (
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={onCritique}>
            <MessageSquare className="h-3 w-3 mr-1" /> Critique
          </Button>
        )}
      </div>
    </div>
  )
}
