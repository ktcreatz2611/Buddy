"use client"

import * as React from "react"
import { useState, useEffect } from "react"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import { Save, AlertCircle, CheckCircle2, Loader2 } from "lucide-react"
import { useWorkspace } from "@/components/providers/workspace-provider"

export default function BudgetSettingsPage() {
  const { activeWorkspaceId } = useWorkspace()
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  const [dailyEnabled, setDailyEnabled] = useState(false)
  const [dailyTokenLimit, setDailyTokenLimit] = useState(100000)
  const [dailyCostLimit, setDailyCostLimit] = useState(5.0)

  const [monthlyEnabled, setMonthlyEnabled] = useState(false)
  const [monthlyTokenLimit, setMonthlyTokenLimit] = useState(2000000)
  const [monthlyCostLimit, setMonthlyCostLimit] = useState(50.0)

  const [warningThreshold, setWarningThreshold] = useState(80)

  const [dailyTokensUsed, setDailyTokensUsed] = useState(0)
  const [monthlyCostUsed, setMonthlyCostUsed] = useState(0)

  useEffect(() => {
    if (!activeWorkspaceId) return
    let cancelled = false
    async function loadBudget() {
      try {
        const res = await fetch(
          `/api/usage/budget?workspaceId=${encodeURIComponent(activeWorkspaceId!)}`,
          { cache: "no-store" },
        )
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          if (!cancelled) {
            setError(json.error || "Failed to load budget settings")
            setLoadedWorkspaceId(activeWorkspaceId)
          }
          return
        }
        if (cancelled) return
        setError(null)
        setDailyEnabled(Boolean(json.dailyEnabled))
        if (typeof json.dailyTokenLimit === "number") setDailyTokenLimit(json.dailyTokenLimit)
        if (typeof json.dailyCostLimit === "number") setDailyCostLimit(json.dailyCostLimit)
        setMonthlyEnabled(Boolean(json.monthlyEnabled))
        if (typeof json.monthlyTokenLimit === "number") setMonthlyTokenLimit(json.monthlyTokenLimit)
        if (typeof json.monthlyCostLimit === "number") setMonthlyCostLimit(json.monthlyCostLimit)
        if (typeof json.warningThreshold === "number") setWarningThreshold(json.warningThreshold)
        if (json.usage) {
          setDailyTokensUsed(Number(json.usage.dailyTokens ?? 0))
          setMonthlyCostUsed(Number(json.usage.monthlyCost ?? 0))
        }
        setLoadedWorkspaceId(activeWorkspaceId)
      } catch {
        if (!cancelled) {
          setError("Network error loading budget configuration")
          setLoadedWorkspaceId(activeWorkspaceId)
        }
      }
    }
    void loadBudget()
    return () => {
      cancelled = true
    }
  }, [activeWorkspaceId])

  const loading = Boolean(activeWorkspaceId) && loadedWorkspaceId !== activeWorkspaceId

  const handleSave = async () => {
    if (!activeWorkspaceId || saving) return
    setSaving(true)
    setError(null)
    setSavedNotice(false)
    try {
      const payload = {
        dailyEnabled,
        dailyTokenLimit: Math.max(0, Math.round(Number(dailyTokenLimit) || 0)),
        dailyCostLimit: Math.max(0, Number(dailyCostLimit) || 0),
        monthlyEnabled,
        monthlyTokenLimit: Math.max(0, Math.round(Number(monthlyTokenLimit) || 0)),
        monthlyCostLimit: Math.max(0, Number(monthlyCostLimit) || 0),
        warningThreshold: Math.min(100, Math.max(1, Number(warningThreshold) || 80)),
      }

      const res = await fetch(
        `/api/usage/budget?workspaceId=${encodeURIComponent(activeWorkspaceId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Failed to save budget settings")
        return
      }
      setSavedNotice(true)
      setTimeout(() => setSavedNotice(false), 3000)
    } catch {
      setError("Network error saving budget settings")
    } finally {
      setSaving(false)
    }
  }

  const dailyPercent =
    dailyTokenLimit > 0 ? Math.min(100, (dailyTokensUsed / dailyTokenLimit) * 100) : 0
  const monthlyPercent =
    monthlyCostLimit > 0 ? Math.min(100, (monthlyCostUsed / monthlyCostLimit) * 100) : 0

  const getProgressColor = (percent: number) => {
    if (percent >= warningThreshold) return "bg-red-500"
    if (percent >= warningThreshold * 0.75) return "bg-yellow-500"
    return "bg-emerald-500"
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading budget settings...
      </div>
    )
  }

  return (
    <div className="space-y-8 text-zinc-100">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Budget &amp; Limits</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Configure hard token and spending caps enforced across chats, comparisons, and research.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="bg-zinc-950 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-lg">Daily Token Usage</CardTitle>
            <CardDescription>UTC day spend across this workspace</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-zinc-400">{dailyTokensUsed.toLocaleString()} tokens</span>
              <span className="font-medium text-zinc-200">
                {dailyEnabled ? `${dailyTokenLimit.toLocaleString()} limit` : "No daily cap"}
              </span>
            </div>
            <Progress
              value={dailyPercent}
              className="h-2 bg-zinc-800"
              indicatorClassName={getProgressColor(dailyPercent)}
            />
            <p className="text-xs text-zinc-500 text-right">{dailyPercent.toFixed(1)}%</p>
          </CardContent>
        </Card>

        <Card className="bg-zinc-950 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-lg">Monthly Cost Usage</CardTitle>
            <CardDescription>Estimated spend this UTC month</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-zinc-400">${monthlyCostUsed.toFixed(4)}</span>
              <span className="font-medium text-zinc-200">
                {monthlyEnabled ? `$${monthlyCostLimit.toFixed(2)} limit` : "No monthly cap"}
              </span>
            </div>
            <Progress
              value={monthlyPercent}
              className="h-2 bg-zinc-800"
              indicatorClassName={getProgressColor(monthlyPercent)}
            />
            <p className="text-xs text-zinc-500 text-right">{monthlyPercent.toFixed(1)}%</p>
          </CardContent>
        </Card>
      </div>

      <Card className="bg-zinc-950 border-zinc-800">
        <CardHeader>
          <CardTitle>Usage Limits Configuration</CardTitle>
          <CardDescription>
            When enabled, new generation jobs are blocked once limits are reached.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-8">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
              <div>
                <Label className="text-base text-zinc-200">Daily Limits</Label>
                <p className="text-sm text-zinc-500">Reset at midnight UTC</p>
              </div>
              <Switch checked={dailyEnabled} onCheckedChange={setDailyEnabled} />
            </div>

            <div className={cn("grid gap-4 md:grid-cols-2", !dailyEnabled && "opacity-50")}>
              <div className="space-y-2">
                <Label htmlFor="daily-tokens">Token Limit</Label>
                <div className="relative">
                  <Input
                    id="daily-tokens"
                    type="number"
                    min={0}
                    disabled={!dailyEnabled}
                    value={dailyTokenLimit}
                    onChange={(e) => setDailyTokenLimit(Number(e.target.value))}
                    className="bg-zinc-900 border-zinc-800 focus-visible:ring-indigo-500 pr-16"
                  />
                  <div className="absolute inset-y-0 right-3 flex items-center text-xs text-zinc-500 pointer-events-none">
                    tokens
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="daily-cost">Cost Limit</Label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-3 flex items-center text-zinc-500 pointer-events-none">
                    $
                  </div>
                  <Input
                    id="daily-cost"
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!dailyEnabled}
                    value={dailyCostLimit}
                    onChange={(e) => setDailyCostLimit(Number(e.target.value))}
                    className="bg-zinc-900 border-zinc-800 pl-7 focus-visible:ring-indigo-500"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
              <div>
                <Label className="text-base text-zinc-200">Monthly Limits</Label>
                <p className="text-sm text-zinc-500">Reset on the 1st of each month UTC</p>
              </div>
              <Switch checked={monthlyEnabled} onCheckedChange={setMonthlyEnabled} />
            </div>

            <div className={cn("grid gap-4 md:grid-cols-2", !monthlyEnabled && "opacity-50")}>
              <div className="space-y-2">
                <Label htmlFor="monthly-tokens">Token Limit</Label>
                <div className="relative">
                  <Input
                    id="monthly-tokens"
                    type="number"
                    min={0}
                    disabled={!monthlyEnabled}
                    value={monthlyTokenLimit}
                    onChange={(e) => setMonthlyTokenLimit(Number(e.target.value))}
                    className="bg-zinc-900 border-zinc-800 focus-visible:ring-indigo-500 pr-16"
                  />
                  <div className="absolute inset-y-0 right-3 flex items-center text-xs text-zinc-500 pointer-events-none">
                    tokens
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="monthly-cost">Cost Limit</Label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-3 flex items-center text-zinc-500 pointer-events-none">
                    $
                  </div>
                  <Input
                    id="monthly-cost"
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!monthlyEnabled}
                    value={monthlyCostLimit}
                    onChange={(e) => setMonthlyCostLimit(Number(e.target.value))}
                    className="bg-zinc-900 border-zinc-800 pl-7 focus-visible:ring-indigo-500"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-zinc-800">
            <Label htmlFor="warning-threshold" className="text-base">
              Warning Threshold
            </Label>
            <p className="text-sm text-zinc-500">
              Highlight usage bars once consumption reaches this percentage.
            </p>
            <div className="flex items-center gap-3 max-w-xs">
              <Input
                id="warning-threshold"
                type="number"
                value={warningThreshold}
                onChange={(e) => setWarningThreshold(Number(e.target.value))}
                max={100}
                min={1}
                className="bg-zinc-900 border-zinc-800 focus-visible:ring-indigo-500 w-24"
              />
              <span className="text-zinc-400">%</span>
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex justify-between border-t border-zinc-800 pt-6">
          <div className="flex items-center text-sm text-zinc-400">
            {savedNotice ? (
              <span className="flex items-center text-emerald-400 gap-1.5">
                <CheckCircle2 className="h-4 w-4" /> Budget preferences saved
              </span>
            ) : (
              <>
                <AlertCircle className="mr-2 h-4 w-4 text-zinc-500" />
                Changes apply immediately to worker checks
              </>
            )}
          </div>
          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !activeWorkspaceId}
            className="bg-indigo-600 text-white hover:bg-indigo-500"
          >
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="mr-2 h-4 w-4" />
                Save Preferences
              </>
            )}
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
