"use client"

import { useState, useEffect, useRef } from "react"

export interface ComparisonMetrics {
  latencyMs: number | null
  inputTokens: number | null
  outputTokens: number | null
  totalTokens: number | null
  estimatedCost: number | null
  tokensPerSec: number | null
}

export interface ComparisonStreamState {
  responseId: string | null
  content: string
  status: "idle" | "streaming" | "complete" | "error" | "stopped"
  error: string | null
  metrics: ComparisonMetrics
}

const INITIAL_METRICS: ComparisonMetrics = {
  latencyMs: null,
  inputTokens: null,
  outputTokens: null,
  totalTokens: null,
  estimatedCost: null,
  tokensPerSec: null,
}

const IDLE_STATE: ComparisonStreamState = {
  responseId: null,
  content: "",
  status: "idle",
  error: null,
  metrics: INITIAL_METRICS,
}

export function useComparisonStream(
  comparisonId: string | null,
  responseId: string | null,
): Omit<ComparisonStreamState, "responseId"> {
  const [state, setState] = useState<ComparisonStreamState>(IDLE_STATE)

  const startTimeRef = useRef<number | null>(null)
  const tokenCountRef = useRef(0)
  const bufferedContentRef = useRef("")
  const rafIdRef = useRef<number | null>(null)
  const settledRef = useRef(false)

  useEffect(() => {
    bufferedContentRef.current = ""
    tokenCountRef.current = 0
    settledRef.current = false
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }

    if (!comparisonId || !responseId) return

    startTimeRef.current = Date.now()
    let isMounted = true
    const eventSource = new EventSource(
      `/api/comparisons/${comparisonId}/responses/${responseId}/stream`,
    )

    const flushBuffer = () => {
      rafIdRef.current = null
      if (!isMounted) return
      const now = Date.now()
      const elapsedSec = Math.max(0.05, (now - (startTimeRef.current ?? now)) / 1000)
      const tokensPerSec = Math.round(tokenCountRef.current / elapsedSec)
      const nextText = bufferedContentRef.current
      setState((prev) => {
        const base = prev.responseId === responseId ? prev : { ...IDLE_STATE, responseId }
        return {
          ...base,
          content: nextText,
          status: "streaming",
          metrics: {
            ...base.metrics,
            latencyMs: now - (startTimeRef.current ?? now),
            tokensPerSec,
          },
        }
      })
    }

    const scheduleFlush = () => {
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(flushBuffer)
      }
    }

    eventSource.onopen = () => {
      if (!isMounted) return
      setState((prev) =>
        prev.responseId === responseId
          ? { ...prev, status: prev.status === "idle" ? "streaming" : prev.status }
          : { ...IDLE_STATE, responseId, status: "streaming" },
      )
    }

    eventSource.onmessage = (event) => {
      if (!isMounted) return
      try {
        const data = JSON.parse(event.data) as Record<string, unknown>

        if (data.type === "replay") {
          const text = typeof data.text === "string" ? data.text : ""
          bufferedContentRef.current = text
          tokenCountRef.current = Math.max(tokenCountRef.current, text.length / 4)
          flushBuffer()
        } else if (data.type === "delta" || data.type === "text-delta") {
          const chunk =
            typeof data.text === "string"
              ? data.text
              : typeof data.textDelta === "string"
                ? data.textDelta
                : ""
          if (chunk) {
            bufferedContentRef.current += chunk
            tokenCountRef.current += chunk.length / 4
            scheduleFlush()
          }
        } else if (data.type === "complete") {
          settledRef.current = true
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current)
            rafIdRef.current = null
          }
          const latencyMs = typeof data.latencyMs === "number" ? data.latencyMs : null
          const inputTokens = typeof data.inputTokens === "number" ? data.inputTokens : null
          const outputTokens = typeof data.outputTokens === "number" ? data.outputTokens : null
          const totalTokens = typeof data.totalTokens === "number" ? data.totalTokens : null
          const parsedCost =
            data.estimatedCost !== undefined && data.estimatedCost !== null
              ? Number(data.estimatedCost)
              : null
          const computedSpeed =
            outputTokens !== null && latencyMs !== null && latencyMs > 0
              ? Math.round(outputTokens / (latencyMs / 1000))
              : null

          setState((prev) => {
            const base = prev.responseId === responseId ? prev : { ...IDLE_STATE, responseId }
            return {
              ...base,
              content: bufferedContentRef.current || base.content,
              status: "complete",
              metrics: {
                latencyMs: latencyMs ?? base.metrics.latencyMs,
                inputTokens: inputTokens ?? base.metrics.inputTokens,
                outputTokens: outputTokens ?? base.metrics.outputTokens,
                totalTokens: totalTokens ?? base.metrics.totalTokens,
                estimatedCost:
                  parsedCost !== null && Number.isFinite(parsedCost)
                    ? parsedCost
                    : base.metrics.estimatedCost,
                tokensPerSec: computedSpeed ?? base.metrics.tokensPerSec,
              },
            }
          })
          eventSource.close()
        } else if (data.type === "stopped") {
          settledRef.current = true
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current)
            rafIdRef.current = null
          }
          setState((prev) => {
            const base = prev.responseId === responseId ? prev : { ...IDLE_STATE, responseId }
            return {
              ...base,
              content: bufferedContentRef.current || base.content,
              status: "stopped",
            }
          })
          eventSource.close()
        } else if (data.type === "error") {
          settledRef.current = true
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current)
            rafIdRef.current = null
          }
          setState((prev) => {
            const base = prev.responseId === responseId ? prev : { ...IDLE_STATE, responseId }
            return {
              ...base,
              status: "error",
              error: typeof data.message === "string" ? data.message : "Stream error",
            }
          })
          eventSource.close()
        }
      } catch {
        // Ignore parse error
      }
    }

    eventSource.onerror = () => {
      if (!isMounted || settledRef.current) return
      if (eventSource.readyState === EventSource.CLOSED) {
        setState((prev) => {
          const base = prev.responseId === responseId ? prev : { ...IDLE_STATE, responseId }
          return base.status === "streaming" || base.status === "idle"
            ? { ...base, status: "error", error: "Connection closed" }
            : base
        })
      }
    }

    return () => {
      isMounted = false
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      eventSource.close()
    }
  }, [comparisonId, responseId])

  if (!comparisonId || !responseId) return IDLE_STATE
  if (state.responseId !== responseId) return { ...IDLE_STATE, status: "streaming" }
  return state
}
