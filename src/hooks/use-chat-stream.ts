"use client"

import { useState, useEffect, useRef } from "react"

export interface TokenUsage {
  prompt: number
  completion: number
  total: number
  cost?: number
}

export interface FailoverInfo {
  fromModel: string
  toModel: string
  reason?: string
}

export interface ChatStreamState {
  messageId: string | null
  content: string
  status: "idle" | "streaming" | "complete" | "error" | "stopped"
  error: Error | null
  tokenUsage: TokenUsage | null
  failover: FailoverInfo | null
  latencyMs: number | null
}

const IDLE_STATE: ChatStreamState = {
  messageId: null,
  content: "",
  status: "idle",
  error: null,
  tokenUsage: null,
  failover: null,
  latencyMs: null,
}

function normalizeUsage(
  rawUsage: Record<string, unknown> | undefined,
  costValue: unknown,
): TokenUsage | null {
  if (!rawUsage) return null
  const prompt = Number(rawUsage.promptTokens ?? rawUsage.inputTokens ?? rawUsage.prompt ?? 0) || 0
  const completion =
    Number(rawUsage.completionTokens ?? rawUsage.outputTokens ?? rawUsage.completion ?? 0) || 0
  const total = Number(rawUsage.totalTokens ?? prompt + completion) || prompt + completion
  const parsedCost =
    costValue !== undefined && costValue !== null ? Number(costValue) : undefined
  return {
    prompt,
    completion,
    total,
    cost: Number.isFinite(parsedCost) ? parsedCost : undefined,
  }
}

export function useChatStream(
  messageId: string | null,
  onTerminal?: (finalState: ChatStreamState) => void,
): Omit<ChatStreamState, "messageId"> {
  const [state, setState] = useState<ChatStreamState>(IDLE_STATE)
  const bufferedContentRef = useRef("")
  const rafIdRef = useRef<number | null>(null)
  const settledRef = useRef(false)
  const onTerminalRef = useRef(onTerminal)

  useEffect(() => {
    onTerminalRef.current = onTerminal
  }, [onTerminal])

  useEffect(() => {
    bufferedContentRef.current = ""
    settledRef.current = false
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }

    if (!messageId) return

    let isMounted = true
    const eventSource = new EventSource(`/api/messages/${messageId}/stream`)

    const flushBuffer = () => {
      rafIdRef.current = null
      if (!isMounted) return
      const nextText = bufferedContentRef.current
      setState((prev) => ({
        ...(prev.messageId === messageId ? prev : { ...IDLE_STATE, messageId }),
        content: nextText,
        status: "streaming",
      }))
    }

    const scheduleFlush = () => {
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(flushBuffer)
      }
    }

    eventSource.onopen = () => {
      if (!isMounted) return
      setState((prev) =>
        prev.messageId === messageId
          ? { ...prev, status: prev.status === "idle" ? "streaming" : prev.status }
          : { ...IDLE_STATE, messageId, status: "streaming" },
      )
    }

    eventSource.onmessage = (event) => {
      if (!isMounted) return
      try {
        const data = JSON.parse(event.data) as Record<string, unknown>

        if (data.type === "replay") {
          const text = typeof data.text === "string" ? data.text : ""
          bufferedContentRef.current = text
          flushBuffer()
        } else if (data.type === "text-delta" || data.type === "delta") {
          const delta =
            typeof data.textDelta === "string"
              ? data.textDelta
              : typeof data.text === "string"
                ? data.text
                : ""
          if (delta) {
            bufferedContentRef.current += delta
            scheduleFlush()
          }
        } else if (data.type === "failover") {
          setState((prev) => ({
            ...(prev.messageId === messageId ? prev : { ...IDLE_STATE, messageId, status: "streaming" }),
            failover: {
              fromModel: String(data.fromModel || ""),
              toModel: String(data.toModel || ""),
              reason: typeof data.reason === "string" ? data.reason : undefined,
            },
          }))
        } else if (data.type === "complete") {
          settledRef.current = true
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current)
            rafIdRef.current = null
          }
          const usage = normalizeUsage(
            data.usage as Record<string, unknown> | undefined,
            data.cost,
          )
          const latencyMs = typeof data.latencyMs === "number" ? data.latencyMs : null
          setState((prev) => {
            const base = prev.messageId === messageId ? prev : { ...IDLE_STATE, messageId }
            const finalState: ChatStreamState = {
              ...base,
              content: bufferedContentRef.current || base.content,
              status: "complete",
              tokenUsage: usage ?? base.tokenUsage,
              latencyMs,
            }
            onTerminalRef.current?.(finalState)
            return finalState
          })
          eventSource.close()
        } else if (data.type === "stopped") {
          settledRef.current = true
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current)
            rafIdRef.current = null
          }
          setState((prev) => {
            const base = prev.messageId === messageId ? prev : { ...IDLE_STATE, messageId }
            const finalState: ChatStreamState = {
              ...base,
              content: bufferedContentRef.current || base.content,
              status: "stopped",
            }
            onTerminalRef.current?.(finalState)
            return finalState
          })
          eventSource.close()
        } else if (data.type === "error") {
          settledRef.current = true
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current)
            rafIdRef.current = null
          }
          const errObj = data.error as { message?: string } | undefined
          const msg =
            errObj?.message ||
            (typeof data.message === "string" ? data.message : "Stream failed")
          setState((prev) => {
            const base = prev.messageId === messageId ? prev : { ...IDLE_STATE, messageId }
            const finalState: ChatStreamState = {
              ...base,
              content: bufferedContentRef.current || base.content,
              status: "error",
              error: new Error(msg),
            }
            onTerminalRef.current?.(finalState)
            return finalState
          })
          eventSource.close()
        }
      } catch {
        // Ignore malformed SSE payload
      }
    }

    eventSource.onerror = () => {
      if (!isMounted || settledRef.current) return
      if (eventSource.readyState === EventSource.CLOSED) {
        setState((prev) => {
          const base = prev.messageId === messageId ? prev : { ...IDLE_STATE, messageId }
          const errState: ChatStreamState = {
            ...base,
            status: "error",
            error: new Error("Connection to generation stream was lost"),
          }
          onTerminalRef.current?.(errState)
          return errState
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
  }, [messageId])

  if (!messageId) return IDLE_STATE
  if (state.messageId !== messageId) {
    return { ...IDLE_STATE, status: "streaming" }
  }
  return state
}
