"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Plus, Loader2, AlertCircle } from "lucide-react"
import { ProviderCard, ProviderData } from "@/components/settings/provider-card"
import { Button } from "@/components/ui/button"
import { AddProviderDialog } from "@/components/settings/add-provider-dialog"
import { useWorkspace } from "@/components/providers/workspace-provider"

export default function ProvidersPage() {
  const router = useRouter()
  const { activeWorkspaceId } = useWorkspace()
  const [providers, setProviders] = React.useState<ProviderData[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const loadProviders = React.useCallback(async () => {
    try {
      const query = activeWorkspaceId
        ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}`
        : ""
      const res = await fetch(`/api/providers${query}`, { cache: "no-store" })
      const data = await res.json().catch(() => ([]))
      if (!res.ok) {
        setError(data.error || "Failed to fetch providers")
        return
      }
      setError(null)
      if (Array.isArray(data)) {
        setProviders(
          data.map((p: Record<string, unknown>) => ({
            id: String(p.id),
            name: String(p.name),
            type: String(p.type),
            enabled: Boolean(p.isEnabled ?? true),
            configured: Boolean(p.configured ?? false),
            modelCount: Number(p.modelsCount ?? 0),
            health: p.configured ? ("unknown" as const) : ("unhealthy" as const),
          })),
        )
      }
    } catch {
      setError("Network error loading providers")
    } finally {
      setLoading(false)
    }
  }, [activeWorkspaceId])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await loadProviders()
    }
    void run()
    return () => {
      active = false
    }
  }, [loadProviders])

  const handleProviderClick = (id: string) => {
    router.push(`/settings/providers/${id}`)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50">Provider Management</h1>
          <p className="text-zinc-400 text-sm mt-1">
            Manage AI model providers, encrypted workspace API keys, and active models.
          </p>
        </div>
        <AddProviderDialog onCreated={() => void loadProviders()}>
          <Button className="gap-2 bg-indigo-600 text-white hover:bg-indigo-500">
            <Plus className="h-4 w-4" />
            Add Provider
          </Button>
        </AddProviderDialog>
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

      {loading ? (
        <div className="flex items-center justify-center py-12 text-zinc-400 text-sm gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading providers...
        </div>
      ) : providers.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-zinc-800 rounded-lg">
          <p className="text-zinc-400">No providers configured yet.</p>
          <AddProviderDialog onCreated={() => void loadProviders()}>
            <Button variant="outline" className="mt-4 gap-2 border-zinc-800 text-zinc-300">
              <Plus className="h-4 w-4" />
              Add your first provider
            </Button>
          </AddProviderDialog>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {providers.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              onClick={handleProviderClick}
            />
          ))}
        </div>
      )}
    </div>
  )
}
