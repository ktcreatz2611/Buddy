"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Edit2, Trash2, Check, X, ChevronDown, ChevronUp, Loader2 } from "lucide-react"
import { formatDistanceToNow } from "date-fns"

export type MemoryScope = "global" | "workspace" | "project" | "conversation"
export type MemorySource = "user" | "agent_extracted" | "summary"

export interface Memory {
  id: string
  key: string
  value: string
  scope: MemoryScope
  scope_id: string | null
  source: MemorySource
  created_at: string
  updated_at: string
}

interface MemoryCardProps {
  memory: Memory
  onUpdate: (id: string, value: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

const scopeColors: Record<MemoryScope, string> = {
  global: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  workspace: "bg-green-500/10 text-green-400 border-green-500/20",
  project: "bg-purple-500/10 text-purple-400 border-purple-500/20",
  conversation: "bg-orange-500/10 text-orange-400 border-orange-500/20",
}

export function MemoryCard({ memory, onUpdate, onDelete }: MemoryCardProps) {
  const [isEditing, setIsEditing] = React.useState(false)
  const [editValue, setEditValue] = React.useState(memory.value)
  const [isExpanded, setIsExpanded] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const [isUpdating, setIsUpdating] = React.useState(false)

  const handleSave = async () => {
    try {
      setIsUpdating(true)
      await onUpdate(memory.id, editValue)
      setIsEditing(false)
    } finally {
      setIsUpdating(false)
    }
  }

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    try {
      setIsDeleting(true)
      await onDelete(memory.id)
    } finally {
      setIsDeleting(false)
      setConfirmDelete(false)
    }
  }

  const isLongValue = memory.value.length > 150 || memory.value.split("\n").length > 3
  const relativeDate = React.useMemo(() => {
    const parsed = new Date(memory.updated_at || memory.created_at)
    if (Number.isNaN(parsed.getTime())) return "recently"
    return formatDistanceToNow(parsed, { addSuffix: true })
  }, [memory.updated_at, memory.created_at])

  return (
    <Card className="bg-zinc-950 border-zinc-800 text-zinc-100 flex flex-col">
      <CardHeader className="p-4 pb-2 flex flex-row items-start justify-between space-y-0 gap-4">
        <div className="space-y-1.5 flex-1 min-w-0">
          <CardTitle className="text-sm font-medium truncate" title={memory.key}>
            {memory.key}
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className={cn("text-xs font-normal", scopeColors[memory.scope])}>
              {memory.scope}
            </Badge>
            <Badge
              variant="outline"
              className={cn(
                "text-xs font-normal border-zinc-800",
                memory.source === "agent_extracted" ? "italic text-zinc-500" : "text-zinc-400",
              )}
            >
              {memory.source === "agent_extracted" ? "Agent" : "User"}
            </Badge>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isEditing && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Edit memory ${memory.key}`}
              className="h-8 w-8 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
              onClick={() => {
                setEditValue(memory.value)
                setIsEditing(true)
              }}
            >
              <Edit2 className="h-4 w-4" />
            </Button>
          )}
          <Button
            type="button"
            variant={confirmDelete ? "destructive" : "ghost"}
            size={confirmDelete ? "sm" : "icon"}
            aria-label={`Delete memory ${memory.key}`}
            className={cn(
              confirmDelete
                ? "h-8 text-xs px-2"
                : "h-8 w-8 text-zinc-400 hover:text-red-400 hover:bg-red-400/10",
            )}
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
            disabled={isDeleting}
          >
            {isDeleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : confirmDelete ? (
              "Confirm"
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 pt-2 flex-1 flex flex-col">
        {isEditing ? (
          <div className="space-y-2 mt-1">
            <Textarea
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              rows={3}
              className="bg-zinc-900 border-zinc-700 text-sm text-zinc-100"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setIsEditing(false)
                  setEditValue(memory.value)
                }}
              >
                <X className="h-3.5 w-3.5 mr-1" /> Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isUpdating || !editValue.trim()}
                onClick={() => void handleSave()}
                className="bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                <Check className="h-3.5 w-3.5 mr-1" /> Save
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <p
              className={cn(
                "text-sm text-zinc-300 whitespace-pre-wrap leading-relaxed",
                !isExpanded && isLongValue && "line-clamp-3",
              )}
            >
              {memory.value}
            </p>
            {isLongValue && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsExpanded(!isExpanded)}
                className="h-6 px-0 mt-1 text-xs text-indigo-400 hover:text-indigo-300 hover:bg-transparent"
              >
                {isExpanded ? (
                  <>
                    <ChevronUp className="h-3 w-3 mr-1" /> Show Less
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3 mr-1" /> Show More
                  </>
                )}
              </Button>
            )}
          </div>
        )}
      </CardContent>

      <CardFooter className="px-4 py-2 border-t border-zinc-800/50 text-[11px] text-zinc-500">
        Updated {relativeDate}
      </CardFooter>
    </Card>
  )
}
