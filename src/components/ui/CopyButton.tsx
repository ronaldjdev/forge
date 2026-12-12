import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from '../icons'

type CopyState = 'idle' | 'copied' | 'error'

interface CopyButtonProps {
  text: string
  className?: string
  label?: string
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy path (non-secure contexts, older browsers).
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export function CopyButton({ text, className = '', label = 'Copiar comando' }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>('idle')
  const timeout = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timeout.current), [])

  async function handleCopy() {
    const ok = await copyText(text)
    setState(ok ? 'copied' : 'error')
    window.clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setState('idle'), 2000)
  }

  const message = state === 'copied' ? 'Copiado' : state === 'error' ? 'Error' : label

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={message}
      title={message}
      className={`group relative inline-flex shrink-0 cursor-pointer items-center justify-center border p-2 transition-colors ${
        state === 'copied'
          ? 'border-accent/60 bg-accent/15 text-accent'
          : state === 'error'
            ? 'border-red-400/60 bg-red-400/10 text-red-300'
            : 'border-accent/20 bg-dark text-light/50 hover:border-accent/50 hover:text-accent'
      } ${className}`}
    >
      {state === 'copied' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -top-8 right-0 whitespace-nowrap border border-accent/30 bg-dark px-2 py-1 font-mono text-[10px] text-accent transition-opacity ${
          state === 'idle' ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
        }`}
      >
        {message}
      </span>
      <span aria-live="polite" className="sr-only">
        {state === 'copied' ? 'Comando copiado al portapapeles' : state === 'error' ? 'No se pudo copiar el comando' : ''}
      </span>
    </button>
  )
}
