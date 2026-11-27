"use client"

import * as React from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { MessageBubble, type Message } from "./message-bubble"
import { Button } from "@/components/ui/button"
import { ArrowDown, Bot } from "lucide-react"

interface MessageListProps {
  messages: Message[]
  isLoading?: boolean
  onRegenerate?: (id: string) => void
  onEdit?: (id: string, newContent: string) => void
  onBranchSwitch?: (id: string, direction: "prev" | "next") => void
}

export function MessageList({
  messages,
  isLoading,
  onRegenerate,
  onEdit,
  onBranchSwitch,
}: MessageListProps) {
  const viewportRef = React.useRef<HTMLDivElement>(null)
  const [isAutoScrollEnabled, setIsAutoScrollEnabled] = React.useState(true)

  const lastMessage = messages[messages.length - 1]
  const lastContentLength = lastMessage?.content.length ?? 0

  React.useEffect(() => {
    if (isAutoScrollEnabled && viewportRef.current) {
      const el = viewportRef.current
      el.scrollTop = el.scrollHeight
    }
  }, [messages.length, lastContentLength, lastMessage?.status, isAutoScrollEnabled])

  const handleScroll = React.useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget
    const distanceToBottom = target.scrollHeight - target.scrollTop - target.clientHeight
    setIsAutoScrollEnabled(distanceToBottom < 80)
  }, [])

  const scrollToBottom = React.useCallback(() => {
    setIsAutoScrollEnabled(true)
    if (viewportRef.current) {
      viewportRef.current.scrollTo({
        top: viewportRef.current.scrollHeight,
        behavior: "smooth",
      })
    }
  }, [])

  if (messages.length === 0 && !isLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-zinc-900/60 border border-zinc-800 shadow-sm">
          <Bot className="h-8 w-8 text-indigo-400" />
        </div>
        <h3 className="text-xl font-semibold tracking-tight text-zinc-100">
          How can I help you today?
        </h3>
        <p className="mt-2 text-sm text-zinc-400 max-w-sm">
          Ask a question, paste code, or brainstorm ideas. Switch models anytime from the selector below.
        </p>
      </div>
    )
  }

  return (
    <div className="relative h-full w-full min-h-0">
      <ScrollArea
        viewportRef={viewportRef}
        onViewportScroll={handleScroll}
        className="h-full w-full px-4"
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-2 py-6">
          {messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              onRegenerate={onRegenerate}
              onEdit={onEdit}
              onBranchSwitch={onBranchSwitch}
            />
          ))}
          {isLoading && lastMessage?.role === "user" && (
            <div className="flex items-center gap-4 py-4">
              <div className="h-8 w-8 rounded-full bg-zinc-800 animate-pulse shrink-0" />
              <div className="flex h-12 w-32 items-center justify-center rounded-2xl bg-zinc-900/50 border border-zinc-800 rounded-tl-sm animate-pulse text-xs text-zinc-500">
                Thinking...
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      {!isAutoScrollEnabled && messages.length > 0 && (
        <Button
          type="button"
          variant="secondary"
          size="icon"
          onClick={scrollToBottom}
          aria-label="Scroll to latest message"
          className="absolute bottom-4 right-6 z-10 h-9 w-9 rounded-full bg-zinc-900/95 border border-zinc-700 text-zinc-200 hover:bg-zinc-800 shadow-lg"
        >
          <ArrowDown className="h-4 w-4" />
        </Button>
      )}
    </div>
  )
}
