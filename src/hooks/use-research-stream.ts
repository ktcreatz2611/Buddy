"use client"

import { useState, useEffect, useCallback } from "react"
import type { Question } from "@/components/research/question-list"

export interface Turn {
  id: string
  role: "investigator" | "analyst" | "orchestrator"
  content: string
  tokens: number
  timestamp: string
  rawContent?: unknown
}

export interface Evidence {
  text: string
  source: string
  url: string
  type: "supporting" | "refuting"
}

export interface Claim {
  id: string
  text: string
  status: "verified" | "probable" | "uncertain" | "conflicting"
  confidence: number
  evidence: Evidence[]
}

export type ResearchStatus =
  | "planning"
  | "investigating"
  | "analyzing"
  | "synthesizing"
  | "complete"
  | "error"
  | "cancelled"

interface ApiTurnRow {
  id: string
  role: "investigator" | "analyst" | "orchestrator"
  content: { findings?: string } | string
  tokenUsage?: { totalTokens?: number } | null
  createdAt: string
}

interface ApiClaimRow {
  id: string
  text: string
  status: Claim["status"]
  confidence?: string | number | null
  evidenceLinks?: Array<{
    evidence?: {
      excerpt: string
      relevanceScore?: string | null
    } | null
  }>
}

interface ApiQuestionRow {
  id: string
  question: string
  status: Question["status"]
  priority?: number | null
  parentQuestionId?: string | null
}

function mapTurn(row: ApiTurnRow): Turn {
  const findings =
    typeof row.content === "string"
      ? row.content
      : typeof row.content?.findings === "string"
        ? row.content.findings
        : JSON.stringify(row.content, null, 2)
  return {
    id: row.id,
    role: row.role,
    content: findings,
    tokens: row.tokenUsage?.totalTokens ?? 0,
    timestamp: new Date(row.createdAt).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    rawContent: row.content,
  }
}

function mapClaim(row: ApiClaimRow): Claim {
  const rawConf = Number(row.confidence ?? 0)
  const pct = rawConf <= 1 ? Math.round(rawConf * 100) : Math.round(rawConf)
  return {
    id: row.id,
    text: row.text,
    status: row.status,
    confidence: Math.max(0, Math.min(100, pct)),
    evidence: (row.evidenceLinks ?? [])
      .map((l) => l.evidence)
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .map((e) => ({
        text: e.excerpt,
        source: "Retrieved evidence",
        url: "",
        type: row.status === "conflicting" ? "refuting" : "supporting",
      })),
  }
}

function mapQuestion(row: ApiQuestionRow): Question {
  const p = row.priority ?? 0
  return {
    id: row.id,
    text: row.question,
    status: row.status,
    priority: p >= 2 ? "high" : p === 1 ? "medium" : "low",
    parentId: row.parentQuestionId ?? undefined,
  }
}

export function useResearchStream(sessionId: string | null) {
  const [title, setTitle] = useState("Research Session")
  const [question, setQuestion] = useState("")
  const [turns, setTurns] = useState<Turn[]>([])
  const [claims, setClaims] = useState<Claim[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [status, setStatus] = useState<ResearchStatus>("planning")
  const [turnCount, setTurnCount] = useState(0)
  const [maxTurns, setMaxTurns] = useState(20)
  const [totalTokensUsed, setTotalTokensUsed] = useState(0)
  const [maxTokens, setMaxTokens] = useState(100000)
  const [isConnected, setIsConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refreshData = useCallback(async (id: string) => {
    try {
      const [sessionRes, turnsRes, claimsRes] = await Promise.all([
        fetch(`/api/research/${id}`, { cache: "no-store" }),
        fetch(`/api/research/${id}/turns`, { cache: "no-store" }),
        fetch(`/api/research/${id}/claims`, { cache: "no-store" }),
      ])

      if (sessionRes.ok) {
        const s = await sessionRes.json()
        setTitle(s.title || s.question || "Research Session")
        setQuestion(s.question || "")
        if (s.status) setStatus(s.status)
        if (typeof s.turnCount === "number") setTurnCount(s.turnCount)
        if (typeof s.totalTokensUsed === "number") setTotalTokensUsed(s.totalTokensUsed)
        if (typeof s.config?.maxTurns === "number") setMaxTurns(s.config.maxTurns)
        if (typeof s.config?.maxTokens === "number") setMaxTokens(s.config.maxTokens)
        if (Array.isArray(s.questions)) {
          setQuestions((s.questions as ApiQuestionRow[]).map(mapQuestion))
        }
      } else {
        setError("Failed to load research session")
      }

      if (turnsRes.ok) {
        const tRows = (await turnsRes.json()) as ApiTurnRow[]
        if (Array.isArray(tRows)) setTurns(tRows.map(mapTurn))
      }

      if (claimsRes.ok) {
        const cRows = (await claimsRes.json()) as ApiClaimRow[]
        if (Array.isArray(cRows)) setClaims(cRows.map(mapClaim))
      }
    } catch {
      setError("Network error loading research state")
    }
  }, [])

  useEffect(() => {
    if (!sessionId) return
    let mounted = true

    const loadInitial = async () => {
      await refreshData(sessionId)
    }
    void loadInitial()

    const eventSource = new EventSource(`/api/research/${sessionId}/stream`)

    eventSource.onopen = () => {
      if (mounted) setIsConnected(true)
    }

    eventSource.onmessage = (event) => {
      if (!mounted) return
      try {
        const data = JSON.parse(event.data) as {
          type?: string
          status?: ResearchStatus
          turnCount?: number
          totalTokensUsed?: number
          error?: string
        }

        if (data.status) setStatus(data.status)
        if (typeof data.turnCount === "number") setTurnCount(data.turnCount)
        if (typeof data.totalTokensUsed === "number") setTotalTokensUsed(data.totalTokensUsed)

        if (data.type === "turn") {
          void refreshData(sessionId)
        } else if (
          data.type === "done" ||
          data.status === "complete" ||
          data.status === "cancelled" ||
          data.status === "error"
        ) {
          if (data.error) setError(data.error)
          void refreshData(sessionId)
          setIsConnected(false)
          eventSource.close()
        }
      } catch {
        // ignore parse errors
      }
    }

    eventSource.onerror = () => {
      if (!mounted) return
      setIsConnected(false)
      if (eventSource.readyState === EventSource.CLOSED) {
        eventSource.close()
      }
    }

    return () => {
      mounted = false
      eventSource.close()
    }
  }, [sessionId, refreshData])

  return {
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
    isConnected,
    error,
    setStatus,
  }
}
