"use client"

import * as React from "react"
import Link from "next/link"
import { Send, Square, ChevronUp, Settings } from "lucide-react"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"

export interface AvailableChatModel {
  id: string
  modelKey: string
  name: string
  providerId: string
  providerName: string
  capabilities?: {
    tools?: boolean
    toolCalling?: boolean
    vision?: boolean
    reasoning?: boolean
  } | null
}

interface ChatInputProps {
  onSend: (content: string, model: AvailableChatModel) => void
  onStop: () => void
  isStreaming: boolean
  availableModels: AvailableChatModel[]
  loadingModels?: boolean
  className?: string
}

export function ChatInput({
  onSend,
  onStop,
  isStreaming,
  availableModels,
  loadingModels = false,
  className,
}: ChatInputProps) {
  const [content, setContent] = React.useState("")
  const [selectedModelId, setSelectedModelId] = React.useState<string>(() => {
    if (typeof window !== "undefined") {
      return window.localStorage.getItem("buddy:chat-model") ?? ""
    }
    return ""
  })
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)

  const selectedModel =
    availableModels.find((m) => m.id === selectedModelId) ?? availableModels[0] ?? null

  const submitMessage = () => {
    const trimmed = content.trim()
    if (!trimmed || isStreaming || !selectedModel) return
    onSend(trimmed, selectedModel)
    setContent("")
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto"
    }
  }

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setContent(e.target.value)
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto"
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 144)}px`
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      submitMessage()
    }
  }

  const handleSelectModel = (modelId: string) => {
    setSelectedModelId(modelId)
    if (typeof window !== "undefined") {
      window.localStorage.setItem("buddy:chat-model", modelId)
    }
  }

  return (
    <div className={cn("relative mx-auto w-full max-w-3xl p-4", className)}>
      <div className="relative flex flex-col w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 shadow-sm focus-within:ring-1 focus-within:ring-indigo-500/60">
        <Textarea
          ref={textareaRef}
          value={content}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          placeholder={
            availableModels.length === 0 && !loadingModels
              ? "Configure a provider API key in Settings to start chatting..."
              : "Message Buddy... (Enter to send, Shift+Enter for newline)"
          }
          className="min-h-[24px] max-h-[144px] w-full resize-none border-0 bg-transparent p-0 py-1 shadow-none focus-visible:ring-0 sm:text-sm"
          rows={1}
        />

        <div className="flex items-center justify-between mt-2 pt-2 border-t border-zinc-800/60 gap-2">
          {availableModels.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs font-medium text-zinc-300 hover:text-zinc-100"
                >
                  <span className="truncate max-w-[180px]">
                    {selectedModel ? selectedModel.name : "Select Model"}
                  </span>
                  {selectedModel?.providerName && (
                    <span className="text-[10px] text-zinc-500 hidden sm:inline">
                      ({selectedModel.providerName})
                    </span>
                  )}
                  <ChevronUp className="h-3 w-3 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-72 max-h-72 overflow-y-auto bg-zinc-950 border-zinc-800"
              >
                {availableModels.map((model) => (
                  <DropdownMenuItem
                    key={model.id}
                    onClick={() => handleSelectModel(model.id)}
                    className="flex items-center justify-between gap-2 text-sm cursor-pointer focus:bg-zinc-900"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-zinc-100 truncate">{model.name}</p>
                      <p className="text-[10px] text-zinc-500 truncate">
                        {model.providerName} · {model.modelKey}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(model.capabilities?.tools || model.capabilities?.toolCalling) && (
                        <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 border-zinc-700 text-zinc-400">
                          Tools
                        </Badge>
                      )}
                      {model.capabilities?.vision && (
                        <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 border-zinc-700 text-zinc-400">
                          Vision
                        </Badge>
                      )}
                    </div>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link
              href="/settings/providers"
              className="flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 px-2 py-1"
            >
              <Settings className="h-3.5 w-3.5" />
              {loadingModels ? "Loading models..." : "Add API key in Providers"}
            </Link>
          )}

          <div className="flex items-center gap-2">
            <span className="text-[10px] text-zinc-500 hidden sm:inline-block tabular-nums">
              {content.length > 0 && `${content.length} chars`}
            </span>
            {isStreaming ? (
              <Button
                type="button"
                onClick={onStop}
                size="icon"
                variant="destructive"
                aria-label="Stop generation"
                className="h-8 w-8 rounded-full shadow-none"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={submitMessage}
                disabled={!content.trim() || !selectedModel}
                size="icon"
                aria-label="Send message"
                className="h-8 w-8 rounded-full bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
