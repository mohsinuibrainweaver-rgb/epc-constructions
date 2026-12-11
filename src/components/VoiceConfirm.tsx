import { AlertDialog } from 'radix-ui'
import { Check, Pencil } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Button } from '@/components/ui/button'

/**
 * "Is this right?" before a payment filled in by voice is saved: the main facts in large print, read from the form as it is now
 * (so anything the person corrected is what they see). It is an alert dialog: a screen reader announces it, and the focus starts on the
 * safe choice, going back to change something.
 */
export function VoiceConfirm({
  open,
  rows,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean
  rows: { label: string; value: string }[]
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useApp()
  return (
    <AlertDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-2xl border bg-background p-5 shadow-2xl duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none sm:max-w-md">
          <div className="grid gap-1">
            <AlertDialog.Title className="text-2xl leading-snug font-bold">{t('voice.confirmTitle')}</AlertDialog.Title>
            <AlertDialog.Description className="text-base text-muted-foreground">{t('voice.confirmBody')}</AlertDialog.Description>
          </div>
          <dl className="grid gap-2 rounded-xl bg-muted/60 p-4">
            {rows.map((r) => (
              <div key={r.label} className="grid gap-0.5">
                <dt className="text-sm text-muted-foreground">{r.label}</dt>
                <dd className="text-lg font-bold [overflow-wrap:anywhere]">{r.value}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-2">
            <Button type="button" size="lg" className="h-14 text-lg" disabled={busy} onClick={onConfirm}>
              <Check aria-hidden="true" />
              {t('voice.confirmYes')}
            </Button>
            <AlertDialog.Cancel asChild>
              <Button type="button" variant="outline" size="lg" className="h-14 text-lg" disabled={busy}>
                <Pencil aria-hidden="true" />
                {t('voice.confirmNo')}
              </Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
