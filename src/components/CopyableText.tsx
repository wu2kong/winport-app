import CopyButton from './CopyButton'

interface CopyableTextProps {
  value: string
  display?: string
  mono?: boolean
  className?: string
  inline?: boolean
}

export default function CopyableText({
  value,
  display,
  mono,
  className = '',
  inline = false,
}: CopyableTextProps) {
  const text = display ?? value

  if (inline) {
    return (
      <span className={`inline-flex items-center gap-1 ${className}`}>
        <span className={mono ? 'font-mono text-xs' : ''}>{text}</span>
        <CopyButton value={value} />
      </span>
    )
  }

  return (
    <div className={`flex items-start gap-1 min-w-0 ${className}`}>
      <span
        className={`flex-1 break-all ${
          mono ? 'font-mono text-xs text-fluent-text' : 'text-fluent-text'
        }`}
      >
        {text}
      </span>
      <CopyButton value={value} className="mt-0.5" />
    </div>
  )
}

interface CopyableFieldProps {
  label: string
  value: string
  mono?: boolean
}

export function CopyableField({ label, value, mono }: CopyableFieldProps) {
  return (
    <div>
      <p className="text-xs text-fluent-textTertiary mb-1">{label}</p>
      <CopyableText value={value} mono={mono} />
    </div>
  )
}
