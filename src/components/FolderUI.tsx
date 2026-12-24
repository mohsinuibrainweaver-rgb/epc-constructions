import { useEffect, useState, type DragEvent } from 'react'
import { Folder as FolderIcon, FolderPlus } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Dialog, Field } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Folder } from '@/db/types'
import type { Key } from '@/i18n/en'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

/** A drawn folder: a darker back with its tab, a sheet of paper peeking out, and a lighter front with a soft shine. Takes its colour from the text colour. */
export function FolderArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 80" aria-hidden="true" className={className} fill="none">
      <defs>
        <linearGradient id="folder-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.34" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#000" stopOpacity="0.12" />
        </linearGradient>
      </defs>
      {/* back panel with the tab */}
      <path d="M6 14a6 6 0 0 1 6-6h20.5a6 6 0 0 1 4.6 2.15L42 16h42a6 6 0 0 1 6 6v46a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6V14Z" fill="currentColor" opacity="0.6" />
      {/* a sheet of paper */}
      <rect x="14" y="17" width="68" height="40" rx="4" fill="#fff" opacity="0.92" />
      <rect x="22" y="25" width="34" height="3.5" rx="1.75" fill="currentColor" opacity="0.25" />
      <rect x="22" y="33" width="46" height="3.5" rx="1.75" fill="currentColor" opacity="0.18" />
      {/* front panel */}
      <path d="M6 32a6 6 0 0 1 6-6h72a6 6 0 0 1 6 6v36a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6V32Z" fill="currentColor" />
      <path d="M6 32a6 6 0 0 1 6-6h72a6 6 0 0 1 6 6v36a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6V32Z" fill="url(#folder-shine)" />
      <path d="M12 26.75h72" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** What an in-page drag of already stored files carries (a drag of files from the computer carries 'Files' instead). */
export const FILE_DRAG_TYPE = 'application/x-epc-files'

export const folderErrorKey = (e: unknown): Key => {
  const code = (e as Error)?.message
  return code === 'duplicate' ? 'files.folderErrDuplicate' : code === 'missing' ? 'files.folderErrMissing' : 'files.folderErrEmpty'
}

/**
 * A folder on the Files page: a large button that opens it, and a drop target. Files dragged from the computer (all of them) or
 * photos and documents dragged from the page (the ones being dragged) are handed to the callbacks; a phone uses "Move to folder".
 */
export function FolderCard({
  folder,
  count,
  canDrop,
  onOpen,
  onDropStored,
  onDropNative,
}: {
  folder: Folder
  count: number
  canDrop: boolean
  onOpen: () => void
  onDropStored: (fileIds: string[]) => void
  onDropNative: (dt: DataTransfer) => void
}) {
  const { t, lang } = useApp()
  const [over, setOver] = useState(false)
  const made = new Date(folder.createdAt)
  const madeOn = formatDate(`${made.getFullYear()}-${String(made.getMonth() + 1).padStart(2, '0')}-${String(made.getDate()).padStart(2, '0')}`, lang)
  const accepts = (e: DragEvent) => canDrop && (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(FILE_DRAG_TYPE))
  return (
    <button
      type="button"
      data-folder-drop={canDrop ? folder.id : undefined}
      aria-label={t('files.openFolder', { name: folder.name })}
      onClick={onOpen}
      onDragEnter={(e) => accepts(e) && (e.preventDefault(), setOver(true))}
      onDragOver={(e) => {
        if (!accepts(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') ? 'copy' : 'move'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        setOver(false)
        if (!accepts(e)) return
        if (e.dataTransfer.types.includes(FILE_DRAG_TYPE)) {
          e.preventDefault()
          try {
            const ids = JSON.parse(e.dataTransfer.getData(FILE_DRAG_TYPE)) as string[]
            if (Array.isArray(ids) && ids.length) onDropStored(ids)
          } catch {
            /* not ours */
          }
        } else {
          // Files from the computer: the page-level drop handler opens the add dialog for this folder.
          onDropNative(e.dataTransfer)
        }
      }}
      className="group grid w-full min-w-0 gap-1.5 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {/* Same square as a photo thumbnail, so folders and pictures line up in one grid. */}
      <span
        className={cn(
          'relative grid aspect-square place-items-center overflow-hidden rounded-xl border bg-muted transition-colors group-hover:bg-muted/70',
          over && 'border-primary bg-primary/10 ring-2 ring-primary',
        )}
      >
        <FolderArt className="w-3/5 text-primary transition-transform group-hover:scale-105" />
        <Badge variant="neutral" className="absolute start-1.5 top-1.5 bg-background/90 shadow-sm tabular-nums">
          {count}
        </Badge>
        {over && <span className="absolute inset-x-2 bottom-2 rounded-md bg-primary px-2 py-1 text-center text-xs font-semibold text-primary-foreground">{t('files.dropHere')}</span>}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate text-sm font-semibold">{folder.name}</span>
        <span className="tabular text-xs text-muted-foreground">{t('files.folderCreatedOn', { date: madeOn })}</span>
      </span>
    </button>
  )
}

/** Asks for a folder's name (new folder, or rename). The caller does the saving and throws 'empty' or 'duplicate' to refuse. */
export function FolderNameDialog({
  open,
  title,
  initial = '',
  saveLabel,
  onSave,
  onClose,
}: {
  open: boolean
  title: string
  initial?: string
  saveLabel: string
  onSave: (name: string) => Promise<void>
  onClose: () => void
}) {
  const { t } = useApp()
  const [name, setName] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) {
      setName(initial)
      setError('')
      setBusy(false)
    }
  }, [open, initial])
  const submit = async () => {
    if (busy) return
    setBusy(true)
    try {
      await onSave(name)
      onClose()
    } catch (e) {
      setError(t(folderErrorKey(e)))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={busy} onClick={() => void submit()}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label={t('files.folderName')} error={error || undefined}>
          <Input
            autoFocus
            autoComplete="off"
            maxLength={80}
            placeholder={t('files.folderNamePh')}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
          />
        </Field>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  )
}

/** Picks where the selected files go: a folder, or back to the main list. Works with a tap, so it is the way to move files on a phone. */
export function MoveToFolderDialog({
  open,
  count,
  folders,
  currentId,
  onMove,
  onNewFolder,
  onClose,
}: {
  open: boolean
  count: number
  folders: Folder[]
  currentId?: string
  onMove: (folderId: string | null) => void
  onNewFolder: () => void
  onClose: () => void
}) {
  const { t } = useApp()
  const choices: { id: string | null; label: string }[] = [
    ...(currentId ? [{ id: null, label: t('files.moveMain') }] : []),
    ...folders.filter((f) => f.id !== currentId).map((f) => ({ id: f.id as string | null, label: f.name })),
  ]
  return (
    <Dialog
      open={open}
      title={t('files.moveTitle', { count })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onNewFolder}>
            <FolderPlus aria-hidden="true" />
            {t('files.newFolder')}
          </Button>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <ul className="grid gap-2">
        {choices.map((c) => (
          <li key={c.id ?? 'main'}>
            <button
              type="button"
              onClick={() => onMove(c.id)}
              className="flex min-h-12 w-full items-center gap-3 rounded-lg border bg-card px-3 text-start font-semibold hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <FolderIcon aria-hidden="true" className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 truncate">{c.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
