"use client"

import * as React from "react"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { ChevronDown, ChevronUp, Cpu, Loader2, AlertCircle } from "lucide-react"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface ContextSection {
  name: string
  tokens: number
  content: string
}

const SECTION_COLORS = [
  "bg-blue-500",
  "bg-purple-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-indigo-500",
  "bg-zinc-300",
]

export function ContextPreview() {
  const { conversations, activeWorkspaceId, activeProjectId } = useWorkspace()
  const [conversationId, setConversationId] = React.useState("")
  const [testMessage, setTestMessage] = React.useState("")
  const [isLoading, setIsLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [results, setResults] = React.useState<{
    sections: ContextSection[]
    totalTokens: number
    maxTokens: number
  } | null>(null)
  const [expandedSection, setExpandedSection] = React.useState<string | null>(null)

  const handlePreview = async () => {
    if (!testMessage.trim() || isLoading) return
    setIsLoading(true)
    setError(null)
    try {
      const modelMaxTokens = 128000
      const res = await fetch("/api/context/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: conversationId || "",
          projectId: activeProjectId ?? undefined,
          workspaceId: activeWorkspaceId ?? undefined,
          userMessage: testMessage.trim(),
          modelMaxTokens,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Failed to assemble context")
        return
      }
      const ctx = json.context
      setResults({
        sections: Array.isArray(ctx?.sections) ? ctx.sections : [],
        totalTokens: Number(ctx?.totalTokens ?? 0),
        maxTokens: modelMaxTokens,
      })
    } catch {
      setError("Network error building context preview")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Card className="bg-zinc-950 border-zinc-800 text-zinc-100 flex flex-col h-full">
      <CardHeader className="p-4 border-b border-zinc-800">
        <CardTitle className="text-lg flex items-center gap-2">
          <Cpu className="h-5 w-5 text-indigo-400" />
          Context Assembly Preview
        </CardTitle>
        <CardDescription className="text-zinc-400">
          Inspect exact system prompt, memories, summaries, RAG chunks, and message tokens.
        </CardDescription>
      </CardHeader>

      <CardContent className="p-4 space-y-4 overflow-auto">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="conv-select">Target Conversation (Optional)</Label>
            <select
              id="conv-select"
              value={conversationId}
              onChange={(e) => setConversationId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100"
            >
              <option value="">None (project / workspace memories only)</option>
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="test-msg">Test Prompt</Label>
            <Textarea
              id="test-msg"
              placeholder="Type a message to simulate token allocation and memory/RAG retrieval..."
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              className="bg-zinc-900 border-zinc-800 text-zinc-100 min-h-[90px] resize-y"
            />
          </div>

          <Button
            type="button"
            onClick={() => void handlePreview()}
            disabled={isLoading || !testMessage.trim()}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Preview Context Build
          </Button>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-md border border-red-900/50 bg-red-950/30 p-3 text-xs text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {results && (
          <div className="space-y-3 pt-2 border-t border-zinc-800">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Estimated Context Budget</span>
              <span className="font-mono text-zinc-200">
                {results.totalTokens.toLocaleString()} / {results.maxTokens.toLocaleString()} tokens
              </span>
            </div>
            <Progress
              value={Math.min(100, (results.totalTokens / results.maxTokens) * 100)}
              className="h-2"
              indicatorClassName="bg-indigo-500"
            />

            <div className="space-y-2 pt-2">
              {results.sections.map((section, idx) => {
                const isOpen = expandedSection === section.name
                const colorClass = SECTION_COLORS[idx % SECTION_COLORS.length]
                return (
                  <div
                    key={section.name}
                    className="rounded-md border border-zinc-800 bg-zinc-900/50 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedSection(isOpen ? null : section.name)}
                      className="w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-zinc-900 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 font-medium text-zinc-200">
                        <span className={`h-2 w-2 rounded-full ${colorClass}`} />
                        {section.name}
                      </span>
                      <span className="flex items-center gap-1.5 text-zinc-400">
                        {section.tokens.toLocaleString()} tok
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>
                    {isOpen && (
                      <pre className="border-t border-zinc-800 bg-zinc-950 p-3 text-[11px] font-mono text-zinc-300 whitespace-pre-wrap max-h-48 overflow-y-auto">
                        {section.content}
                      </pre>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
