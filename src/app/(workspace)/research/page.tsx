"use client"

import * as React from "react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Clock, FlaskConical, Loader2, AlertCircle, FileText } from "lucide-react"
import { NewResearchDialog } from "@/components/research/new-research-dialog"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface ResearchSessionSummary {
  id: string
  title?: string | null
  question: string
  status: string
  turnCount?: number | null
  totalTokensUsed?: number | null
  createdAt: string
}

export default function ResearchPage() {
  const { activeProjectId } = useWorkspace()
  const [sessions, setSessions] = React.useState<ResearchSessionSummary[]>([])
  const [loadedProjectId, setLoadedProjectId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const loadSessions = React.useCallback(async () => {
    if (!activeProjectId) {
      setSessions([])
      return
    }
    try {
      const res = await fetch(`/api/research?projectId=${encodeURIComponent(activeProjectId)}`, {
        cache: "no-store",
      })
      const json = await res.json().catch(() => ([]))
      if (!res.ok) {
        setError(json.error || "Failed to load research sessions")
        setLoadedProjectId(activeProjectId)
        return
      }
      setError(null)
      setSessions(Array.isArray(json) ? json : [])
      setLoadedProjectId(activeProjectId)
    } catch {
      setError("Network error loading research sessions")
      setLoadedProjectId(activeProjectId)
    }
  }, [activeProjectId])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await loadSessions()
    }
    void run()
    return () => {
      active = false
    }
  }, [loadSessions])

  const loading = Boolean(activeProjectId) && loadedProjectId !== activeProjectId

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100 p-6 md:p-8 max-w-5xl mx-auto w-full overflow-y-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight mb-1">Research</h1>
          <p className="text-zinc-400 text-sm">
            Deep dive into complex topics with autonomous Investigator &amp; Analyst agents.
          </p>
        </div>
        <NewResearchDialog onCreated={() => void loadSessions()} />
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12 text-zinc-400 text-sm gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading research sessions...
        </div>
      ) : (
        <div className="grid gap-4">
          {sessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center border border-dashed border-zinc-800 rounded-xl bg-zinc-900/40">
              <div className="h-12 w-12 rounded-full bg-zinc-800 flex items-center justify-center mb-4">
                <FlaskConical className="h-6 w-6 text-zinc-400" />
              </div>
              <h3 className="text-lg font-medium mb-1">Start your first research session</h3>
              <p className="text-zinc-500 text-sm mb-4 max-w-sm">
                Ask a complex question and let Buddy&apos;s agents search, cross-check claims, and synthesize a structured report.
              </p>
              <NewResearchDialog onCreated={() => void loadSessions()} />
            </div>
          ) : (
            sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-col md:flex-row md:items-center gap-4 p-5 rounded-xl border border-zinc-800 bg-zinc-900/50 hover:bg-zinc-900 transition-colors group"
              >
                <Link href={`/research/${session.id}`} className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <Badge
                      variant="outline"
                      className={
                        session.status === "complete"
                          ? "border-emerald-500/30 text-emerald-400"
                          : session.status === "error" || session.status === "cancelled"
                            ? "border-red-500/30 text-red-400"
                            : "border-blue-500/30 text-blue-400"
                      }
                    >
                      {session.status.charAt(0).toUpperCase() + session.status.slice(1)}
                    </Badge>
                    <span className="text-xs text-zinc-500 flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {new Date(session.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <h3 className="text-base font-medium text-zinc-100 truncate group-hover:text-indigo-400 transition-colors">
                    {session.title || session.question}
                  </h3>
                  {session.title && session.title !== session.question && (
                    <p className="text-xs text-zinc-500 truncate mt-1">{session.question}</p>
                  )}
                </Link>

                <div className="flex items-center gap-4 text-sm text-zinc-400 shrink-0">
                  <div className="flex flex-col items-end">
                    <span className="text-zinc-300 font-medium">
                      {session.turnCount ?? 0} turns
                    </span>
                    <span className="text-xs">
                      {(session.totalTokensUsed ?? 0).toLocaleString()} tokens
                    </span>
                  </div>
                  {session.status === "complete" && (
                    <Button asChild size="sm" variant="outline" className="border-zinc-700">
                      <Link href={`/research/${session.id}/report`}>
                        <FileText className="h-3.5 w-3.5 mr-1.5" />
                        Report
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
