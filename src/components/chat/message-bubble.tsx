"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  Copy,
  Check,
  RefreshCw,
  Edit2,
  ChevronLeft,
  ChevronRight,
  User,
  Bot,
  AlertCircle,
} from "lucide-react"
import { MessageContent } from "./message-content"

export interface Message {
  id: string
  role: "user" | "assistant" | "system"
  content: string
  status?: "pending" | "streaming" | "complete" | "error" | "stopped"
  errorMessage?: string
  failoverNotice?: { fromModel: string; toModel: string }
  tokenUsage?: {
    prompt: number
    completion: number
    total?: number
    cost?: number
  }
  timestamp?: string
  siblings?: string[]
  siblingIndex?: number
}

interface MessageBubbleProps {
  message: Message
  onRegenerate?: (id: string) => void
  onEdit?: (id: string, newContent: string) => void
  onBranchSwitch?: (id: string, direction: "prev" | "next") => void
}

export const MessageBubble = React.memo(function MessageBubble({
  message,
  onRegenerate,
  onEdit,
  onBranchSwitch,
}: MessageBubbleProps) {
  const isUser = message.role === "user"
  const [copied, setCopied] = React.useState(false)
  const [isEditing, setIsEditing] = React.useState(false)
  const [editDraft, setEditDraft] = React.useState(message.content)

  React.useEffect(() => {
    setEditDraft(message.content)
  }, [message.content])

  const hasBranches = Boolean(message.siblings && message.siblings.length > 1)
  const branchText = hasBranches
    ? `${(message.siblingIndex ?? 0) + 1}/${message.siblings!.length}`
    : null

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard unavailable
    }
  }

  const handleSaveEdit = () => {
    const trimmed = editDraft.trim()
    if (!trimmed || !onEdit) return
    setIsEditing(false)
    if (trimmed !== message.content) {
      onEdit(message.id, trimmed)
    }
  }

  const totalTokens =
    message.tokenUsage?.total ??
    (message.tokenUsage ? message.tokenUsage.prompt + message.tokenUsage.completion : 0)

  return (
    <div
      className={cn("group flex w-full gap-3.5 py-3.5", isUser ? "flex-row-reverse" : "flex-row")}
      aria-live={!isUser && message.status === "streaming" ? "polite" : "off"}
    >
      <Avatar className={cn("h-8 w-8 shrink-0", isUser ? "bg-indigo-600" : "bg-zinc-800 border border-zinc-700")}>
        <AvatarFallback className="bg-transparent text-white">
          {isUser ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4 text-indigo-300" />}
        </AvatarFallback>
      </Avatar>

      <div
        className={cn(
          "flex max-w-[85%] flex-col gap-2 rounded-2xl px-4 py-3.5",
          isUser
            ? "bg-indigo-600 text-white rounded-tr-sm"
            : "bg-zinc-900/60 border border-zinc-800 text-zinc-100 rounded-tl-sm",
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold opacity-80">{isUser ? "You" : "Assistant"}</span>
            {message.failoverNotice && (
              <Badge
                variant="outline"
                className="text-[10px] h-4 border-amber-500/40 text-amber-300 bg-amber-950/30"
              >
                Failover: {message.failoverNotice.toModel}
              </Badge>
            )}
          </div>
          {message.timestamp && <span className="text-[11px] opacity-60">{message.timestamp}</span>}
        </div>

        {isEditing ? (
          <div className="space-y-2 min-w-[260px] sm:min-w-[380px]">
            <Textarea
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  handleSaveEdit()
                } else if (e.key === "Escape") {
                  setIsEditing(false)
                  setEditDraft(message.content)
                }
              }}
              rows={3}
              className="bg-zinc-950/80 border-zinc-700 text-zinc-100 text-sm"
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setIsEditing(false)
                  setEditDraft(message.content)
                }}
                className="h-7 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveEdit}
                disabled={!editDraft.trim()}
                className="h-7 text-xs bg-zinc-100 text-zinc-900 hover:bg-zinc-200"
              >
                Save &amp; Branch
              </Button>
            </div>
          </div>
        ) : (
          <MessageContent content={message.content || ""} className={isUser ? "prose-p:text-white" : ""} />
        )}

        {(message.status === "streaming" || message.status === "pending") && (
          <div className="flex items-center gap-1 mt-1 opacity-75">
            <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce" style={{ animationDelay: "0ms" }} />
            <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce" style={{ animationDelay: "150ms" }} />
            <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce" style={{ animationDelay: "300ms" }} />
          </div>
        )}

        {message.status === "error" && (
          <div className="flex items-center gap-1.5 text-xs text-red-300 bg-red-950/40 border border-red-900/60 rounded-md px-2.5 py-1.5 mt-1">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{message.errorMessage || "Error generating response."}</span>
          </div>
        )}

        {message.status === "stopped" && (
          <div className="text-xs text-zinc-400 italic">Generation stopped.</div>
        )}

        {!isEditing && (
          <div
            className={cn(
              "mt-1 flex items-center justify-between gap-2 transition-opacity",
              hasBranches
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100",
            )}
          >
            <div className="flex items-center gap-1">
              {hasBranches && onBranchSwitch && (
                <div className="flex items-center gap-1 mr-2 text-xs">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Previous branch"
                    className="h-6 w-6 opacity-80 hover:opacity-100"
                    onClick={() => onBranchSwitch(message.id, "prev")}
                    disabled={(message.siblingIndex ?? 0) === 0}
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </Button>
                  <span className="tabular-nums opacity-80">{branchText}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Next branch"
                    className="h-6 w-6 opacity-80 hover:opacity-100"
                    onClick={() => onBranchSwitch(message.id, "next")}
                    disabled={(message.siblingIndex ?? 0) >= (message.siblings?.length ?? 1) - 1}
                  >
                    <ChevronRight className="h-3 w-3" />
                  </Button>
                </div>
              )}

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={handleCopy}
                aria-label="Copy message"
                title="Copy message"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
              </Button>

              {isUser && onEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => setIsEditing(true)}
                  aria-label="Edit message"
                  title="Edit & branch message"
                >
                  <Edit2 className="h-3 w-3" />
                </Button>
              )}

              {!isUser && onRegenerate && message.status !== "streaming" && message.status !== "pending" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => onRegenerate(message.id)}
                  aria-label="Regenerate response"
                  title="Regenerate response"
                >
                  <RefreshCw className="h-3 w-3" />
                </Button>
              )}
            </div>

            {message.tokenUsage && totalTokens > 0 && (
              <div className="text-[10px] text-zinc-400 text-right tabular-nums">
                {totalTokens.toLocaleString()} tok
                {message.tokenUsage.cost !== undefined &&
                  ` · $${message.tokenUsage.cost.toFixed(4)}`}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
})
