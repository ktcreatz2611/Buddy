"use client"

import * as React from "react"
import { Eye, EyeOff, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function CredentialForm({
  onSave,
  saving = false,
}: {
  onSave?: (label: string, key: string) => Promise<void> | void
  saving?: boolean
}) {
  const [label, setLabel] = React.useState("")
  const [key, setKey] = React.useState("")
  const [showKey, setShowKey] = React.useState(false)
  const [error, setError] = React.useState("")

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!key.trim()) {
      setError("API Key is required")
      return
    }
    setError("")
    await onSave?.(label.trim(), key.trim())
    setLabel("")
    setKey("")
  }

  return (
    <form
      onSubmit={handleSave}
      className="space-y-4 rounded-md border border-zinc-800 p-4 bg-zinc-900/50"
    >
      <div className="space-y-2">
        <Label htmlFor="cred-label">Label (Optional)</Label>
        <Input
          id="cred-label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Production Key"
          className="bg-zinc-950 border-zinc-800"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="cred-key">API Key</Label>
        <div className="relative">
          <Input
            id="cred-key"
            type={showKey ? "text" : "password"}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="sk-... (or 'local' for Ollama/LM Studio)"
            className="bg-zinc-950 border-zinc-800 pr-10"
          />
          <button
            type="button"
            aria-label={showKey ? "Hide API key" : "Show API key"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            onClick={() => setShowKey(!showKey)}
          >
            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
      <Button
        type="submit"
        disabled={saving}
        className="w-full bg-indigo-600 text-white hover:bg-indigo-500"
      >
        {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
        {saving ? "Encrypting & Saving..." : "Save Credential"}
      </Button>
    </form>
  )
}
