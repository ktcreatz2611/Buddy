import * as React from "react"
import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { AppShell } from "@/components/layout/app-shell"
import { WorkspaceProvider } from "@/components/providers/workspace-provider"

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode
}) {
  let session = null
  try {
    session = await auth()
  } catch {
    session = null
  }

  if (!session?.user?.id) {
    redirect("/login")
  }

  return (
    <WorkspaceProvider
      initialUser={{
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
      }}
    >
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  )
}
