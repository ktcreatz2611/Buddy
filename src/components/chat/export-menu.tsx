"use client"

import * as React from "react"
import { Download, FileJson, FileText, FileCode, Loader2, AlertCircle } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"

interface ExportMenuProps {
  conversationId: string
  type?: "conversation" | "research"
}

export function ExportMenu({ conversationId, type = "conversation" }: ExportMenuProps) {
  const [exporting, setExporting] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const handleExport = async (format: "markdown" | "json" | "html") => {
    setError(null)
    try {
      setExporting(format)
      const endpoint =
        type === "conversation" ? "/api/export/conversation" : "/api/export/research"
      const payload =
        type === "conversation"
          ? { conversationId, format }
          : { sessionId: conversationId, format }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || "Export failed")
      }

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      const safeId = conversationId.replace(/[^a-zA-Z0-9_-]/g, "")
      const ext = format === "markdown" ? "md" : format
      a.href = url
      a.download = `${type}-${safeId}.${ext}`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export")
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error && (
        <span className="text-xs text-red-400 flex items-center gap-1" role="alert">
          <AlertCircle className="h-3.5 w-3.5" />
          {error}
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Export"
            className="text-zinc-400 hover:text-zinc-100"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="bg-zinc-900 border-zinc-800 text-zinc-100">
          <DropdownMenuItem
            onClick={() => void handleExport("markdown")}
            disabled={Boolean(exporting)}
            className="focus:bg-zinc-800 focus:text-zinc-100 cursor-pointer"
          >
            {exporting === "markdown" ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <FileText className="w-4 h-4 mr-2" />
            )}
            Export as Markdown
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void handleExport("json")}
            disabled={Boolean(exporting)}
            className="focus:bg-zinc-800 focus:text-zinc-100 cursor-pointer"
          >
            {exporting === "json" ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <FileJson className="w-4 h-4 mr-2" />
            )}
            Export as JSON
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void handleExport("html")}
            disabled={Boolean(exporting)}
            className="focus:bg-zinc-800 focus:text-zinc-100 cursor-pointer"
          >
            {exporting === "html" ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <FileCode className="w-4 h-4 mr-2" />
            )}
            Export as HTML
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
