"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useWorkspace } from "@/components/providers/workspace-provider"
import {
  MessageSquare,
  Plus,
  Settings,
  Sparkles,
  Database,
  GitCompareArrows,
  FileText,
  Brain,
  FlaskConical,
  Wrench,
  LayoutDashboard,
  ClipboardList,
  Trash2,
  CreditCard,
  Loader2,
  User,
} from "lucide-react"

interface SidebarProps {
  className?: string
  onNavigate?: () => void
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/compare", label: "Compare", icon: GitCompareArrows },
  { href: "/documents", label: "Documents", icon: FileText },
  { href: "/research", label: "Research", icon: FlaskConical },
  { href: "/tools", label: "Tools", icon: Wrench },
  { href: "/memories", label: "Memory", icon: Brain },
] as const

const SETTINGS_ITEMS = [
  { href: "/settings/general", label: "General", icon: Settings },
  { href: "/settings/providers", label: "Providers", icon: Database },
  { href: "/settings/budget", label: "Budget", icon: CreditCard },
  { href: "/settings/audit", label: "Audit Log", icon: ClipboardList },
] as const

export function Sidebar({ className, onNavigate }: SidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const {
    user,
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeProjectId,
    conversations,
    loading: workspaceLoading,
    createConversation,
    deleteConversation,
  } = useWorkspace()

  const [creating, setCreating] = React.useState(false)
  const [deletingId, setDeletingId] = React.useState<string | null>(null)

  const handleNewConversation = async () => {
    if (!activeProjectId || creating) return
    setCreating(true)
    try {
      const created = await createConversation("New Conversation")
      if (created) {
        onNavigate?.()
        router.push(`/chat/${created.id}`)
      }
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (e: React.MouseEvent, convId: string) => {
    e.preventDefault()
    e.stopPropagation()
    if (deletingId) return
    setDeletingId(convId)
    try {
      const ok = await deleteConversation(convId)
      if (ok && pathname === `/chat/${convId}`) {
        router.push("/dashboard")
      }
    } finally {
      setDeletingId(null)
    }
  }

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId)

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col bg-zinc-950 border-r border-zinc-800 text-zinc-300",
        className,
      )}
    >
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between px-4 border-b border-zinc-800">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="flex items-center gap-2.5 hover:opacity-90 transition-opacity"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm shadow-indigo-500/30">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <span className="font-semibold text-zinc-100 tracking-tight block leading-tight">
              Buddy
            </span>
            {activeWorkspace && (
              <span className="text-[11px] text-zinc-500 truncate block max-w-[150px]">
                {activeWorkspace.name}
              </span>
            )}
          </div>
        </Link>
      </div>

      {/* Workspace selector if user has multiple */}
      {workspaces.length > 1 && (
        <div className="px-3 pt-3">
          <select
            aria-label="Select workspace"
            value={activeWorkspaceId ?? ""}
            onChange={(e) => setActiveWorkspaceId(e.target.value)}
            className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* New Chat Button */}
      <div className="p-3 shrink-0">
        <Button
          onClick={handleNewConversation}
          disabled={creating || workspaceLoading || !activeProjectId}
          className="w-full justify-start gap-2 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 border border-zinc-800 shadow-sm disabled:opacity-50"
        >
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {creating ? "Creating..." : "New Conversation"}
        </Button>
      </div>

      {/* Conversations List */}
      <ScrollArea className="flex-1 min-h-0 px-3">
        <div className="space-y-1 pb-2">
          {conversations.length > 0 && (
            <p className="px-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1.5">
              Recent Chats
            </p>
          )}
          {conversations.map((conv) => {
            const isActive = pathname === `/chat/${conv.id}`
            return (
              <div
                key={conv.id}
                className={cn(
                  "group relative flex items-center rounded-md transition-colors",
                  isActive
                    ? "bg-zinc-800/90 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200",
                )}
              >
                <Link
                  href={`/chat/${conv.id}`}
                  onClick={onNavigate}
                  className="flex flex-1 min-w-0 items-center gap-2 h-9 pl-2.5 pr-8 text-sm font-normal"
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span className="truncate">{conv.title}</span>
                </Link>
                <button
                  type="button"
                  onClick={(e) => void handleDelete(e, conv.id)}
                  disabled={deletingId === conv.id}
                  aria-label={`Delete conversation ${conv.title}`}
                  title="Delete conversation"
                  className="absolute right-1.5 p-1 rounded opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-red-950/70 text-zinc-500 hover:text-red-400 transition-all cursor-pointer"
                >
                  {deletingId === conv.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )
          })}
          {!workspaceLoading && conversations.length === 0 && activeProjectId && (
            <p className="px-2 text-xs text-zinc-500 italic py-1">No conversations yet</p>
          )}
        </div>
      </ScrollArea>

      {/* Footer Navigation */}
      <div className="p-3 border-t border-zinc-800 flex flex-col gap-0.5 shrink-0">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname?.startsWith(href)
          return (
            <Link key={href} href={href} onClick={onNavigate}>
              <Button
                variant="ghost"
                className={cn(
                  "w-full justify-start gap-2.5 h-8 px-2.5 text-sm font-normal",
                  active
                    ? "bg-zinc-800 text-zinc-100 font-medium"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Button>
            </Link>
          )
        })}

        <div className="pt-2 pb-1 mt-1">
          <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Settings
          </p>
        </div>

        {SETTINGS_ITEMS.map(({ href, label, icon: Icon }) => {
          const active =
            pathname?.startsWith(href) || (href === "/settings/providers" && pathname === "/settings")
          return (
            <Link key={href} href={href} onClick={onNavigate}>
              <Button
                variant="ghost"
                className={cn(
                  "w-full justify-start gap-2.5 h-8 px-2.5 text-sm font-normal",
                  active
                    ? "bg-zinc-800 text-zinc-100 font-medium"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Button>
            </Link>
          )
        })}

        {user && (
          <Link
            href="/settings/general"
            onClick={onNavigate}
            className="mt-2 flex items-center gap-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-2.5 py-2 hover:bg-zinc-900 transition-colors"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              <User className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-zinc-200 truncate">
                {user.name || "Buddy User"}
              </p>
              {user.email && (
                <p className="text-[11px] text-zinc-500 truncate">{user.email}</p>
              )}
            </div>
          </Link>
        )}
      </div>
    </div>
  )
}
