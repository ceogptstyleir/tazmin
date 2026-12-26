'use client'

export function PrintButton({ label = 'چاپ' }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="btn-primary h-10 px-4 text-xs">
      {label}
    </button>
  )
}
