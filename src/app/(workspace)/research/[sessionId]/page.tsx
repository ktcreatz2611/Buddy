"use client"

import * as React from "react"
import Link from "next/link"
import { use } from "react"
import { ArrowLeft, FileText, FlaskConical, AlertCircle, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { TurnCard } from "@/components/research/turn-card"
import { ClaimCard } from "@/components/research/claim-card"
import { QuestionList } from "@/components/research/question-list"
import { useResearchStream } from "@/hooks/use-research-stream"

interface PageProps {
  params: Promise<{ sessionId: string }>
}

export default function ResearchSessionPage({ params }: PageProps) {
  const { sessionId } = use(params)
  const {
    title,
    question,
    turns,
    claims,
    questions,
    status,
    turnCount,
    maxTurns,
    totalTokensUsed,
    maxTokens,
    error,
    setStatus,
  } = useResearchStream(sessionId)

  const [activeTab, setActiveTab] = React.useState("transcript")
  const [cancelling, setCancelling] = React.useState(false)
  const viewportRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (viewportRef.current) {
      viewportRef.current.scrollTop = viewportRef.current.scrollHeight
    }
  }, [turns.length])

  const isComplete = status === "complete"
  const isRunning =
    status === "planning" ||
    status === "investigating" ||
    status === "analyzing" ||
    status === "synthesizing"

  const handleCancel = async () => {
    if (cancelling) return
    setCancelling(true)
    try {
      const res = await fetch(`/api/research/${sessionId}`, { method: "DELETE" })
      if (res.ok) {
        setStatus("cancelled")
      }
    } finally {
      setCancelling(false)
    }
  }

  const turnPercent = Math.min(100, Math.round((turnCount / Math.max(1, maxTurns)) * 100))
  const tokenPercent = Math.min(
    100,
    Math.round((totalTokensUsed / Math.max(1, maxTokens)) * 100),
  )

  return (
    <div className="flex flex-col h-full bg-zinc-950">
      <header className="flex items-center justify-between h-14 px-4 border-b border-zinc-800 bg-zinc-950/80 backdrop-blur shrink-0 gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            asChild
            className="h-8 w-8 text-zinc-400 hover:text-zinc-100 shrink-0"
          >
            <Link href="/research" aria-label="Back to Research">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="h-4 w-[1px] bg-zinc-800 shrink-0" />
          <h1 className="font-medium text-sm text-zinc-100 truncate" title={question}>
            {title}
          </h1>
          <Badge
            variant="outline"
            className={
              status === "complete"
                ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                : isRunning
                  ? "border-blue-500/30 text-blue-400 bg-blue-500/10"
                  : "border-red-500/30 text-red-400 bg-red-500/10"
            }
          >
            {isRunning && (
              <span className="mr-1.5 flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500" />
              </span>
            )}
            {status}
          </Badge>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isRunning && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cancelling}
              onClick={() => void handleCancel()}
              className="h-8 border-red-900/50 text-red-400 hover:bg-red-950 hover:text-red-300"
            >
              {cancelling ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
              Cancel
            </Button>
          )}
          {isComplete && (
            <Button
              size="sm"
              asChild
              className="h-8 bg-indigo-600 hover:bg-indigo-500 text-white gap-2"
            >
              <Link href={`/research/${sessionId}/report`}>
                <FileText className="h-4 w-4" />
                View Report
              </Link>
            </Button>
          )}
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-2 flex items-center gap-2 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300 shrink-0"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-hidden flex flex-col md:flex-row">
        <div className="md:hidden border-b border-zinc-800 shrink-0">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="w-full h-11 bg-transparent rounded-none p-0 border-none justify-start">
              <TabsTrigger
                value="transcript"
                className="flex-1 rounded-none data-[state=active]:bg-zinc-900 data-[state=active]:border-b-2 data-[state=active]:border-indigo-500 h-full"
              >
                Live Transcript
              </TabsTrigger>
              <TabsTrigger
                value="state"
                className="flex-1 rounded-none data-[state=active]:bg-zinc-900 data-[state=active]:border-b-2 data-[state=active]:border-indigo-500 h-full"
              >
                Research State
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Left Column: Transcript */}
        <div
          className={`flex-1 flex-col min-h-0 overflow-hidden md:flex border-r border-zinc-800 ${
            activeTab === "transcript" ? "flex" : "hidden md:flex"
          }`}
        >
          <div className="bg-zinc-900/30 border-b border-zinc-800 px-4 py-2 flex items-center justify-between text-xs text-zinc-500 shrink-0">
            <span className="font-medium text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
              <FlaskConical className="h-3 w-3" /> Live Transcript
            </span>
            <span>{turns.length} turns recorded</span>
          </div>

          <ScrollArea viewportRef={viewportRef} className="flex-1 min-h-0 bg-zinc-950/50 p-4">
            <div className="space-y-4 max-w-3xl mx-auto pb-8">
              {turns.length === 0 ? (
                <div className="text-center py-12 text-zinc-500 flex flex-col items-center">
                  <AlertCircle className="h-8 w-8 mb-3 opacity-25" />
                  <p className="text-sm">
                    {isRunning
                      ? "Initializing research agents..."
                      : "No agent turns recorded."}
                  </p>
                </div>
              ) : (
                turns.map((turn, i) => <TurnCard key={turn.id || i} turn={turn} />)
              )}
              {isRunning && (
                <div className="flex items-center gap-3 text-zinc-400 text-sm py-4">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  Agents are researching...
                </div>
              )}
            </div>
          </ScrollArea>
        </div>

        {/* Right Column: State Panel */}
        <div
          className={`w-full md:w-[400px] lg:w-[460px] flex-col min-h-0 overflow-hidden bg-zinc-950 ${
            activeTab === "state" ? "flex" : "hidden md:flex"
          }`}
        >
          <div className="bg-zinc-900/30 border-b border-zinc-800 px-4 py-2 shrink-0">
            <span className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
              Research State
            </span>
          </div>

          <ScrollArea className="flex-1 min-h-0 p-4">
            <div className="space-y-8 pb-8">
              <section>
                <h3 className="text-sm font-semibold text-zinc-200 mb-3 flex items-center gap-2">
                  <span className="bg-zinc-800 px-1.5 py-0.5 rounded text-xs text-zinc-400">
                    {questions.length}
                  </span>
                  Questions
                </h3>
                <QuestionList questions={questions} />
              </section>

              <section>
                <h3 className="text-sm font-semibold text-zinc-200 mb-3 flex items-center gap-2">
                  <span className="bg-zinc-800 px-1.5 py-0.5 rounded text-xs text-zinc-400">
                    {claims.length}
                  </span>
                  Key Claims
                </h3>
                {claims.length === 0 ? (
                  <p className="text-sm text-zinc-500 italic">No claims established yet.</p>
                ) : (
                  <div className="space-y-3">
                    {claims.map((claim, i) => (
                      <ClaimCard key={claim.id || i} claim={claim} />
                    ))}
                  </div>
                )}
              </section>
            </div>
          </ScrollArea>
        </div>
      </div>

      {/* Bottom Progress Bar */}
      <div className="h-12 border-t border-zinc-800 bg-zinc-900/50 px-4 flex items-center justify-between gap-6 shrink-0 text-xs">
        <div className="flex-1 max-w-xs flex items-center gap-3">
          <span className="text-zinc-400 whitespace-nowrap tabular-nums">
            Turns ({turnCount}/{maxTurns})
          </span>
          <Progress value={turnPercent} className="h-1.5" indicatorClassName="bg-indigo-500" />
        </div>
        <div className="flex-1 max-w-xs flex items-center gap-3 justify-end">
          <span className="text-zinc-400 whitespace-nowrap tabular-nums">
            Tokens ({totalTokensUsed.toLocaleString()}/{maxTokens.toLocaleString()})
          </span>
          <Progress value={tokenPercent} className="h-1.5" indicatorClassName="bg-emerald-500" />
        </div>
      </div>
    </div>
  )
}
