"use client"

import * as React from "react"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { AlertCircle, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const DEFAULT_NAMES: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  groq: "Groq",
  deepseek: "DeepSeek",
  openrouter: "OpenRouter",
  cerebras: "Cerebras",
  ollama: "Ollama (Local)",
  lmstudio: "LM Studio (Local)",
  custom: "",
}

const DEFAULT_BASE_URLS: Record<string, string> = {
  ollama: "http://localhost:11434/v1",
  lmstudio: "http://localhost:1234/v1",
}

export function AddProviderDialog({
  children,
  onCreated,
}: {
  children: React.ReactNode
  onCreated?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [type, setType] = useState("openai")
  const [name, setName] = useState("OpenAI")
  const [baseUrl, setBaseUrl] = useState("")
  const [error, setError] = useState("")

  const handleTypeChange = (value: string) => {
    setType(value)
    setName(DEFAULT_NAMES[value] ?? "")
    setBaseUrl(DEFAULT_BASE_URLS[value] ?? "")
    setError("")
  }

  const handleSave = async () => {
    if (!name.trim()) {
      setError("Provider name is required")
      return
    }
    if (type === "custom" && !baseUrl.trim()) {
      setError("Base URL is required for custom providers")
      return
    }

    setLoading(true)
    setError("")

    try {
      const res = await fetch("/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          name: name.trim(),
          baseUrl: baseUrl.trim() || undefined,
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || "Failed to add provider")
      }

      setOpen(false)
      onCreated?.()
      router.push(`/settings/providers/${data.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="bg-zinc-950 border-zinc-800 text-zinc-100 sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Add AI Provider</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Select a provider type and configure endpoint settings.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-3">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="provider-type">Provider Type</Label>
            <Select value={type} onValueChange={handleTypeChange}>
              <SelectTrigger id="provider-type" className="bg-zinc-900 border-zinc-800">
                <SelectValue placeholder="Select provider type" />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-800 text-zinc-100">
                <SelectItem value="openai">OpenAI</SelectItem>
                <SelectItem value="anthropic">Anthropic</SelectItem>
                <SelectItem value="google">Google</SelectItem>
                <SelectItem value="groq">Groq</SelectItem>
                <SelectItem value="deepseek">DeepSeek</SelectItem>
                <SelectItem value="openrouter">OpenRouter</SelectItem>
                <SelectItem value="cerebras">Cerebras</SelectItem>
                <SelectItem value="ollama">Ollama (Local)</SelectItem>
                <SelectItem value="lmstudio">LM Studio (Local)</SelectItem>
                <SelectItem value="custom">Custom (OpenAI-Compatible)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="provider-name">Display Name</Label>
            <Input
              id="provider-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. My OpenAI Workspace"
              className="bg-zinc-900 border-zinc-800"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="provider-url">
              Base URL {type === "custom" ? "(Required)" : "(Optional)"}
            </Label>
            <Input
              id="provider-url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={
                DEFAULT_BASE_URLS[type] || "https://api.example.com/v1"
              }
              className="bg-zinc-900 border-zinc-800"
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={loading}
            onClick={() => void handleSave()}
            className="bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Create Provider
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
