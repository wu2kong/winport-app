import { useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { copyText } from '../utils/clipboard'

interface CopyButtonProps {
  value: string
  title?: string
  className?: string
  size?: number
}

export default function CopyButton({
  value,
  title = '复制',
  className = '',
  size = 14,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const canCopy = !!value && value !== '—' && value !== '未检测到'

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!canCopy) return
    const ok = await copyText(value)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }
  }

  if (!canCopy) return null

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? '已复制' : title}
      className={`inline-flex items-center justify-center p-1 rounded text-slate-400 hover:text-blue-500 hover:bg-blue-50 transition-colors shrink-0 ${className}`}
    >
      {copied ? <Check size={size} className="text-green-500" /> : <Copy size={size} />}
    </button>
  )
}
