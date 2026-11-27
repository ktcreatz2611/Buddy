"use client"

import * as React from "react"
import { MemoryCard, type Memory, type MemoryScope } from "@/components/memory/memory-card"
import { AddMemoryDialog } from "@/components/memory/add-memory-dialog"
import { ContextPreview } from "@/components/memory/context-preview"
import { ClearScopeDialog } from "@/components/memory/clear-scope-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Search, Plus, Trash2, BrainCircuit, Loader2, AlertCircle } from "lucide-react"
import { useWorkspace } from "@/components/providers/workspace-provider"

type TabId = "all" | MemoryScope

interface ApiMemoryRow {
  id: string
  key: string
  value: unknown
  scope: MemoryScope
  scopeId: string | null
  source: Memory["source"]
  createdAt: string
  updatedAt: string
}

function mapApiMemory(row: ApiMemoryRow): Memory {
  const stringVal =
    typeof row.value === "string" ? row.value : JSON.stringify(row.value, null, 2)
  return {
    id: row.id,
    key: row.key,
    value: stringVal,
    scope: row.scope,
    scope_id: row.scopeId,
    source: row.source,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }
}

export default function MemoriesPage() {
  const { activeWorkspaceId, activeProjectId, conversations } = useWorkspace()
  const [memories, setMemories] = React.useState<Memory[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [activeTab, setActiveTab] = React.useState<TabId>("all")
  const [searchQuery, setSearchQuery] = React.useState("")

  const [isAddOpen, setIsAddOpen] = React.useState(false)
  const [isClearOpen, setIsClearOpen] = React.useState(false)

  const fetchMemories = React.useCallback(async () => {
    try {
      const res = await fetch("/api/memories?scope=all", { cache: "no-store" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Failed to load memories")
        return
      }
      setError(null)
      const rows = Array.isArray(json.memories) ? (json.memories as ApiMemoryRow[]) : []
      setMemories(rows.map(mapApiMemory))
    } catch {
      setError("Network error loading memories")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await fetchMemories()
    }
    void run()
    return () => {
      active = false
    }
  }, [fetchMemories])

  const filteredMemories = React.useMemo(() => {
    const q = searchQuery.toLowerCase()
    return memories.filter((m) => {
      const matchesScope = activeTab === "all" || m.scope === activeTab
      const matchesSearch =
        m.key.toLowerCase().includes(q) || m.value.toLowerCase().includes(q)
      return matchesScope && matchesSearch
    })
  }, [memories, activeTab, searchQuery])

  const handleUpdate = async (id: string, value: string) => {
    const res = await fetch(`/api/memories/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(json.error || "Failed to update memory")
      return
    }
    if (json.memory) {
      const updated = mapApiMemory(json.memory as ApiMemoryRow)
      setMemories((prev) => prev.map((m) => (m.id === id ? updated : m)))
    }
  }

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/memories/${id}`, { method: "DELETE" })
    if (!res.ok) {
      setError("Failed to delete memory")
      return
    }
    setMemories((prev) => prev.filter((m) => m.id !== id))
  }

  const handleAdd = async (data: {
    key: string
    value: string
    scope: MemoryScope
    scopeId: string | null
  }) => {
    const res = await fetch("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(json.error || "Failed to save memory")
    }
    if (json.memory) {
      const inserted = mapApiMemory(json.memory as ApiMemoryRow)
      setMemories((prev) => [inserted, ...prev.filter((m) => m.id !== inserted.id)])
    }
  }

  const targetClearScope: MemoryScope = activeTab === "all" ? "global" : activeTab

  const resolveScopeIdForClear = (scope: MemoryScope): string | null => {
    if (scope === "global") return null
    if (scope === "workspace") return activeWorkspaceId
    if (scope === "project") return activeProjectId
    return conversations[0]?.id ?? null
  }

  const handleClearScope = async () => {
    const scopeId = resolveScopeIdForClear(targetClearScope)
    if (targetClearScope !== "global" && !scopeId) {
      setError(`No active ${targetClearScope} selected to clear`)
      return
    }
    const res = await fetch("/api/memories/clear", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Confirm-Clear": "true",
      },
      body: JSON.stringify({ scope: targetClearScope, scopeId }),
    })
    if (!res.ok) {
      const json = await res.json().catch(() => ({}))
      setError(json.error || "Failed to clear scope")
      return
    }
    await fetchMemories()
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "all", label: "All" },
    { id: "global", label: "Global" },
    { id: "workspace", label: "Workspace" },
    { id: "project", label: "Project" },
    { id: "conversation", label: "Conversation" },
  ]

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100 p-6 gap-6 overflow-y-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-500/10 rounded-lg border border-indigo-500/20">
            <BrainCircuit className="h-6 w-6 text-indigo-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Memory</h1>
            <p className="text-sm text-zinc-400">
              Manage what Buddy remembers across user, workspace, project, and chat scopes.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsClearOpen(true)}
            className="border-red-900/50 text-red-400 hover:bg-red-950/50 hover:text-red-300"
          >
            <Trash2 className="h-4 w-4 mr-2" /> Clear {targetClearScope}
          </Button>
          <Button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="bg-indigo-600 text-white hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4 mr-2" /> Add Memory
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
        <div className="lg:col-span-2 flex flex-col gap-4 min-h-0">
          <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
            <div className="flex space-x-1 p-1 bg-zinc-900 rounded-lg overflow-x-auto w-full sm:w-auto">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? "bg-zinc-800 text-zinc-100 shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
              <Input
                placeholder="Search key or value..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 h-9 bg-zinc-900 border-zinc-800 text-sm"
              />
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12 text-zinc-400 text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading memories...
            </div>
          ) : filteredMemories.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center border border-dashed border-zinc-800 rounded-xl bg-zinc-900/30">
              <p className="text-zinc-400 text-sm">
                {memories.length === 0
                  ? "No memories saved yet."
                  : "No memories match this scope or search."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredMemories.map((mem) => (
                <MemoryCard
                  key={mem.id}
                  memory={mem}
                  onUpdate={handleUpdate}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-1">
          <ContextPreview />
        </div>
      </div>

      <AddMemoryDialog
        open={isAddOpen}
        onOpenChange={setIsAddOpen}
        onAdd={handleAdd}
        defaultScope={targetClearScope}
      />

      <ClearScopeDialog
        open={isClearOpen}
        onOpenChange={setIsClearOpen}
        scope={targetClearScope}
        count={memories.filter((m) => m.scope === targetClearScope).length}
        onConfirm={handleClearScope}
      />
    </div>
  )
}
