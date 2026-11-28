import type { ReactNode } from 'react'
import { ArrowRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * The main button of the sign-in cards: a pill. A small arrow opens up beside the label when the pointer or keyboard focus reaches it,
 * and a spinner shows while the request runs.
 */
export function AuthSubmit({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <Button type="submit" size="lg" disabled={busy || disabled} className="group/cta w-full rounded-full">
      {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
      {children}
      {/* Hidden until the pointer or keyboard focus reaches the button, then the arrow opens up beside the label and nudges forward. */}
      {!busy && (
        <span
          aria-hidden="true"
          className="-ms-2 inline-flex w-0 overflow-hidden opacity-0 transition-[width,margin,opacity] duration-200 ease-out group-hover/cta:ms-0 group-hover/cta:w-4 group-hover/cta:opacity-100 group-focus-visible/cta:ms-0 group-focus-visible/cta:w-4 group-focus-visible/cta:opacity-100 motion-reduce:transition-none rtl:rotate-180"
        >
          <ArrowRight className="-translate-x-1 transition-transform duration-200 ease-out group-hover/cta:translate-x-0 group-focus-visible/cta:translate-x-0 motion-reduce:transition-none" />
        </span>
      )}
    </Button>
  )
}
