"use client"

import * as React from "react"
import { Play, Clock, AlertCircle, CheckCircle2, Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface ToolTesterProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tool: {
    id: string
    name: string
    description: string
    schema: Record<string, string | number>
  }
}

export function ToolTester({ open, onOpenChange, tool }: ToolTesterProps) {
  const { activeProjectId, activeWorkspaceId } = useWorkspace()
  const [input, setInput] = React.useState(() => {
    const initialSchema =
      tool.name === "file_search" && activeProjectId
        ? { ...tool.schema, projectId: activeProjectId }
        : tool.schema
    return JSON.stringify(initialSchema, null, 2)
  })
  const [loading, setLoading] = React.useState(false)
  const [result, setResult] = React.useState<{
    success: boolean
    data: unknown
    time: number
  } | null>(null)

  const handleExecute = async () => {
    setLoading(true)
    try {
      let parsedInput: unknown
      try {
        parsedInput = JSON.parse(input)
      } catch {
        setResult({
          success: false,
          data: { error: "Invalid JSON payload" },
          time: 0,
        })
        return
      }

      const res = await fetch("/api/tools/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tool: tool.name,
          input: parsedInput,
          projectId: activeProjectId ?? undefined,
          workspaceId: activeWorkspaceId ?? undefined,
        }),
      })

      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setResult({
          success: false,
          data: json.error || "Tool execution failed",
          time: 0,
        })
        return
      }

      setResult({
        success: Boolean(json.success),
        data: json.success ? json.data : json.error || "Execution failed",
        time: Number(json.executionTimeMs ?? 0),
      })
    } catch (err) {
      setResult({
        success: false,
        data: err instanceof Error ? err.message : "Network error executing tool",
        time: 0,
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl bg-zinc-950 border-zinc-800 text-zinc-100">
        <DialogHeader>
          <DialogTitle>Test: {tool.name}</DialogTitle>
          <DialogDescription className="text-zinc-400">{tool.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 my-2">
          <div className="space-y-2">
            <Label className="text-zinc-300">Input JSON</Label>
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="font-mono text-sm h-32 bg-zinc-900 border-zinc-700 focus-visible:ring-indigo-500"
              placeholder="{}"
            />
          </div>

          <Button
            type="button"
            onClick={() => void handleExecute()}
            disabled={loading}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Executing...
              </>
            ) : (
              <>
                <Play className="w-4 h-4 mr-2" />
                Execute Tool
              </>
            )}
          </Button>

          {result && (
            <div
              className={cn(
                "p-4 rounded-md border",
                result.success
                  ? "bg-emerald-950/20 border-emerald-900/50"
                  : "bg-red-950/20 border-red-900/50",
              )}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-xs font-medium">
                  {result.success ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      <span className="text-emerald-400">Success</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-red-500" />
                      <span className="text-red-400">Error</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1 text-xs text-zinc-400">
                  <Clock className="w-3 h-3" />
                  <span>{result.time}ms</span>
                </div>
              </div>
              <ScrollArea className="max-h-56">
                <pre className="text-xs font-mono text-zinc-200 whitespace-pre-wrap break-all">
                  {typeof result.data === "string"
                    ? result.data
                    : JSON.stringify(result.data, null, 2)}
                </pre>
              </ScrollArea>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
