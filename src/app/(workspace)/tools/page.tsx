"use client"

import * as React from "react"
import { ToolCard, type PermissionScope } from "@/components/tools/tool-card"
import { Loader2, AlertCircle } from "lucide-react"

interface ApiToolItem {
  id: string
  name: string
  description: string
  permissionScope: PermissionScope
  status: "active" | "inactive" | "error"
  schema: Record<string, string>
}

export default function ToolsPage() {
  const [tools, setTools] = React.useState<ApiToolItem[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const res = await fetch("/api/tools", { cache: "no-store" })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          if (!cancelled) setError(json.error || "Failed to load tools")
          return
        }
        if (!cancelled) {
          setTools(Array.isArray(json.tools) ? json.tools : [])
        }
      } catch {
        if (!cancelled) setError("Network error loading tools")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="flex-1 overflow-auto bg-zinc-950 p-6">
      <div className="max-w-6xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100">Tools</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Inspect permission scopes and test built-in AI tools available in this workspace.
          </p>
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
            Loading tool registry...
          </div>
        ) : tools.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center border border-dashed border-zinc-800 rounded-xl bg-zinc-900/50">
            <h3 className="text-lg font-medium text-zinc-200 mb-1">No tools configured</h3>
            <p className="text-zinc-500 mb-4 max-w-sm text-sm">
              You haven&apos;t registered any tools in your workspace yet.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {tools.map((tool) => (
              <ToolCard key={tool.id} tool={tool} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
