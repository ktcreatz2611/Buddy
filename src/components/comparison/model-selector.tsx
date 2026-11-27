"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Check, Loader2, AlertCircle } from "lucide-react"
import { cn } from "@/lib/utils"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface Model {
  id: string
  modelId: string
  name: string
  isEnabled?: boolean
  maxContextTokens: number | null
  maxOutputTokens: number | null
  inputPricePerMToken: string | null
  outputPricePerMToken: string | null
  providerId: string
}

interface Provider {
  id: string
  name: string
  type: string
  isEnabled: boolean
  models: Model[]
  configured: boolean
}

export interface SelectedComparisonModel {
  providerId: string
  providerType: string
  modelId: string
  modelKey: string
  modelName: string
}

interface ModelSelectorProps {
  selectedModels: SelectedComparisonModel[]
  onSelectionChange: (models: SelectedComparisonModel[]) => void
  maxSelections?: number
}

export function ModelSelector({
  selectedModels,
  onSelectionChange,
  maxSelections = 4,
}: ModelSelectorProps) {
  const { activeWorkspaceId } = useWorkspace()
  const [providers, setProviders] = useState<Provider[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function fetchProviders() {
      setLoading(true)
      setError(null)
      try {
        const query = activeWorkspaceId
          ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}`
          : ""
        const res = await fetch(`/api/providers${query}`, { cache: "no-store" })
        if (!res.ok) {
          if (!cancelled) setError("Failed to load available models")
          return
        }
        const data = await res.json()
        if (!cancelled) {
          const list: Provider[] = Array.isArray(data) ? data : data.data || []
          setProviders(list.filter((p) => p.isEnabled))
        }
      } catch {
        if (!cancelled) setError("Network error loading models")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void fetchProviders()
    return () => {
      cancelled = true
    }
  }, [activeWorkspaceId])

  const isSelected = (providerId: string, modelId: string) =>
    selectedModels.some((m) => m.providerId === providerId && m.modelId === modelId)

  const toggleModel = (provider: Provider, model: Model) => {
    if (!provider.configured) return
    const existing = selectedModels.find(
      (m) => m.providerId === provider.id && m.modelId === model.id,
    )
    if (existing) {
      onSelectionChange(selectedModels.filter((m) => m !== existing))
    } else if (selectedModels.length < maxSelections) {
      onSelectionChange([
        ...selectedModels,
        {
          providerId: provider.id,
          providerType: provider.type,
          modelId: model.id,
          modelKey: model.modelId,
          modelName: model.name,
        },
      ])
    }
  }

  const formatPrice = (price: string | null) => {
    if (!price) return "—"
    const n = parseFloat(price)
    if (!Number.isFinite(n)) return "—"
    if (n === 0) return "Free"
    if (n < 1) return `$${n.toFixed(3)}/MTok`
    return `$${n.toFixed(2)}/MTok`
  }

  const formatContext = (tokens: number | null) => {
    if (!tokens) return "—"
    if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(0)}M`
    return `${(tokens / 1000).toFixed(0)}K`
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading configured providers...
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-red-900/50 bg-red-950/30 p-3 text-sm text-red-300">
        <AlertCircle className="h-4 w-4 shrink-0" />
        {error}
      </div>
    )
  }

  if (providers.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-900/40 p-6 text-center text-sm text-zinc-400">
        No enabled providers found.{" "}
        <Link href="/settings/providers" className="text-indigo-400 hover:underline">
          Configure providers
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-zinc-400">Select 2–{maxSelections} models to compare</p>
        <Badge variant="outline">
          {selectedModels.length}/{maxSelections} selected
        </Badge>
      </div>

      {providers.map((provider) => {
        const enabledModels = (provider.models || []).filter((m) => m.isEnabled !== false)
        if (enabledModels.length === 0) return null

        return (
          <div key={provider.id} className="space-y-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-medium text-zinc-300">{provider.name}</h3>
              {!provider.configured && (
                <Link href={`/settings/providers/${provider.id}`}>
                  <Badge
                    variant="outline"
                    className="text-[10px] text-amber-400 border-amber-600 hover:bg-amber-900/20 cursor-pointer transition-colors"
                  >
                    No API key
                  </Badge>
                </Link>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {enabledModels.map((model) => {
                const selected = isSelected(provider.id, model.id)
                const disabled =
                  !provider.configured || (!selected && selectedModels.length >= maxSelections)

                return (
                  <button
                    key={model.id}
                    type="button"
                    disabled={disabled && !selected}
                    onClick={() => toggleModel(provider, model)}
                    className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl disabled:cursor-not-allowed"
                  >
                    <Card
                      className={cn(
                        "p-3 transition-all border h-full",
                        selected
                          ? "border-indigo-500 bg-zinc-800/80 ring-1 ring-indigo-500/40"
                          : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700",
                        disabled && !selected && "opacity-40",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-zinc-100 truncate">{model.name}</p>
                          <p className="text-xs text-zinc-500 mt-0.5 truncate">{model.modelId}</p>
                        </div>
                        {selected && (
                          <div className="h-5 w-5 rounded-full bg-indigo-500 flex items-center justify-center shrink-0">
                            <Check className="h-3 w-3 text-white" />
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 mt-2 text-[10px] text-zinc-500">
                        <span>{formatContext(model.maxContextTokens)} ctx</span>
                        <span>In: {formatPrice(model.inputPricePerMToken)}</span>
                        <span>Out: {formatPrice(model.outputPricePerMToken)}</span>
                      </div>
                    </Card>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
