"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Activity, Coins, MessageSquare, Brain, Sparkles, Loader2 } from "lucide-react"
import { StatsCard } from "@/components/dashboard/stats-card"
import { UsageChart } from "@/components/dashboard/usage-chart"
import { ProviderBreakdown } from "@/components/dashboard/provider-breakdown"
import { RecentActivity, type Activity as ActivityItem } from "@/components/dashboard/recent-activity"
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface UsageResponse {
  totalTokens: number
  totalCost: number
  providers: Array<{ id: string; name: string; type: string; tokens: number; cost: number }>
  dailySeries: Array<{ date: string; tokens: number; cost: number }>
  recentRecords: Array<{
    id: string
    operation: string
    totalTokens: number
    costEstimate: number
    modelName: string
    createdAt: string
  }>
}

const CHART_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#06b6d4", "#ec4899", "#8b5cf6"]

export default function DashboardPage() {
  const router = useRouter()
  const { activeWorkspaceId, activeProjectId, conversations, createConversation } = useWorkspace()
  const [usage, setUsage] = React.useState<UsageResponse | null>(null)
  const [researchCount, setResearchCount] = React.useState(0)
  const [loading, setLoading] = React.useState(true)
  const [creatingChat, setCreatingChat] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    async function load() {
      if (!activeWorkspaceId) {
        setLoading(false)
        return
      }
      setLoading(true)
      try {
        const [usageRes, researchRes] = await Promise.all([
          fetch(`/api/usage?workspaceId=${encodeURIComponent(activeWorkspaceId)}&period=month`, {
            cache: "no-store",
          }),
          activeProjectId
            ? fetch(`/api/research?projectId=${encodeURIComponent(activeProjectId)}`, {
                cache: "no-store",
              })
            : Promise.resolve(null),
        ])

        if (!cancelled && usageRes.ok) {
          setUsage(await usageRes.json())
        }
        if (!cancelled && researchRes?.ok) {
          const sessions = await researchRes.json()
          setResearchCount(Array.isArray(sessions) ? sessions.length : 0)
        }
      } catch {
        // Gracefully show empty metrics if unreachable
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeWorkspaceId, activeProjectId])

  const handleStartChat = async () => {
    if (creatingChat) return
    setCreatingChat(true)
    try {
      const conv = await createConversation("New Conversation")
      if (conv) {
        router.push(`/chat/${conv.id}`)
      } else {
        router.push("/chat/new")
      }
    } finally {
      setCreatingChat(false)
    }
  }

  const recentActivities: ActivityItem[] = (usage?.recentRecords ?? []).map((r) => ({
    id: r.id,
    type: r.operation.includes("research") ? "research" : "chat",
    description: `${r.modelName} · ${r.operation.replace(/_/g, " ")}`,
    timestamp: new Date(r.createdAt).toLocaleString(),
    tokens: r.totalTokens,
  }))

  const providerRows = (usage?.providers ?? []).map((p, idx) => ({
    id: p.id,
    name: p.name,
    tokens: p.tokens,
    color: CHART_COLORS[idx % CHART_COLORS.length],
  }))

  return (
    <div className="bg-zinc-950 p-6 text-zinc-100">
      <div className="mx-auto max-w-6xl space-y-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-zinc-400">
            Workspace usage, model spend, and quick actions across Buddy.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatsCard
            title="Monthly Tokens"
            value={loading ? "..." : (usage?.totalTokens ?? 0).toLocaleString()}
            icon={<Activity />}
          />
          <StatsCard
            title="Monthly Cost"
            value={loading ? "..." : `$${(usage?.totalCost ?? 0).toFixed(4)}`}
            icon={<Coins />}
          />
          <StatsCard
            title="Conversations"
            value={conversations.length.toLocaleString()}
            icon={<MessageSquare />}
          />
          <StatsCard
            title="Research Sessions"
            value={researchCount.toLocaleString()}
            icon={<Brain />}
          />
        </div>

        {usage && usage.totalTokens > 0 ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="bg-zinc-950 border-zinc-800 lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">14-Day Token Usage</CardTitle>
                <CardDescription>Daily UTC token consumption across all models</CardDescription>
              </CardHeader>
              <CardContent>
                <UsageChart
                  data={usage.dailySeries.map((d) => ({ date: d.date, value: d.tokens }))}
                />
              </CardContent>
            </Card>

            <Card className="bg-zinc-950 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-base">Provider Breakdown</CardTitle>
                <CardDescription>Share of tokens this month</CardDescription>
              </CardHeader>
              <CardContent>
                {providerRows.length > 0 ? (
                  <ProviderBreakdown providers={providerRows} />
                ) : (
                  <p className="text-sm text-zinc-500">No provider usage yet.</p>
                )}
              </CardContent>
            </Card>
          </div>
        ) : (
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-8">
              <div className="flex flex-col items-center text-center gap-5">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600/20 border border-indigo-500/30">
                  <Sparkles className="h-7 w-7 text-indigo-400" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-semibold text-zinc-100">Get Started with Buddy</h2>
                  <p className="text-sm text-zinc-400 max-w-md">
                    Configure a provider API key, start a branching chat, or compare models side-by-side.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 justify-center">
                  <Button asChild className="bg-indigo-600 hover:bg-indigo-500 text-white">
                    <Link href="/settings/providers">1. Add API Keys</Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={creatingChat}
                    onClick={() => void handleStartChat()}
                    className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                  >
                    {creatingChat && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    2. Start a Chat
                  </Button>
                  <Button asChild variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-800">
                    <Link href="/compare">3. Compare Models</Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="bg-zinc-950 border-zinc-800 lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Recent Usage Activity</CardTitle>
            </CardHeader>
            <CardContent>
              <RecentActivity activities={recentActivities} />
            </CardContent>
          </Card>

          <div className="grid gap-4">
            <Link href="/documents">
              <Card className="bg-zinc-950 border-zinc-800 hover:border-zinc-600 transition-colors cursor-pointer">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Documents &amp; RAG</CardTitle>
                  <CardDescription>Upload files for vector-indexed context in chats.</CardDescription>
                </CardHeader>
              </Card>
            </Link>
            <Link href="/research">
              <Card className="bg-zinc-950 border-zinc-800 hover:border-zinc-600 transition-colors cursor-pointer">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Deep Research</CardTitle>
                  <CardDescription>Spawn Investigator &amp; Analyst agents on complex topics.</CardDescription>
                </CardHeader>
              </Card>
            </Link>
            <Link href="/memories">
              <Card className="bg-zinc-950 border-zinc-800 hover:border-zinc-600 transition-colors cursor-pointer">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Memory &amp; Context</CardTitle>
                  <CardDescription>Inspect cross-scope memory and token budgets.</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
