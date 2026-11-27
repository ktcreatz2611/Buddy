"use client"

import * as React from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import rehypeHighlight from "rehype-highlight"
import rehypeKatex from "rehype-katex"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Copy, Check } from "lucide-react"

interface MessageContentProps {
  content: string
  className?: string
}

function extractTextFromReactNode(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return ""
  }
  if (typeof node === "string" || typeof node === "number") {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromReactNode).join("")
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromReactNode(node.props.children)
  }
  return ""
}

const REMARK_PLUGINS = [remarkGfm, remarkMath]
const REHYPE_PLUGINS = [rehypeHighlight, rehypeKatex]

export const MessageContent = React.memo(function MessageContent({
  content,
  className,
}: MessageContentProps) {
  return (
    <div className={cn("prose prose-invert max-w-none break-words", className)}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={{
          pre({ children }) {
            return <>{children}</>
          },
          code(props) {
            const { children, className: codeClassName, ...rest } = props
            const match = /language-([\w-]+)/.exec(codeClassName || "")
            const isBlock = Boolean(match) || Boolean(codeClassName?.includes("hljs"))

            if (!isBlock) {
              return (
                <code
                  className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[0.85em] font-mono text-zinc-200"
                  {...rest}
                >
                  {children}
                </code>
              )
            }

            const rawValue = extractTextFromReactNode(children).replace(/\n$/, "")
            return (
              <CodeBlock language={match?.[1]} className={codeClassName} rawText={rawValue}>
                {children}
              </CodeBlock>
            )
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})

interface CodeBlockProps {
  language?: string
  className?: string
  rawText: string
  children: React.ReactNode
}

function CodeBlock({ language, className, rawText, children }: CodeBlockProps) {
  const [isCopied, setIsCopied] = React.useState(false)

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(rawText)
      setIsCopied(true)
      setTimeout(() => setIsCopied(false), 2000)
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="relative my-3 rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden not-prose">
      <div className="flex items-center justify-between px-3.5 py-2 text-xs text-zinc-400 bg-zinc-900/70 border-b border-zinc-800">
        <span className="font-mono uppercase tracking-wider text-[11px]">{language || "code"}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs text-zinc-400 hover:text-zinc-100"
          onClick={copyToClipboard}
        >
          {isCopied ? (
            <>
              <Check className="h-3 w-3 mr-1 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3 mr-1" />
              Copy
            </>
          )}
        </Button>
      </div>
      <div className="overflow-x-auto p-4">
        <pre className="m-0 bg-transparent p-0">
          <code className={cn("text-sm font-mono leading-relaxed hljs", className)}>
            {children}
          </code>
        </pre>
      </div>
    </div>
  )
}
