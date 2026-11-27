"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MessageList } from "./message-list"
import { ChatInput, type AvailableChatModel } from "./chat-input"
import { ExportMenu } from "./export-menu"
import { type Message } from "./message-bubble"
import { useChatStream, type ChatStreamState } from "@/hooks/use-chat-stream"
import { useWorkspace } from "@/components/providers/workspace-provider"
import { AlertCircle, Loader2, Pencil, Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface ChatPanelProps {
  conversationId: string
}

interface ApiMessageRow {
  id: string
  role: "user" | "assistant" | "system"
  content: Array<{ type: string; text?: string }> | string
  status: "pending" | "streaming" | "complete" | "error" | "stopped"
  modelId?: string | null
  providerId?: string | null
  error?: { message?: string } | null
  tokenUsage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | null
  costEstimate?: string | null
  createdAt?: string
  siblings?: string[]
  siblingIndex?: number
}

function formatMessageText(content: ApiMessageRow["content"]): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text ?? "")
    .join("\n")
}

function mapApiMessage(row: ApiMessageRow): Message {
  return {
    id: row.id,
    role: row.role,
    content: formatMessageText(row.content),
    status: row.status,
    errorMessage: row.error?.message,
    tokenUsage: row.tokenUsage
      ? {
          prompt: row.tokenUsage.promptTokens ?? 0,
          completion: row.tokenUsage.completionTokens ?? 0,
          total: row.tokenUsage.totalTokens,
          cost:
            row.costEstimate !== undefined && row.costEstimate !== null
              ? Number(row.costEstimate)
              : undefined,
        }
      : undefined,
    timestamp: row.createdAt
      ? new Date(row.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : undefined,
    siblings: row.siblings,
    siblingIndex: row.siblingIndex,
  }
}

export function ChatPanel({ conversationId }: ChatPanelProps) {
  const router = useRouter()
  const { activeWorkspaceId, createConversation, refreshConversations, upsertConversation } =
    useWorkspace()

  const isNewDraft = conversationId === "new"
  const [title, setTitle] = React.useState("New Conversation")
  const [editingTitle, setEditingTitle] = React.useState(false)
  const [titleDraft, setTitleDraft] = React.useState("")
  const [messages, setMessages] = React.useState<Message[]>([])
  const [loadedConvId, setLoadedConvId] = React.useState<string | null>(
    isNewDraft ? "new" : null,
  )
  const [availableModels, setAvailableModels] = React.useState<AvailableChatModel[]>([])
  const [loadingModels, setLoadingModels] = React.useState(true)
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null)
  const [activeMessageId, setActiveMessageId] = React.useState<string | null>(null)

  const handleStreamTerminal = React.useCallback(
    (finalState: ChatStreamState) => {
      if (!finalState.messageId) return
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === finalState.messageId
            ? {
                ...msg,
                content: finalState.content || msg.content,
                status: finalState.status === "idle" ? msg.status : finalState.status,
                errorMessage: finalState.error?.message,
                failoverNotice: finalState.failover
                  ? { fromModel: finalState.failover.fromModel, toModel: finalState.failover.toModel }
                  : msg.failoverNotice,
                tokenUsage: finalState.tokenUsage ?? msg.tokenUsage,
              }
            : msg,
        ),
      )
      setActiveMessageId(null)
      void refreshConversations()
    },
    [refreshConversations],
  )

  const stream = useChatStream(activeMessageId, handleStreamTerminal)

  const reloadMessagesFromServer = React.useCallback(async (convId: string) => {
    const [convRes, msgRes] = await Promise.all([
      fetch(`/api/conversations/${convId}`),
      fetch(`/api/conversations/${convId}/messages`),
    ])

    if (convRes.ok) {
      const convJson = await convRes.json()
      const conv = convJson?.data
      if (conv?.title) {
        setTitle(conv.title)
        setTitleDraft(conv.title)
      }
    }

    if (!msgRes.ok) {
      const errJson = await msgRes.json().catch(() => ({}))
      setErrorBanner(errJson.error || "Failed to load conversation messages")
      setLoadedConvId(convId)
      return
    }

    const msgJson = await msgRes.json()
    const rows: ApiMessageRow[] = Array.isArray(msgJson?.data) ? msgJson.data : []
    setMessages(rows.map(mapApiMessage))

    const inFlight = [...rows]
      .reverse()
      .find((r) => r.role === "assistant" && (r.status === "pending" || r.status === "streaming"))
    setActiveMessageId(inFlight?.id ?? null)
    setLoadedConvId(convId)
  }, [])

  React.useEffect(() => {
    if (isNewDraft) return
    let cancelled = false

    async function load() {
      try {
        const [convRes, msgRes] = await Promise.all([
          fetch(`/api/conversations/${conversationId}`),
          fetch(`/api/conversations/${conversationId}/messages`),
        ])
        if (cancelled) return

        if (convRes.ok) {
          const convJson = await convRes.json()
          const conv = convJson?.data
          if (conv?.title) {
            setTitle(conv.title)
            setTitleDraft(conv.title)
          }
        }

        if (!msgRes.ok) {
          const errJson = await msgRes.json().catch(() => ({}))
          setErrorBanner(errJson.error || "Failed to load conversation messages")
          setLoadedConvId(conversationId)
          return
        }

        const msgJson = await msgRes.json()
        const rows: ApiMessageRow[] = Array.isArray(msgJson?.data) ? msgJson.data : []
        if (cancelled) return
        setMessages(rows.map(mapApiMessage))

        const inFlight = [...rows]
          .reverse()
          .find((r) => r.role === "assistant" && (r.status === "pending" || r.status === "streaming"))
        setActiveMessageId(inFlight?.id ?? null)
        setErrorBanner(null)
        setLoadedConvId(conversationId)
      } catch {
        if (!cancelled) {
          setErrorBanner("Network error loading conversation")
          setLoadedConvId(conversationId)
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [conversationId, isNewDraft])

  React.useEffect(() => {
    let cancelled = false
    async function loadModels() {
      try {
        const query = activeWorkspaceId
          ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}`
          : ""
        const res = await fetch(`/api/providers${query}`, { cache: "no-store" })
        if (!res.ok) return
        const providerList = (await res.json()) as Array<{
          id: string
          name: string
          isEnabled: boolean
          configured: boolean
          models: Array<{
            id: string
            modelId: string
            name: string
            isEnabled: boolean
            capabilities?: AvailableChatModel["capabilities"]
          }>
        }>

        if (cancelled) return
        const flattened: AvailableChatModel[] = []
        for (const provider of providerList) {
          if (!provider.isEnabled || !provider.configured) continue
          for (const model of provider.models ?? []) {
            if (!model.isEnabled) continue
            flattened.push({
              id: model.id,
              modelKey: model.modelId,
              name: model.name,
              providerId: provider.id,
              providerName: provider.name,
              capabilities: model.capabilities,
            })
          }
        }
        setAvailableModels(flattened)
      } catch {
        // Non-fatal
      } finally {
        if (!cancelled) setLoadingModels(false)
      }
    }
    void loadModels()
    return () => {
      cancelled = true
    }
  }, [activeWorkspaceId])

  const displayedMessages = React.useMemo(() => {
    const base = isNewDraft ? [] : messages
    if (!activeMessageId) return base
    return base.map((msg) =>
      msg.id === activeMessageId
        ? {
            ...msg,
            content: stream.content || msg.content,
            status: stream.status === "idle" ? msg.status : stream.status,
            errorMessage: stream.error?.message,
            failoverNotice: stream.failover
              ? { fromModel: stream.failover.fromModel, toModel: stream.failover.toModel }
              : msg.failoverNotice,
            tokenUsage: stream.tokenUsage ?? msg.tokenUsage,
          }
        : msg,
    )
  }, [isNewDraft, messages, activeMessageId, stream])

  const loadingMessages = !isNewDraft && loadedConvId !== conversationId
  const displayTitle = isNewDraft ? "New Conversation" : title || "Conversation"

  const handleRenameTitle = async () => {
    const trimmed = titleDraft.trim()
    setEditingTitle(false)
    if (!trimmed || trimmed === title || isNewDraft) return
    try {
      const res = await fetch(`/api/conversations/${conversationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      })
      if (res.ok) {
        setTitle(trimmed)
        upsertConversation({ id: conversationId, title: trimmed })
      }
    } catch {
      // Non-fatal
    }
  }

  const handleSend = async (content: string, model: AvailableChatModel) => {
    setErrorBanner(null)
    let targetConversationId = conversationId

    if (isNewDraft) {
      const created = await createConversation(content.slice(0, 60))
      if (!created) {
        setErrorBanner("Could not create conversation. Check workspace status.")
        return
      }
      targetConversationId = created.id
      router.replace(`/chat/${created.id}`)
    }

    const tempUserId = `temp-user-${Date.now()}`
    const tempAssistantId = `temp-assistant-${Date.now()}`
    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, role: "user", content, status: "complete", timestamp: nowTime },
      { id: tempAssistantId, role: "assistant", content: "", status: "streaming", timestamp: nowTime },
    ])

    try {
      const res = await fetch(`/api/conversations/${targetConversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          modelId: model.id,
          providerId: model.providerId,
        }),
      })

      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        const errMsg = json.error || "Failed to send message"
        setErrorBanner(errMsg)
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId ? { ...m, status: "error", errorMessage: errMsg } : m,
          ),
        )
        return
      }

      const realAssistantId = json.data?.messageId as string
      const realUserId = json.data?.userMessageId as string

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === tempUserId && realUserId) return { ...m, id: realUserId }
          if (m.id === tempAssistantId && realAssistantId) return { ...m, id: realAssistantId }
          return m
        }),
      )

      if (title === "New Conversation") {
        const autoTitle = content.replace(/\s+/g, " ").slice(0, 60)
        setTitle(autoTitle)
        upsertConversation({ id: targetConversationId, title: autoTitle })
      }

      if (realAssistantId) {
        setActiveMessageId(realAssistantId)
      }
    } catch {
      setErrorBanner("Network error sending message")
      setMessages((prev) =>
        prev.map((m) =>
          m.id === tempAssistantId
            ? { ...m, status: "error", errorMessage: "Network error sending message" }
            : m,
        ),
      )
    }
  }

  const handleStop = async () => {
    if (!activeMessageId) return
    try {
      await fetch(`/api/messages/${activeMessageId}/stop`, { method: "POST" })
    } catch {
      // ignore
    }
    setMessages((prev) =>
      prev.map((m) => (m.id === activeMessageId ? { ...m, status: "stopped" } : m)),
    )
    setActiveMessageId(null)
  }

  const handleRegenerate = async (messageId: string) => {
    setErrorBanner(null)
    try {
      const res = await fetch(`/api/messages/${messageId}/regenerate`, { method: "POST" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErrorBanner(json.error || "Failed to regenerate response")
        return
      }
      const newMessageId = json.data?.messageId as string | undefined
      await reloadMessagesFromServer(conversationId)
      if (newMessageId) setActiveMessageId(newMessageId)
    } catch {
      setErrorBanner("Failed to regenerate response")
    }
  }

  const handleEdit = async (messageId: string, newContent: string) => {
    setErrorBanner(null)
    const fallbackModel = availableModels[0]
    try {
      const res = await fetch(`/api/messages/${messageId}/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: newContent,
          ...(fallbackModel
            ? { modelId: fallbackModel.id, providerId: fallbackModel.providerId }
            : {}),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErrorBanner(json.error || "Failed to branch edited message")
        return
      }
      const newMessageId = json.data?.messageId as string | undefined
      await reloadMessagesFromServer(conversationId)
      if (newMessageId) setActiveMessageId(newMessageId)
    } catch {
      setErrorBanner("Failed to edit message")
    }
  }

  const handleBranchSwitch = async (messageId: string, direction: "prev" | "next") => {
    const targetMsg = messages.find((m) => m.id === messageId)
    if (!targetMsg?.siblings || targetMsg.siblingIndex === undefined) return
    const nextIdx = direction === "prev" ? targetMsg.siblingIndex - 1 : targetMsg.siblingIndex + 1
    const targetSiblingId = targetMsg.siblings[nextIdx]
    if (!targetSiblingId) return

    setErrorBanner(null)
    try {
      const res = await fetch(`/api/messages/${messageId}/branch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetMessageId: targetSiblingId }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErrorBanner(json.error || "Failed to switch branch")
        return
      }
      const rows: ApiMessageRow[] = Array.isArray(json?.data) ? json.data : []
      setMessages(rows.map(mapApiMessage))
    } catch {
      setErrorBanner("Failed to switch branch")
    }
  }

  return (
    <div className="flex flex-col h-full bg-zinc-950">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800 px-4">
        <div className="flex items-center gap-2 min-w-0">
          {editingTitle && !isNewDraft ? (
            <div className="flex items-center gap-1.5">
              <Input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleRenameTitle()
                  if (e.key === "Escape") setEditingTitle(false)
                }}
                className="h-8 w-56 bg-zinc-900 border-zinc-700 text-sm"
                autoFocus
              />
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => void handleRenameTitle()}>
                <Check className="h-4 w-4 text-emerald-400" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0 group">
              <h1 className="text-sm font-medium text-zinc-200 truncate">{displayTitle}</h1>
              {!isNewDraft && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Rename conversation"
                  onClick={() => {
                    setTitleDraft(title)
                    setEditingTitle(true)
                  }}
                  className="h-6 w-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-zinc-400 hover:text-zinc-100"
                >
                  <Pencil className="h-3 w-3" />
                </Button>
              )}
            </div>
          )}
        </div>
        {!isNewDraft && <ExportMenu conversationId={conversationId} type="conversation" />}
      </header>

      {errorBanner && (
        <div
          role="alert"
          className="mx-auto mt-2 max-w-3xl w-[calc(100%-2rem)] flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-red-400 hover:text-red-200 underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0">
        {loadingMessages ? (
          <div className="flex h-full items-center justify-center text-zinc-500 text-sm gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading messages...</span>
          </div>
        ) : (
          <MessageList
            messages={displayedMessages}
            isLoading={Boolean(activeMessageId)}
            onRegenerate={handleRegenerate}
            onEdit={handleEdit}
            onBranchSwitch={handleBranchSwitch}
          />
        )}
      </div>

      <div className="shrink-0 bg-zinc-950 border-t border-zinc-800/50">
        <ChatInput
          onSend={handleSend}
          onStop={handleStop}
          isStreaming={Boolean(activeMessageId)}
          availableModels={availableModels}
          loadingModels={loadingModels}
        />
      </div>
    </div>
  )
}
