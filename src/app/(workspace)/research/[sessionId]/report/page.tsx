"use client"

import * as React from "react"
import Link from "next/link"
import { use } from "react"
import {
  ArrowLeft,
  Copy,
  Check,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Loader2,
  AlertCircle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { ExportMenu } from "@/components/chat/export-menu"
import type { ResearchReport } from "@/lib/research/report-generator"

interface PageProps {
  params: Promise<{ sessionId: string }>
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    return u.protocol === "http:" || u.protocol === "https:"
  } catch {
    return false
  }
}

function buildReportMarkdown(report: ResearchReport): string {
  const lines = [
    `# ${report.title}`,
    "",
    `Generated: ${new Date(report.generatedAt).toLocaleString()} · Turns: ${report.methodology.turns} · Tokens: ${report.totalTokensUsed.toLocaleString()}`,
    "",
    "## Executive Summary",
    report.executiveSummary,
    "",
    "## Key Findings",
    ...report.keyFindings.map(
      (f) => `- **[${f.status.toUpperCase()} · ${f.confidence}]** ${f.finding} (${f.evidenceCount} evidence)`,
    ),
    "",
    "## Analysis",
    report.analysis,
    "",
    "## Conclusion",
    report.conclusion,
  ]
  if (report.sources.length > 0) {
    lines.push("", "## Sources")
    for (const s of report.sources) {
      lines.push(`- ${s.title || s.url || "Source"}${s.url ? ` (${s.url})` : ""}`)
    }
  }
  return lines.join("\n")
}

export default function ResearchReportPage({ params }: PageProps) {
  const { sessionId } = use(params)
  const [report, setReport] = React.useState<ResearchReport | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(`/api/research/${sessionId}/report`, { cache: "no-store" })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          if (!cancelled) setError(json.error || "Report could not be loaded")
          return
        }
        if (!cancelled) setReport(json as ResearchReport)
      } catch {
        if (!cancelled) setError("Network error loading research report")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const handleCopyMarkdown = async () => {
    if (!report) return
    try {
      await navigator.clipboard.writeText(buildReportMarkdown(report))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex flex-col h-full bg-zinc-950 overflow-y-auto text-zinc-200">
      <div className="max-w-4xl w-full mx-auto p-4 md:p-8 lg:py-10 space-y-8">
        <div className="flex items-center justify-between">
          <Button variant="ghost" asChild className="text-zinc-400 hover:text-zinc-100 gap-2">
            <Link href={`/research/${sessionId}`}>
              <ArrowLeft className="h-4 w-4" />
              Back to Session
            </Link>
          </Button>
          {report && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyMarkdown()}
                className="gap-2 border-zinc-800 hover:bg-zinc-800"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copied" : "Copy Markdown"}
              </Button>
              <ExportMenu conversationId={sessionId} type="research" />
            </div>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading research report...
          </div>
        ) : error || !report ? (
          <div className="flex flex-col items-center justify-center py-16 text-center space-y-3 border border-zinc-800 rounded-xl bg-zinc-900/40 p-8">
            <AlertCircle className="h-8 w-8 text-amber-400" />
            <p className="text-sm text-zinc-300">{error || "Report not available"}</p>
            <Button asChild variant="outline" size="sm">
              <Link href={`/research/${sessionId}`}>Return to Session</Link>
            </Button>
          </div>
        ) : (
          <article className="prose prose-invert max-w-none">
            <h1 className="text-3xl md:text-4xl tracking-tight mb-3">{report.title}</h1>

            <div className="flex flex-wrap gap-3 text-sm text-zinc-500 mb-8 border-b border-zinc-800 pb-6 not-prose">
              <span>Generated: {new Date(report.generatedAt).toLocaleString()}</span>
              <span>•</span>
              <span>{report.methodology.turns} Turns</span>
              <span>•</span>
              <span>{report.totalTokensUsed.toLocaleString()} Tokens</span>
              {report.methodology.models.length > 0 && (
                <>
                  <span>•</span>
                  <span>Models: {report.methodology.models.join(", ")}</span>
                </>
              )}
            </div>

            <div className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-xl my-6 not-prose">
              <h2 className="text-lg font-semibold mb-2 text-zinc-100">Executive Summary</h2>
              <p className="text-sm text-zinc-300 leading-relaxed">{report.executiveSummary}</p>
            </div>

            <h2>Key Findings</h2>
            {report.keyFindings.length === 0 ? (
              <p className="text-zinc-500 italic">No claims recorded in this session.</p>
            ) : (
              <div className="grid gap-3 my-4 not-prose">
                {report.keyFindings.map((finding, idx) => (
                  <div
                    key={idx}
                    className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg flex gap-3.5 items-start"
                  >
                    <div className="shrink-0 mt-0.5">
                      {finding.status === "verified" ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                      ) : finding.status === "conflicting" ? (
                        <AlertTriangle className="h-5 w-5 text-amber-500" />
                      ) : (
                        <HelpCircle className="h-5 w-5 text-blue-400" />
                      )}
                    </div>
                    <div>
                      <h4 className="font-medium text-zinc-100 text-sm mb-1">{finding.finding}</h4>
                      <p className="text-xs text-zinc-400">
                        Status: <span className="capitalize">{finding.status}</span> · Confidence:{" "}
                        {finding.confidence} · {finding.evidenceCount} supporting evidence
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {report.conflictingEvidence.length > 0 && (
              <>
                <h2>Conflicting Evidence</h2>
                <div className="my-4 not-prose overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead className="bg-zinc-900 border-y border-zinc-800 text-zinc-400">
                      <tr>
                        <th className="py-3 px-4 font-medium">Claim</th>
                        <th className="py-3 px-4 font-medium">Supporting</th>
                        <th className="py-3 px-4 font-medium">Refuting</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.conflictingEvidence.map((item, idx) => (
                        <tr key={idx} className="border-b border-zinc-800/70">
                          <td className="py-3 px-4 text-zinc-200">{item.claim}</td>
                          <td className="py-3 px-4 text-zinc-400">
                            {item.supporting.join("; ") || "—"}
                          </td>
                          <td className="py-3 px-4 text-zinc-400">
                            {item.refuting.join("; ") || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <h2>Detailed Analysis</h2>
            <div className="whitespace-pre-wrap text-sm text-zinc-300 leading-relaxed">
              {report.analysis}
            </div>

            <h2>Conclusion</h2>
            <p>{report.conclusion}</p>

            {report.sources.length > 0 && (
              <>
                <h2>Sources</h2>
                <ul className="space-y-1.5 not-prose">
                  {report.sources.map((src, idx) => (
                    <li key={idx} className="text-sm text-zinc-300 flex items-center gap-2">
                      {isSafeHttpUrl(src.url) ? (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-indigo-400 hover:underline flex items-center gap-1"
                        >
                          {src.title || src.url}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span>{src.title || src.publisher || "Project Document"}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </article>
        )}
      </div>
    </div>
  )
}
