"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Plus, Settings2, Loader2, AlertCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface ModelChoice {
  id: string
  name: string
  providerName: string
}

export function NewResearchDialog({ onCreated }: { onCreated?: () => void }) {
  const router = useRouter()
  const { activeProjectId, activeWorkspaceId } = useWorkspace()
  const [open, setOpen] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [advancedOpen, setAdvancedOpen] = React.useState(false)
  const [question, setQuestion] = React.useState("")
  const [title, setTitle] = React.useState("")
  const [maxTurns, setMaxTurns] = React.useState(12)
  const [timeLimitMinutes, setTimeLimitMinutes] = React.useState(10)
  const [maxTokens, setMaxTokens] = React.useState(100000)
  const [investigatorModelId, setInvestigatorModelId] = React.useState("")
  const [analystModelId, setAnalystModelId] = React.useState("")
  const [models, setModels] = React.useState<ModelChoice[]>([])
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    async function loadModels() {
      try {
        const query = activeWorkspaceId
          ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}`
          : ""
        const res = await fetch(`/api/providers${query}`)
        if (!res.ok) return
        const data = (await res.json()) as Array<{
          name: string
          isEnabled: boolean
          configured: boolean
          models: Array<{ id: string; name: string; isEnabled: boolean }>
        }>
        if (cancelled) return
        const choices: ModelChoice[] = []
        for (const p of data) {
          if (!p.isEnabled || !p.configured) continue
          for (const m of p.models ?? []) {
            if (m.isEnabled) {
              choices.push({ id: m.id, name: m.name, providerName: p.name })
            }
          }
        }
        setModels(choices)
      } catch {
        // non-fatal
      }
    }
    void loadModels()
    return () => {
      cancelled = true
    }
  }, [open, activeWorkspaceId])

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeProjectId || !question.trim() || loading) return
    setLoading(true)
    setError(null)

    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: activeProjectId,
          question: question.trim(),
          title: title.trim() || undefined,
          config: {
            maxTurns: Math.min(50, Math.max(2, Number(maxTurns) || 12)),
            maxTokens: Math.min(1_000_000, Math.max(1000, Number(maxTokens) || 100000)),
            maxWallClockSeconds: Math.min(3600, Math.max(30, (Number(timeLimitMinutes) || 10) * 60)),
            ...(investigatorModelId ? { investigatorModelId } : {}),
            ...(analystModelId ? { analystModelId } : {}),
          },
        }),
      })

      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Failed to start research session")
        return
      }

      setOpen(false)
      setQuestion("")
      setTitle("")
      onCreated?.()
      router.push(`/research/${json.id}`)
    } catch {
      setError("Network error creating research session")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          disabled={!activeProjectId}
          className="bg-indigo-600 hover:bg-indigo-500 text-white gap-2 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          New Research
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px] bg-zinc-950 border-zinc-800 text-zinc-100">
        <form onSubmit={handleStart}>
          <DialogHeader>
            <DialogTitle>Start Research Session</DialogTitle>
            <DialogDescription className="text-zinc-400">
              Provide a complex question or topic. Buddy will run Investigator and Analyst agents to gather evidence and synthesize a report.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid gap-4 py-5">
            <div className="space-y-2">
              <Label htmlFor="research-title">Title (Optional)</Label>
              <Input
                id="research-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Solid-State Battery Commercial Viability"
                className="bg-zinc-900 border-zinc-800"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="question">Research Question / Topic</Label>
              <Textarea
                id="question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. What are the economic and technical implications of transitioning to solid-state batteries in the EV market?"
                className="min-h-[100px] bg-zinc-900 border-zinc-800 resize-none focus-visible:ring-indigo-500"
                required
                minLength={3}
              />
            </div>

            <Collapsible
              open={advancedOpen}
              onOpenChange={setAdvancedOpen}
              className="border border-zinc-800 rounded-lg bg-zinc-900/50"
            >
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full justify-between h-10 px-4 text-sm font-medium hover:bg-zinc-900 hover:text-zinc-200"
                >
                  <span className="flex items-center gap-2">
                    <Settings2 className="h-4 w-4" /> Advanced Configuration
                  </span>
                  <span className="text-xs text-zinc-500">
                    {advancedOpen ? "Hide" : "Show"}
                  </span>
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="px-4 pb-4 pt-2 space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="max-turns" className="text-xs text-zinc-400">
                      Max Turns
                    </Label>
                    <Input
                      id="max-turns"
                      type="number"
                      value={maxTurns}
                      onChange={(e) => setMaxTurns(Number(e.target.value))}
                      min={2}
                      max={50}
                      className="bg-zinc-950 border-zinc-800 h-8"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="time-limit" className="text-xs text-zinc-400">
                      Time Limit (mins)
                    </Label>
                    <Input
                      id="time-limit"
                      type="number"
                      value={timeLimitMinutes}
                      onChange={(e) => setTimeLimitMinutes(Number(e.target.value))}
                      min={1}
                      max={60}
                      className="bg-zinc-950 border-zinc-800 h-8"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="max-tokens" className="text-xs text-zinc-400">
                      Max Tokens
                    </Label>
                    <Input
                      id="max-tokens"
                      type="number"
                      value={maxTokens}
                      onChange={(e) => setMaxTokens(Number(e.target.value))}
                      min={1000}
                      max={1000000}
                      className="bg-zinc-950 border-zinc-800 h-8"
                    />
                  </div>
                </div>

                {models.length > 0 && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="inv-model" className="text-xs text-zinc-400">
                        Investigator Model
                      </Label>
                      <select
                        id="inv-model"
                        value={investigatorModelId}
                        onChange={(e) => setInvestigatorModelId(e.target.value)}
                        className="w-full h-8 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200"
                      >
                        <option value="">Auto-select default</option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.providerName})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ana-model" className="text-xs text-zinc-400">
                        Analyst Model
                      </Label>
                      <select
                        id="ana-model"
                        value={analystModelId}
                        onChange={(e) => setAnalystModelId(e.target.value)}
                        className="w-full h-8 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200"
                      >
                        <option value="">Auto-select default</option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.providerName})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              className="text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading || !question.trim() || !activeProjectId}
              className="bg-indigo-600 hover:bg-indigo-500 text-white min-w-[130px]"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Start Research"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
