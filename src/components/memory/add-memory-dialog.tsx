"use client"

import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { AlertTriangle, AlertCircle, Loader2 } from "lucide-react"
import { MemoryScope } from "./memory-card"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface AddMemoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (data: {
    key: string
    value: string
    scope: MemoryScope
    scopeId: string | null
  }) => Promise<void>
  defaultScope?: MemoryScope
}

export function AddMemoryDialog({
  open,
  onOpenChange,
  onAdd,
  defaultScope = "global",
}: AddMemoryDialogProps) {
  const { workspaces, projects, conversations, activeWorkspaceId, activeProjectId } = useWorkspace()
  const [key, setKey] = React.useState("")
  const [value, setValue] = React.useState("")
  const [scope, setScope] = React.useState<MemoryScope>(defaultScope)
  const [customScopeId, setCustomScopeId] = React.useState("")
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setKey("")
      setValue("")
      setScope(defaultScope)
      setCustomScopeId("")
      setError(null)
    }
    onOpenChange(nextOpen)
  }

  const effectiveScopeId = React.useMemo(() => {
    if (scope === "global") return ""
    if (scope === "workspace") {
      return workspaces.some((w) => w.id === customScopeId)
        ? customScopeId
        : activeWorkspaceId || workspaces[0]?.id || ""
    }
    if (scope === "project") {
      return projects.some((p) => p.id === customScopeId)
        ? customScopeId
        : activeProjectId || projects[0]?.id || ""
    }
    return conversations.some((c) => c.id === customScopeId)
      ? customScopeId
      : conversations[0]?.id || ""
  }, [scope, customScopeId, activeWorkspaceId, activeProjectId, workspaces, projects, conversations])

  const looksLikeSecret =
    /key|secret|token|password|auth|credential/i.test(key) ||
    /ey[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/.test(value) ||
    /sk-[a-zA-Z0-9_-]{12,}/.test(value)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!key.trim() || !value.trim()) return
    if (scope !== "global" && !effectiveScopeId) {
      setError(`Please select a ${scope}`)
      return
    }

    setError(null)
    try {
      setIsSubmitting(true)
      await onAdd({
        key: key.trim(),
        value: value.trim(),
        scope,
        scopeId: scope === "global" ? null : effectiveScopeId,
      })
      handleOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save memory")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px] bg-zinc-950 border-zinc-800 text-zinc-100">
        <DialogHeader>
          <DialogTitle>Add New Memory</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Store preferences and facts that Buddy can inject into future conversations.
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

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="scope">Scope</Label>
              <Select
                value={scope}
                onValueChange={(v) => {
                  setScope(v as MemoryScope)
                  setCustomScopeId("")
                }}
              >
                <SelectTrigger id="scope" className="bg-zinc-900 border-zinc-800">
                  <SelectValue placeholder="Select scope" />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-zinc-800 text-zinc-100">
                  <SelectItem value="global">Global (User)</SelectItem>
                  <SelectItem value="workspace">Workspace</SelectItem>
                  <SelectItem value="project">Project</SelectItem>
                  <SelectItem value="conversation">Conversation</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {scope !== "global" && (
              <div className="space-y-2">
                <Label htmlFor="scopeTarget">Target {scope}</Label>
                <select
                  id="scopeTarget"
                  value={effectiveScopeId}
                  onChange={(e) => setCustomScopeId(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                >
                  {scope === "workspace" &&
                    workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  {scope === "project" &&
                    projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  {scope === "conversation" &&
                    conversations.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="mem-key">Key</Label>
            <Input
              id="mem-key"
              placeholder="e.g. coding_style or preferred_language"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="bg-zinc-900 border-zinc-800 text-zinc-100"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="mem-value">Value</Label>
            <Textarea
              id="mem-value"
              placeholder="e.g. Prefer strict TypeScript with Zod validation"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={3}
              className="bg-zinc-900 border-zinc-800 text-zinc-100"
              required
            />
          </div>

          {looksLikeSecret && (
            <div className="flex items-start gap-2 rounded-md border border-amber-800/60 bg-amber-950/30 p-2.5 text-xs text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                This looks like an API key or secret. Secrets are blocked from being stored in memory — use Provider Settings instead.
              </span>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !key.trim() || !value.trim()}
              className="bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Memory
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
