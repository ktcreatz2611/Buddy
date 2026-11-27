"use client"

import * as React from "react"
import { useState, useEffect, useCallback } from "react"
import { Card, CardHeader, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Search, Filter, ChevronDown, ChevronRight, Download, Loader2, AlertCircle } from "lucide-react"
import { cn } from "@/lib/utils"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface AuditEvent {
  id: string
  createdAt: string
  action: string
  user: string
  entityType: string | null
  entityId: string | null
  details: Record<string, unknown>
}

function getCategoryStyle(action: string): string {
  if (action.startsWith("credential") || action.startsWith("auth")) {
    return "text-red-400 bg-red-400/10 border-red-400/20"
  }
  if (action.startsWith("budget") || action.startsWith("provider")) {
    return "text-yellow-400 bg-yellow-400/10 border-yellow-400/20"
  }
  return "text-blue-400 bg-blue-400/10 border-blue-400/20"
}

export default function AuditLogPage() {
  const { activeWorkspaceId } = useWorkspace()
  const [events, setEvents] = useState<AuditEvent[]>([])
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState("all")
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchEvents = useCallback(
    async (offset = 0, append = false) => {
      if (!activeWorkspaceId) {
        setEvents([])
        setLoading(false)
        return
      }
      if (append) setLoadingMore(true)
      else setLoading(true)

      setError(null)
      try {
        const params = new URLSearchParams({
          workspaceId: activeWorkspaceId,
          limit: "50",
          offset: String(offset),
        })
        if (filter !== "all") params.set("action", filter)
        if (search.trim()) params.set("q", search.trim())

        const res = await fetch(`/api/audit?${params.toString()}`, { cache: "no-store" })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          setError(json.error || "Failed to load audit events")
          return
        }
        const batch: AuditEvent[] = Array.isArray(json.events) ? json.events : []
        setEvents((prev) => (append ? [...prev, ...batch] : batch))
        setHasMore(Boolean(json.hasMore))
      } catch {
        setError("Network error loading audit log")
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [activeWorkspaceId, filter, search],
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchEvents(0, false)
    }, 200)
    return () => clearTimeout(timer)
  }, [fetchEvents])

  const toggleRow = (id: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleExportCsv = () => {
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`
    const header = ["Timestamp", "Action", "User", "Resource Type", "Resource ID", "Details"].join(",")
    const rows = events.map((e) =>
      [
        e.createdAt,
        e.action,
        e.user,
        e.entityType || "",
        e.entityId || "",
        JSON.stringify(e.details),
      ]
        .map((v) => escapeCsv(String(v)))
        .join(","),
    )
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `buddy-audit-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    URL.revokeObjectURL(url)
    document.body.removeChild(a)
  }

  return (
    <div className="space-y-6 text-zinc-100">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Audit Log</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Track security events, credential changes, budget updates, and exports.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={events.length === 0}
          onClick={handleExportCsv}
          className="bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 w-full sm:w-auto"
        >
          <Download className="mr-2 h-4 w-4" />
          Export CSV
        </Button>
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

      <Card className="bg-zinc-950 border-zinc-800">
        <CardHeader className="border-b border-zinc-800 pb-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <Input
                placeholder="Search by action or entity..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-zinc-900 border-zinc-800 pl-9 focus-visible:ring-indigo-500 text-sm"
              />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 w-full sm:w-auto"
                >
                  <Filter className="mr-2 h-4 w-4" />
                  {filter === "all" ? "All Actions" : `${filter}.*`}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="bg-zinc-900 border-zinc-800 text-zinc-200">
                <DropdownMenuItem onClick={() => setFilter("all")} className="cursor-pointer">
                  All Actions
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setFilter("credential")} className="cursor-pointer">
                  Credentials (credential.*)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setFilter("memory")} className="cursor-pointer">
                  Memory (memory.*)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setFilter("export")} className="cursor-pointer">
                  Exports (export.*)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setFilter("budget")} className="cursor-pointer">
                  Budget (budget.*)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-zinc-400 text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading audit log...
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-zinc-900/50">
                <TableRow className="border-zinc-800 hover:bg-transparent">
                  <TableHead className="w-8" />
                  <TableHead className="text-zinc-400">Timestamp</TableHead>
                  <TableHead className="text-zinc-400">Action</TableHead>
                  <TableHead className="text-zinc-400">User</TableHead>
                  <TableHead className="text-zinc-400">Resource</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.length === 0 ? (
                  <TableRow className="border-zinc-800">
                    <TableCell colSpan={5} className="h-24 text-center text-zinc-500">
                      No audit events found matching your filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  events.map((event) => {
                    const expanded = expandedRows.has(event.id)
                    const resourceLabel = event.entityType
                      ? `${event.entityType}${event.entityId ? ` (${event.entityId.slice(0, 8)})` : ""}`
                      : "—"
                    return (
                      <React.Fragment key={event.id}>
                        <TableRow
                          className="border-zinc-800 hover:bg-zinc-900/50 cursor-pointer"
                          onClick={() => toggleRow(event.id)}
                        >
                          <TableCell className="p-2 pl-4">
                            {expanded ? (
                              <ChevronDown className="h-4 w-4 text-zinc-500" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-zinc-500" />
                            )}
                          </TableCell>
                          <TableCell className="text-zinc-400 text-sm whitespace-nowrap">
                            {new Date(event.createdAt).toLocaleString()}
                          </TableCell>
                          <TableCell>
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold",
                                getCategoryStyle(event.action),
                              )}
                            >
                              {event.action}
                            </span>
                          </TableCell>
                          <TableCell className="text-zinc-300 text-sm">{event.user}</TableCell>
                          <TableCell className="text-zinc-300 text-sm font-medium">
                            {resourceLabel}
                          </TableCell>
                        </TableRow>
                        {expanded && (
                          <TableRow className="border-zinc-800 bg-zinc-900/20 hover:bg-zinc-900/20">
                            <TableCell colSpan={5} className="p-0">
                              <div className="p-4 pl-12 border-l-2 border-indigo-500 ml-2">
                                <pre className="text-xs text-zinc-300 bg-zinc-950 p-4 rounded-md border border-zinc-800 overflow-x-auto font-mono">
                                  {JSON.stringify(event.details, null, 2)}
                                </pre>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    )
                  })
                )}
              </TableBody>
            </Table>
          )}

          {hasMore && (
            <div className="p-4 border-t border-zinc-800 flex justify-center">
              <Button
                type="button"
                variant="ghost"
                disabled={loadingMore}
                onClick={() => void fetchEvents(events.length, true)}
                className="text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
              >
                {loadingMore && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Load More Events
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
