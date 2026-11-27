"use client"

import * as React from "react"

export interface WorkspaceSummary {
  id: string
  name: string
  slug: string
  description?: string | null
}

export interface ProjectSummary {
  id: string
  workspaceId: string
  name: string
  description?: string | null
}

export interface ConversationSummary {
  id: string
  projectId: string
  title: string
  activeLeafId?: string | null
  updatedAt: string
}

export interface WorkspaceUser {
  id: string
  name?: string | null
  email?: string | null
}

interface WorkspaceContextValue {
  user: WorkspaceUser | null
  workspaces: WorkspaceSummary[]
  activeWorkspaceId: string | null
  setActiveWorkspaceId: (id: string) => void
  projects: ProjectSummary[]
  activeProjectId: string | null
  setActiveProjectId: (id: string) => void
  conversations: ConversationSummary[]
  loading: boolean
  error: string | null
  refreshWorkspaces: () => Promise<void>
  refreshConversations: () => Promise<void>
  createConversation: (title?: string) => Promise<ConversationSummary | null>
  deleteConversation: (id: string) => Promise<boolean>
  upsertConversation: (conv: Partial<ConversationSummary> & { id: string }) => void
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(null)

export function useWorkspace(): WorkspaceContextValue {
  const ctx = React.useContext(WorkspaceContext)
  if (!ctx) {
    throw new Error("useWorkspace must be used within WorkspaceProvider")
  }
  return ctx
}

export function WorkspaceProvider({
  initialUser,
  children,
}: {
  initialUser: WorkspaceUser | null
  children: React.ReactNode
}) {
  const [workspaces, setWorkspaces] = React.useState<WorkspaceSummary[]>([])
  const [activeWorkspaceId, setActiveWorkspaceIdState] = React.useState<string | null>(null)
  const [projects, setProjects] = React.useState<ProjectSummary[]>([])
  const [activeProjectId, setActiveProjectIdState] = React.useState<string | null>(null)
  const [conversations, setConversations] = React.useState<ConversationSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const loadProjectsAndConversations = React.useCallback(async (workspaceId: string) => {
    try {
      const projRes = await fetch(`/api/projects?workspaceId=${encodeURIComponent(workspaceId)}`)
      if (!projRes.ok) {
        setProjects([])
        setActiveProjectIdState(null)
        setConversations([])
        return
      }
      const projJson = await projRes.json()
      const projectList: ProjectSummary[] = Array.isArray(projJson?.data) ? projJson.data : []
      setProjects(projectList)

      const storedProjId =
        typeof window !== "undefined" ? window.localStorage.getItem(`buddy:project:${workspaceId}`) : null
      const chosenProject =
        projectList.find((p) => p.id === storedProjId) ?? projectList[0] ?? null
      setActiveProjectIdState(chosenProject?.id ?? null)

      if (chosenProject) {
        const convRes = await fetch(`/api/conversations?projectId=${encodeURIComponent(chosenProject.id)}`)
        if (convRes.ok) {
          const convJson = await convRes.json()
          setConversations(Array.isArray(convJson?.data) ? convJson.data : [])
        } else {
          setConversations([])
        }
      } else {
        setConversations([])
      }
    } catch {
      setError("Failed to load projects")
    }
  }, [])

  const fetchWorkspacesData = React.useCallback(async () => {
    try {
      const wsRes = await fetch("/api/workspaces")
      if (!wsRes.ok) {
        setError("Failed to load workspaces")
        setLoading(false)
        return
      }
      const wsJson = await wsRes.json()
      const wsList: WorkspaceSummary[] = Array.isArray(wsJson?.data) ? wsJson.data : []
      setWorkspaces(wsList)

      const storedWsId =
        typeof window !== "undefined" ? window.localStorage.getItem("buddy:workspace") : null
      const chosenWs = wsList.find((w) => w.id === storedWsId) ?? wsList[0] ?? null
      const wsId = chosenWs?.id ?? null
      setActiveWorkspaceIdState(wsId)
      setError(null)

      if (wsId) {
        await loadProjectsAndConversations(wsId)
      }
    } catch {
      setError("Network error while loading workspace")
    } finally {
      setLoading(false)
    }
  }, [loadProjectsAndConversations])

  const refreshWorkspaces = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    await fetchWorkspacesData()
  }, [fetchWorkspacesData])

  React.useEffect(() => {
    let active = true
    const init = async () => {
      await fetchWorkspacesData()
      if (!active) return
    }
    void init()
    return () => {
      active = false
    }
  }, [fetchWorkspacesData])

  const setActiveWorkspaceId = React.useCallback(
    (id: string) => {
      setActiveWorkspaceIdState(id)
      if (typeof window !== "undefined") {
        window.localStorage.setItem("buddy:workspace", id)
      }
      void loadProjectsAndConversations(id)
    },
    [loadProjectsAndConversations],
  )

  const setActiveProjectId = React.useCallback(
    async (id: string) => {
      setActiveProjectIdState(id)
      if (activeWorkspaceId && typeof window !== "undefined") {
        window.localStorage.setItem(`buddy:project:${activeWorkspaceId}`, id)
      }
      try {
        const convRes = await fetch(`/api/conversations?projectId=${encodeURIComponent(id)}`)
        if (convRes.ok) {
          const convJson = await convRes.json()
          setConversations(Array.isArray(convJson?.data) ? convJson.data : [])
        }
      } catch {
        // non-fatal
      }
    },
    [activeWorkspaceId],
  )

  const refreshConversations = React.useCallback(async () => {
    if (!activeProjectId) return
    try {
      const res = await fetch(`/api/conversations?projectId=${encodeURIComponent(activeProjectId)}`)
      if (res.ok) {
        const json = await res.json()
        setConversations(Array.isArray(json?.data) ? json.data : [])
      }
    } catch {
      // non-fatal
    }
  }, [activeProjectId])

  const createConversation = React.useCallback(
    async (title = "New Conversation"): Promise<ConversationSummary | null> => {
      if (!activeProjectId) return null
      try {
        const res = await fetch("/api/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: activeProjectId, title }),
        })
        if (!res.ok) return null
        const json = await res.json()
        const newConv: ConversationSummary | undefined = json?.data
        if (!newConv) return null
        setConversations((prev) => [newConv, ...prev.filter((c) => c.id !== newConv.id)])
        return newConv
      } catch {
        return null
      }
    },
    [activeProjectId],
  )

  const deleteConversation = React.useCallback(async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" })
      if (!res.ok) return false
      setConversations((prev) => prev.filter((c) => c.id !== id))
      return true
    } catch {
      return false
    }
  }, [])

  const upsertConversation = React.useCallback(
    (conv: Partial<ConversationSummary> & { id: string }) => {
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.id === conv.id)
        if (idx === -1) {
          const item: ConversationSummary = {
            id: conv.id,
            projectId: conv.projectId ?? activeProjectId ?? "",
            title: conv.title ?? "New Conversation",
            activeLeafId: conv.activeLeafId ?? null,
            updatedAt: conv.updatedAt ?? new Date().toISOString(),
          }
          return [item, ...prev]
        }
        const updated = { ...prev[idx], ...conv }
        const rest = prev.filter((c) => c.id !== conv.id)
        return [updated, ...rest]
      })
    },
    [activeProjectId],
  )

  const value = React.useMemo<WorkspaceContextValue>(
    () => ({
      user: initialUser,
      workspaces,
      activeWorkspaceId,
      setActiveWorkspaceId,
      projects,
      activeProjectId,
      setActiveProjectId,
      conversations,
      loading,
      error,
      refreshWorkspaces,
      refreshConversations,
      createConversation,
      deleteConversation,
      upsertConversation,
    }),
    [
      initialUser,
      workspaces,
      activeWorkspaceId,
      setActiveWorkspaceId,
      projects,
      activeProjectId,
      setActiveProjectId,
      conversations,
      loading,
      error,
      refreshWorkspaces,
      refreshConversations,
      createConversation,
      deleteConversation,
      upsertConversation,
    ],
  )

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
