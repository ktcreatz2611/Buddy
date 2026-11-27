"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Activity,
  Trash2,
  Plus,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { CredentialForm } from "@/components/settings/credential-form"
import { ModelTable, type ModelData } from "@/components/settings/model-table"
import { type ProviderData } from "@/components/settings/provider-card"
import { useWorkspace } from "@/components/providers/workspace-provider"

interface CredentialSummary {
  id: string
  label: string | null
  createdAt: string
}

export default function ProviderDetailPage() {
  const params = useParams()
  const providerId = params.id as string
  const { activeWorkspaceId } = useWorkspace()

  const [provider, setProvider] = React.useState<ProviderData | null>(null)
  const [baseUrl, setBaseUrl] = React.useState<string | null>(null)
  const [models, setModels] = React.useState<ModelData[]>([])
  const [credentials, setCredentials] = React.useState<CredentialSummary[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [savingCred, setSavingCred] = React.useState(false)
  const [checkingHealth, setCheckingHealth] = React.useState(false)
  const [healthStatus, setHealthStatus] = React.useState<{
    healthy: boolean
    latencyMs?: number
    error?: string
  } | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const [showAddModel, setShowAddModel] = React.useState(false)
  const [newModelId, setNewModelId] = React.useState("")
  const [newModelName, setNewModelName] = React.useState("")
  const [addingModel, setAddingModel] = React.useState(false)

  const loadProvider = React.useCallback(async () => {
    try {
      const provRes = await fetch(`/api/providers/${providerId}`, { cache: "no-store" })
      if (!provRes.ok) {
        setProvider(null)
        return
      }
      setError(null)
      const data = await provRes.json()
      setBaseUrl(data.baseUrl ?? null)
      setProvider({
        id: data.id,
        name: data.name,
        type: data.type,
        enabled: data.isEnabled ?? true,
        configured: false,
        modelCount: data.models?.length ?? 0,
        health: "unknown",
      })
      if (Array.isArray(data.models)) {
        setModels(
          data.models.map((m: Record<string, unknown>) => ({
            id: String(m.id),
            modelId: String(m.modelId || m.id),
            name: String(m.name),
            contextWindow: Number(m.maxContextTokens || 0),
            maxOutput: Number(m.maxOutputTokens || 0),
            inputPrice: Number(m.inputPricePerMToken || 0),
            outputPrice: Number(m.outputPricePerMToken || 0),
            enabled: Boolean(m.isEnabled),
          })),
        )
      }
    } catch {
      setError("Failed to load provider details")
    } finally {
      setIsLoading(false)
    }
  }, [providerId])

  const loadCredentials = React.useCallback(async () => {
    if (!activeWorkspaceId) return
    try {
      const credRes = await fetch(
        `/api/providers/${providerId}/credentials?workspaceId=${encodeURIComponent(activeWorkspaceId)}`,
        { cache: "no-store" },
      )
      if (credRes.ok) {
        const list = (await credRes.json()) as CredentialSummary[]
        setCredentials(Array.isArray(list) ? list : [])
      }
    } catch {
      // non-fatal
    }
  }, [providerId, activeWorkspaceId])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await loadProvider()
    }
    void run()
    return () => {
      active = false
    }
  }, [loadProvider])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await loadCredentials()
    }
    void run()
    return () => {
      active = false
    }
  }, [loadCredentials])

  const handleSaveCredential = async (label: string, key: string) => {
    if (!activeWorkspaceId) {
      setError("No active workspace found")
      return
    }
    setSavingCred(true)
    setError(null)
    try {
      const res = await fetch(`/api/providers/${providerId}/credentials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          apiKey: key,
          label: label || undefined,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Failed to save API key")
        return
      }
      await loadCredentials()
      setHealthStatus(null)
    } catch {
      setError("Network error saving credential")
    } finally {
      setSavingCred(false)
    }
  }

  const handleDeleteCredential = async (credentialId: string) => {
    setError(null)
    try {
      const res = await fetch(
        `/api/providers/${providerId}/credentials/${credentialId}`,
        { method: "DELETE" },
      )
      if (!res.ok) {
        setError("Failed to delete credential")
        return
      }
      setCredentials((prev) => prev.filter((c) => c.id !== credentialId))
      setHealthStatus(null)
    } catch {
      setError("Network error deleting credential")
    }
  }

  const handleToggleProvider = async (enabled: boolean) => {
    if (!provider) return
    const prev = provider.enabled
    setProvider({ ...provider, enabled })
    try {
      const res = await fetch(`/api/providers/${providerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: enabled }),
      })
      if (!res.ok) {
        setProvider((p) => (p ? { ...p, enabled: prev } : p))
        setError("Failed to update provider status")
      }
    } catch {
      setProvider((p) => (p ? { ...p, enabled: prev } : p))
    }
  }

  const handleToggleModel = async (id: string, enabled: boolean) => {
    const snapshot = models
    setModels((curr) => curr.map((m) => (m.id === id ? { ...m, enabled } : m)))
    try {
      const res = await fetch(`/api/providers/${providerId}/models/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: enabled }),
      })
      if (!res.ok) {
        setModels(snapshot)
        setError("Failed to toggle model status")
      }
    } catch {
      setModels(snapshot)
      setError("Network error updating model")
    }
  }

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newModelId.trim() || !newModelName.trim() || addingModel) return
    setAddingModel(true)
    setError(null)
    try {
      const res = await fetch(`/api/providers/${providerId}/models`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: newModelId.trim(),
          name: newModelName.trim(),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || "Failed to add model")
        return
      }
      setNewModelId("")
      setNewModelName("")
      setShowAddModel(false)
      await loadProvider()
    } catch {
      setError("Network error adding model")
    } finally {
      setAddingModel(false)
    }
  }

  const handleHealthCheck = async () => {
    if (!activeWorkspaceId || checkingHealth) return
    setCheckingHealth(true)
    setError(null)
    try {
      const res = await fetch(`/api/providers/${providerId}/health`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: activeWorkspaceId }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setHealthStatus({ healthy: false, error: json.error || "Health check failed" })
        return
      }
      setHealthStatus({
        healthy: Boolean(json.healthy),
        latencyMs: typeof json.latencyMs === "number" ? json.latencyMs : undefined,
        error: typeof json.error === "string" ? json.error : undefined,
      })
    } catch {
      setHealthStatus({ healthy: false, error: "Network error checking health" })
    } finally {
      setCheckingHealth(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-zinc-400 p-8">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading provider details...
      </div>
    )
  }

  if (!provider) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="gap-2 -ml-3 text-zinc-400 hover:text-zinc-100">
          <Link href="/settings/providers">
            <ArrowLeft className="h-4 w-4" />
            Back to Providers
          </Link>
        </Button>
        <div className="text-center py-12 border border-dashed border-zinc-800 rounded-lg text-zinc-400">
          Provider not found.
        </div>
      </div>
    )
  }

  const hasCredential = credentials.length > 0

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-zinc-400 hover:text-zinc-100"
          >
            <Link href="/settings/providers" aria-label="Back to Providers">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-50">{provider.name}</h1>
            <p className="text-zinc-400 text-sm capitalize">
              {provider.type} Provider{baseUrl ? ` · ${baseUrl}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-zinc-300">
            <span>Enabled</span>
            <Switch checked={provider.enabled} onCheckedChange={handleToggleProvider} />
          </div>
          {hasCredential && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={checkingHealth}
              onClick={() => void handleHealthCheck()}
              className="border-zinc-800"
            >
              {checkingHealth ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Activity className="h-3.5 w-3.5 mr-1.5" />
              )}
              Test Connection
            </Button>
          )}
        </div>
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

      {healthStatus && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
            healthStatus.healthy
              ? "border-emerald-900/60 bg-emerald-950/30 text-emerald-300"
              : "border-red-900/60 bg-red-950/30 text-red-300"
          }`}
        >
          <span>
            {healthStatus.healthy
              ? "Connection healthy — credentials verified."
              : `Connection check failed: ${healthStatus.error || "Unknown error"}`}
          </span>
          {healthStatus.latencyMs !== undefined && (
            <span className="text-xs font-mono opacity-80">{healthStatus.latencyMs}ms</span>
          )}
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-lg font-medium text-zinc-100">API Credentials</h2>

        {hasCredential ? (
          <div className="space-y-2">
            <div className="flex gap-3 rounded-lg border p-3.5 bg-emerald-500/10 text-emerald-300 border-emerald-500/40 text-sm">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>
                {credentials.length} encrypted credential(s) configured for this workspace.
              </span>
            </div>
            <div className="divide-y divide-zinc-800 rounded-md border border-zinc-800 bg-zinc-900/40">
              {credentials.map((cred) => (
                <div
                  key={cred.id}
                  className="flex items-center justify-between px-4 py-2.5 text-sm"
                >
                  <div>
                    <p className="font-medium text-zinc-200">{cred.label || "Default Key"}</p>
                    <p className="text-xs text-zinc-500">
                      Added {new Date(cred.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove credential"
                    onClick={() => void handleDeleteCredential(cred.id)}
                    className="h-8 w-8 text-zinc-400 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex gap-3 rounded-lg border p-4 bg-amber-500/10 text-amber-300 border-amber-500/40">
            <AlertCircle className="h-5 w-5 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <h5 className="font-medium leading-none tracking-tight">Setup Required</h5>
              <div className="text-sm opacity-90">
                Add an API key below before sending chat or comparison requests with this provider.
              </div>
            </div>
          </div>
        )}

        <CredentialForm onSave={handleSaveCredential} saving={savingCred} />
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-medium text-zinc-100">Available Models</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Enable, disable, or register custom models for this provider.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAddModel((v) => !v)}
            className="border-zinc-800"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            Add Model
          </Button>
        </div>

        {showAddModel && (
          <form
            onSubmit={handleAddModel}
            className="grid sm:grid-cols-3 gap-3 p-4 rounded-lg border border-zinc-800 bg-zinc-900/50 items-end"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-model-id" className="text-xs">
                Model ID (API Key)
              </Label>
              <Input
                id="new-model-id"
                value={newModelId}
                onChange={(e) => setNewModelId(e.target.value)}
                placeholder="e.g. gpt-4o-mini or llama3.2"
                className="bg-zinc-950 border-zinc-800 h-9"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-model-name" className="text-xs">
                Display Name
              </Label>
              <Input
                id="new-model-name"
                value={newModelName}
                onChange={(e) => setNewModelName(e.target.value)}
                placeholder="e.g. GPT-4o Mini"
                className="bg-zinc-950 border-zinc-800 h-9"
                required
              />
            </div>
            <Button
              type="submit"
              disabled={addingModel}
              className="h-9 bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {addingModel && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Model
            </Button>
          </form>
        )}

        <ModelTable models={models} onToggle={handleToggleModel} />
      </div>
    </div>
  )
}
