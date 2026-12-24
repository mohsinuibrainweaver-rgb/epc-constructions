import { useEffect, useMemo, useRef, useState, type ReactNode, type DragEvent as ReactDragEvent } from 'react'
import { Check, ChevronRight, FolderInput, FolderOpen, FolderPlus, Images, LayoutGrid, List, ListFilter, Loader2, MousePointerClick, Pencil, Plus, ReceiptText, SearchX, Trash2 } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import audioFileIcon from '@/assets/file-types/audio.svg'
import excelFileIcon from '@/assets/file-types/excel.svg'
import defaultFileIcon from '@/assets/file-types/file.svg'
import pdfFileIcon from '@/assets/file-types/pdf.svg'
import powerpointFileIcon from '@/assets/file-types/powerpoint.svg'
import videoFileIcon from '@/assets/file-types/video.svg'
import wordFileIcon from '@/assets/file-types/word.svg'
import zipFileIcon from '@/assets/file-types/zip.svg'
import { useApp } from '@/app/AppContext'
import { EmptyState, PageHeader } from '@/components/common'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FileDialog } from '@/components/FileDialog'
import { FileViewer, useFileBlob } from '@/components/FileViewer'
import { FILE_DRAG_TYPE, FolderCard, FolderNameDialog, MoveToFolderDialog, folderErrorKey } from '@/components/FolderUI'
import { MediaGalleryDialog, type GalleryFile } from '@/components/PaymentAttachmentsDialog'
import { useToast } from '@/components/Toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dropdown } from '@/components/ui/dropdown'
import { ViewTabs } from '@/components/ui/tabs'
import { createFolder, deleteAttachment, deleteFile, deleteFolder, moveFilesToFolder, renameFolder, restoreAttachment, restoreFile, restoreFolder } from '@/db/actions'
import { useFiles, useFolders, usePayments, usePhases, useProjectAttachments } from '@/db/hooks'
import { DOC_TYPES, MAX_FILE_BYTES, type Attachment, type DocType, type FileKind, type Payment, type ProjectFile } from '@/db/types'
import type { Key } from '@/i18n/en'
import { fileSize, formatDate, formatTime, money } from '@/lib/format'
import { filesFromTransfer, sortFiles } from '@/lib/files'
import { useObjectUrl } from '@/lib/image'
import { attachmentMime, extOfName, isAudioType, isVideoType, PAYMENT_ACCEPT } from '@/lib/media'
import { documentItems, documentPhaseId, itemPhaseId, photoItems, receiptAsFile } from '@/lib/receipts'
import { MediaPreview } from '@/components/FilePreview'
import { ensureAttachmentBlob, ensureFileBlob } from '@/sync/engine'

type DeleteTarget = { id: string; title: string; recordType: 'projectFile' | 'attachment' }
const WHOLE_PROJECT = '__whole-project__'

const targetKey = (target: DeleteTarget) => `${target.recordType}:${target.id}`

function DocumentTypeIcon({ name, mime }: { name?: string; mime?: string }) {
  const ext = extOfName(name)
  const type = (mime ?? '').toLowerCase()
  let src = defaultFileIcon

  if (ext === 'pdf' || type === 'application/pdf') src = pdfFileIcon
  else if (['doc', 'docx', 'odt', 'rtf'].includes(ext) || type.includes('word') || type.includes('opendocument.text') || type.includes('rtf')) src = wordFileIcon
  else if (['xls', 'xlsx', 'ods', 'csv'].includes(ext) || type.includes('excel') || type.includes('spreadsheet') || type === 'text/csv') src = excelFileIcon
  else if (['ppt', 'pptx'].includes(ext) || type.includes('powerpoint') || type.includes('presentation')) src = powerpointFileIcon
  else if (ext === 'zip' || type === 'application/zip') src = zipFileIcon
  else if (isAudioType(mime)) src = audioFileIcon
  else if (isVideoType(mime)) src = videoFileIcon

  return <img src={src} alt="" aria-hidden="true" className="size-11 shrink-0 object-contain" />
}

function SelectableFileButton({
  selecting,
  selected,
  onOpen,
  onSelect,
  className,
  children,
}: {
  selecting: boolean
  selected: boolean
  onOpen: () => void
  onSelect: () => void
  className: string
  children: ReactNode
}) {
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pointerStart = useRef<{ x: number; y: number } | undefined>(undefined)
  const suppressClick = useRef(false)
  const longPressed = useRef(false)

  const clearOpen = () => {
    if (openTimer.current) clearTimeout(openTimer.current)
    openTimer.current = undefined
  }
  const clearHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current)
    holdTimer.current = undefined
  }

  useEffect(() => () => {
    clearOpen()
    clearHold()
  }, [])

  return (
    <button
      type="button"
      data-file-selectable
      aria-pressed={selecting ? selected : undefined}
      onClick={(event) => {
        if (suppressClick.current) {
          suppressClick.current = false
          return
        }
        if (selecting) {
          onSelect()
          return
        }
        if (event.detail > 1) {
          clearOpen()
          onSelect()
          return
        }
        clearOpen()
        openTimer.current = setTimeout(onOpen, 220)
      }}
      onDoubleClick={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' || selecting) return
        pointerStart.current = { x: event.clientX, y: event.clientY }
        longPressed.current = false
        clearHold()
        holdTimer.current = setTimeout(() => {
          longPressed.current = true
          suppressClick.current = true
          onSelect()
        }, 550)
      }}
      onPointerMove={(event) => {
        const start = pointerStart.current
        if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 10) return
        clearHold()
      }}
      onPointerUp={clearHold}
      onPointerCancel={clearHold}
      onContextMenu={(event) => {
        if (longPressed.current) event.preventDefault()
      }}
      className={`${className} ${selected ? 'ring-2 ring-primary ring-offset-2' : ''}`}
    >
      {children}
      {selecting && (
        <span
          aria-hidden="true"
          className={`absolute end-2 top-2 z-20 grid size-6 place-items-center rounded-full border-2 shadow-sm ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-white bg-black/45 text-transparent'}`}
        >
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      )}
    </button>
  )
}

function FileCardActions({ onEdit, onDelete, className = '' }: { onEdit?: () => void; onDelete?: () => void; className?: string }) {
  const { t } = useApp()
  return (
    <span className={`absolute z-20 flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/file:opacity-100 sm:group-focus-within/file:opacity-100 ${className}`}>
      {onEdit && (
        <Button type="button" size="icon-sm" variant="outline" className="bg-background/95 shadow-sm" aria-label={t('common.edit')} title={t('common.edit')} onClick={onEdit}>
          <Pencil aria-hidden="true" />
        </Button>
      )}
      {onDelete && (
        <Button type="button" size="icon-sm" variant="destructive" className="bg-background/95 shadow-sm" aria-label={t('common.delete')} title={t('common.delete')} onClick={onDelete}>
          <Trash2 aria-hidden="true" />
        </Button>
      )}
    </span>
  )
}

function PhotoTile({ file, onOpen, onSelect, onEdit, onDelete, selecting, selected, canManage, view }: { file: ProjectFile; onOpen: () => void; onSelect: () => void; onEdit: () => void; onDelete: () => void; selecting: boolean; selected: boolean; canManage: boolean; view: 'grid' | 'list' }) {
  const { lang } = useApp()
  const { blob } = useFileBlob(file)
  const url = useObjectUrl(blob)
  return (
    <span className="group/file relative block min-w-0">
      <SelectableFileButton selecting={selecting} selected={selected} onOpen={onOpen} onSelect={onSelect}
        className={`group relative w-full min-w-0 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${view === 'grid' ? 'grid gap-1.5' : 'flex items-center gap-3 p-2 pe-24'}`}>
        <span className={`relative block shrink-0 overflow-hidden rounded-xl border bg-muted ${view === 'grid' ? 'aspect-square' : 'size-20'}`}>
          {url ? (
            <MediaPreview url={url} blob={blob} className="transition-transform group-hover:scale-105" />
          ) : (
            <Loader2 aria-hidden="true" className="absolute inset-0 m-auto size-5 animate-spin text-muted-foreground" />
          )}
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className="truncate text-sm font-semibold">{file.title}</span>
          <span className="tabular text-xs text-muted-foreground">{formatTime(new Date(file.createdAt), lang)}</span>
        </span>
      </SelectableFileButton>
      {canManage && !selecting && <FileCardActions className={view === 'grid' ? 'end-2 top-2' : 'end-3 top-1/2 -translate-y-1/2'} onEdit={onEdit} onDelete={onDelete} />}
    </span>
  )
}

/** A receipt photo attached to a payment: the picture, a "Receipt" tag, and what it was for. */
function ReceiptTile({ attachment, payment, onOpen, onSelect, onEdit, onDelete, selecting, selected, view }: { attachment: Attachment; payment: Payment; onOpen: () => void; onSelect: () => void; onEdit?: () => void; onDelete?: () => void; selecting: boolean; selected: boolean; view: 'grid' | 'list' }) {
  const { t, lang } = useApp()
  // A receipt another phone uploaded is downloaded the first time it is shown.
  const [fetched, setFetched] = useState<Blob>()
  useEffect(() => {
    if (!attachment.blob) void ensureAttachmentBlob(attachment).then(setFetched)
  }, [attachment])
  const blob = attachment.blob ?? fetched
  const url = useObjectUrl(blob)
  return (
    <span className="group/file relative block min-w-0">
      <SelectableFileButton selecting={selecting} selected={selected} onOpen={onOpen} onSelect={onSelect}
        className={`group relative w-full min-w-0 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${view === 'grid' ? 'grid gap-1.5' : 'flex items-center gap-3 p-2 pe-24'}`}>
        <span className={`relative block shrink-0 overflow-hidden rounded-xl border bg-muted ${view === 'grid' ? 'aspect-square' : 'size-20'}`}>
          {url ? (
            <MediaPreview url={url} blob={blob} className="transition-transform group-hover:scale-105" />
          ) : (
            <Loader2 aria-hidden="true" className="absolute inset-0 m-auto size-5 animate-spin text-muted-foreground" />
          )}
          <Badge variant="neutral" className="absolute start-1.5 top-1.5 bg-background/90 shadow-sm">
            <ReceiptText aria-hidden="true" />
            {t('files.receipt')}
          </Badge>
        </span>
        <span className="grid min-w-0">
          <span className="truncate text-sm font-semibold">{payment.purpose}</span>
          <span className="tabular truncate text-xs text-muted-foreground">{money(payment.amount)}</span>
          <span className="tabular text-xs text-muted-foreground">{formatTime(new Date(attachment.createdAt), lang)}</span>
        </span>
      </SelectableFileButton>
      {(onEdit || onDelete) && !selecting && <FileCardActions className={view === 'grid' ? 'end-2 top-2' : 'end-3 top-1/2 -translate-y-1/2'} onEdit={onEdit} onDelete={onDelete} />}
    </span>
  )
}

const PHOTO_PAGE = 60

export function Files() {
  const { t, lang, project, phaseName, can } = useApp()
  const navigate = useNavigate()
  const toast = useToast()
  const allFiles = useFiles(project?.id)
  const folders = useFolders(project?.id)
  const [params, setParams] = useSearchParams()
  // The open folder lives in the address (?folder=id), so Back, a refresh and a shared link all land in the same place.
  const openFolder = folders.find((f) => f.id === params.get('folder'))
  const openFolderId = openFolder?.id
  // Files are in the open folder, or (outside any folder) in the main list. A payment's receipts only show in the main list.
  const files = useMemo(() => allFiles.filter((f) => (f.folderId ?? null) === (openFolderId ?? null)), [allFiles, openFolderId])
  const folderCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const f of allFiles) if (f.folderId) m.set(f.folderId, (m.get(f.folderId) ?? 0) + 1)
    return m
  }, [allFiles])
  const payments = usePayments(project?.id)
  const receipts = useProjectAttachments(project?.id)
  const phases = usePhases(project?.id)
  const [kind, setKind] = useState<FileKind>('photo')
  // Only this many photos are drawn at first, so a project with hundreds stays quick on a phone; "Show more" adds the next batch.
  const [visiblePhotos, setVisiblePhotos] = useState(PHOTO_PAGE)
  const [phase, setPhase] = useState('')
  // Photos are what was uploaded here plus the receipt photos attached to payments; this narrows to one of the two.
  const [source, setSource] = useState<'' | 'progress' | 'receipt'>('')
  const [docType, setDocType] = useState<'' | DocType>('')
  const [viewingMediaId, setViewingMediaId] = useState<string>()
  const [viewing, setViewing] = useState<ProjectFile | undefined>()
  const [viewingReceipt, setViewingReceipt] = useState<{ attachment: Attachment; payment: Payment } | undefined>()
  const [editing, setEditing] = useState<ProjectFile | undefined>()
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [view, setViewState] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem('epc.files.view') === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const [selecting, setSelecting] = useState(false)
  const [selectedTargets, setSelectedTargets] = useState<Record<string, DeleteTarget>>({})
  const [deleting, setDeleting] = useState<DeleteTarget[]>([])
  const [adding, setAdding] = useState(false)
  const [addingFiles, setAddingFiles] = useState<File[]>([])
  const [addingToFolder, setAddingToFolder] = useState<string>()
  const [folderDialog, setFolderDialog] = useState<'new' | 'rename'>()
  const [moving, setMoving] = useState(false)
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState(false)
  const moveAfterCreate = useRef(false)
  const [draggingFiles, setDraggingFiles] = useState(false)
  const [dropHeight, setDropHeight] = useState(0)
  const pageDragDepth = useRef(0)
  const filesAreaRef = useRef<HTMLDivElement>(null)
  const canManageFiles = can('manageFiles')
  const canEditPayments = can('viewLedger') && can('editPayments')

  useEffect(() => setVisiblePhotos(PHOTO_PAGE), [phase, source])

  useEffect(() => {
    if (!canManageFiles || adding || editing || viewing || viewingReceipt || deleting.length > 0) return
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')
    const overDialog = (event: DragEvent) => event.target instanceof Element && Boolean(event.target.closest('[role="dialog"]'))
    const reset = () => {
      pageDragDepth.current = 0
      setDraggingFiles(false)
    }
    const updateDropHeight = () => {
      const area = filesAreaRef.current
      if (!area) return
      const rect = area.getBoundingClientRect()
      const visibleHeight = window.innerHeight - Math.max(0, rect.top) - 8
      setDropHeight(Math.max(0, Math.min(rect.height, visibleHeight)))
    }
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event) || overDialog(event)) return
      event.preventDefault()
      pageDragDepth.current += 1
      updateDropHeight()
      setDraggingFiles(true)
    }
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event) || overDialog(event)) return
      event.preventDefault()
      updateDropHeight()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    }
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return
      pageDragDepth.current = Math.max(0, pageDragDepth.current - 1)
      if (pageDragDepth.current === 0) reset()
    }
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event) || overDialog(event)) return
      event.preventDefault()
      const dropped = filesFromTransfer(event.dataTransfer)
      reset()
      const { ok, rejected } = sortFiles(dropped, { accept: PAYMENT_ACCEPT, maxBytes: MAX_FILE_BYTES, multiple: true })
      rejected.forEach(({ file, reason }) => toast.show({
        kind: 'warning',
        message: reason === 'size' ? t('files.tooBigMax', { name: file.name, max: fileSize(MAX_FILE_BYTES) }) : t('drop.badType', { name: file.name }),
      }))
      if (ok.length === 0) return
      // Dropped on a folder card: those files go in that folder. Dropped anywhere else: in the open folder, or the main list.
      const onFolder = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-folder-drop]')?.dataset.folderDrop : undefined
      setAddingToFolder(onFolder ?? openFolderId)
      setAddingFiles(ok)
      setAdding(true)
    }
    document.addEventListener('dragenter', onDragEnter)
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('dragleave', onDragLeave)
    document.addEventListener('drop', onDrop)
    return () => {
      document.removeEventListener('dragenter', onDragEnter)
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('dragleave', onDragLeave)
      document.removeEventListener('drop', onDrop)
      reset()
    }
  }, [adding, canManageFiles, deleting.length, editing, openFolderId, t, toast, viewing, viewingReceipt])

  const phaseLabel = useMemo(() => new Map(phases.map((p) => [p.id, phaseName(p)])), [phases, phaseName])
  const items = useMemo(() => photoItems(files, openFolderId ? [] : receipts, payments), [files, receipts, payments, openFolderId])
  // Documents are what was uploaded here plus the documents (PDF, Word, Excel ...) attached to payments.
  const docs = useMemo(() => documentItems(files, openFolderId ? [] : receipts, payments), [files, receipts, payments, openFolderId])
  const photoRows = items.filter((i) => {
    const itemPhase = itemPhaseId(i)
    const matchesPhase = !phase || (phase === WHOLE_PROJECT ? !itemPhase : itemPhase === phase)
    return (!source || (source === 'progress') === (i.kind === 'progress')) && matchesPhase
  })
  const galleryFiles: GalleryFile[] = photoRows.map((item) =>
    item.kind === 'progress'
      ? {
          id: item.file.id,
          name: item.file.name,
          title: item.file.title,
          blob: item.file.blob,
          path: item.file.path,
          mime: item.file.mime,
          deletable: can('manageFiles'),
          recordType: 'projectFile',
          loadBlob: () => ensureFileBlob(item.file),
        }
      : {
          id: item.attachment.id,
          name: item.attachment.name,
          title: item.payment.purpose,
          subtitle: money(item.payment.amount),
          blob: item.attachment.blob,
          path: item.attachment.path,
          mime: attachmentMime(item.attachment),
          paymentId: item.payment.id,
          deletable: can('manageFiles'),
          recordType: 'attachment',
          loadBlob: () => ensureAttachmentBlob(item.attachment),
        },
  )
  const docRows = docs.filter((d) => {
    const itemPhase = documentPhaseId(d)
    const matchesPhase = !phase || (phase === WHOLE_PROJECT ? !itemPhase : itemPhase === phase)
    return matchesPhase && (!docType || (d.kind === 'upload' && d.file.docType === docType))
  })
  const total = kind === 'photo' ? items.length : docs.length
  const shownCount = kind === 'photo' ? photoRows.length : docRows.length
  const photoCount = items.length
  const docCount = docs.length
  const hasBoth = items.some((i) => i.kind === 'receipt') && items.some((i) => i.kind === 'progress')
  /** The second dropdown (photos from the site or receipts, or the kind of document) only exists sometimes. */
  const hasSecondFilter = (kind === 'photo' && hasBoth) || kind === 'document'
  const activeFilterCount = Number(Boolean(phase)) + Number(Boolean(kind === 'photo' ? source : docType))

  /** Pictures grouped by the day they were taken (a receipt: the day of its payment), newest day first. */
  const byDay = useMemo(() => {
    const m = new Map<string, typeof photoRows>()
    for (const i of photoRows.slice(0, visiblePhotos)) m.set(i.date, [...(m.get(i.date) ?? []), i])
    return [...m.entries()]
  }, [photoRows, visiblePhotos])

  const toggleTarget = (target: DeleteTarget) => {
    setSelecting(true)
    setSelectedTargets((current) => {
      const key = targetKey(target)
      const next = { ...current }
      if (next[key]) delete next[key]
      else next[key] = target
      return next
    })
  }

  const clearSelection = () => {
    setSelecting(false)
    setSelectedTargets({})
  }

  const goToFolder = (id?: string) => {
    clearSelection()
    setMobileFiltersOpen(false)
    setParams(id ? { folder: id } : {}, { replace: false })
  }

  const saveFolder = async (name: string) => {
    if (!project) return
    if (folderDialog === 'rename' && openFolder) {
      await renameFolder(openFolder.id, name)
      toast.show({ kind: 'success', message: t('files.folderRenamed') })
      return
    }
    const id = await createFolder(project.id, name)
    toast.show({ kind: 'success', message: t('files.folderCreated') })
    if (moveAfterCreate.current) {
      moveAfterCreate.current = false
      await moveSelected(id)
    }
  }

  /** Moves the uploaded files among these ids (receipts are not movable) and says how many went. */
  const moveIds = async (ids: string[], folderId: string | null, receiptsLeft = 0) => {
    try {
      await moveFilesToFolder(ids, folderId)
    } catch (e) {
      toast.show({ kind: 'warning', message: t(folderErrorKey(e)) })
      return
    }
    toast.show({ kind: 'success', message: t(receiptsLeft ? 'files.movedReceipts' : 'files.moved', { count: ids.length }) })
  }

  const moveSelected = async (folderId: string | null) => {
    const ids = selectedList.filter((x) => x.recordType === 'projectFile').map((x) => x.id)
    setMoving(false)
    clearSelection()
    await moveIds(ids, folderId, selectedList.length - ids.length)
  }

  /** A drag that starts on a photo or document: it takes the whole selection along when the dragged one is part of it. */
  const startFileDrag = (event: ReactDragEvent, id: string) => {
    const chosen = selectedList.filter((x) => x.recordType === 'projectFile').map((x) => x.id)
    const ids = chosen.includes(id) ? chosen : [id]
    event.dataTransfer.setData(FILE_DRAG_TYPE, JSON.stringify(ids))
    event.dataTransfer.effectAllowed = 'move'
  }

  const removeFolder = async () => {
    const folder = openFolder
    setConfirmDeleteFolder(false)
    if (!folder) return
    const back = await deleteFolder(folder.id)
    goToFolder(undefined)
    toast.show({
      kind: 'info',
      message: t('files.folderDeleted'),
      actionLabel: t('common.undo'),
      onAction: () => void restoreFolder(folder.id, back).catch((e) => toast.show({ kind: 'warning', message: t(folderErrorKey(e)) })),
    })
  }

  useEffect(() => {
    if (!selecting) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setSelecting(false)
      setSelectedTargets({})
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-file-selectable], [data-file-selection-control], [role="dialog"]')) return
      setSelecting(false)
      setSelectedTargets({})
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [selecting])

  const remove = async (targets: DeleteTarget[]) => {
    if (!targets.length) return
    setDeleting([])
    setViewing(undefined)
    setViewingReceipt(undefined)
    setViewingMediaId(undefined)
    clearSelection()
    await Promise.all(targets.map((target) => target.recordType === 'attachment' ? deleteAttachment(target.id) : deleteFile(target.id)))
    toast.show({
      kind: 'info',
      message: targets.length === 1 ? t('files.deleted') : t('files.deletedCount', { count: targets.length }),
      actionLabel: t('common.undo'),
      onAction: () => void Promise.all(targets.map((target) => target.recordType === 'attachment' ? restoreAttachment(target.id) : restoreFile(target.id))),
    })
  }

  // The viewer shows the latest version of the row, so an edit is visible straight away.
  const current = viewing ? files.find((f) => f.id === viewing.id) ?? viewing : undefined
  const selectedList = Object.values(selectedTargets)
  const setView = (next: 'grid' | 'list') => {
    setViewState(next)
    try {
      localStorage.setItem('epc.files.view', next)
    } catch {
      // The view still changes for this visit when browser storage is unavailable.
    }
  }
  const viewButtons = (
    <span role="group" aria-label={t('files.view')} className="inline-flex shrink-0 rounded-control bg-muted p-1">
      <Button type="button" size="icon-sm" variant={view === 'grid' ? 'outline' : 'ghost'} className={view === 'grid' ? 'bg-background shadow-sm' : undefined} aria-label={t('files.gridView')} aria-pressed={view === 'grid'} title={t('files.gridView')} onClick={() => setView('grid')}>
        <LayoutGrid aria-hidden="true" />
      </Button>
      <Button type="button" size="icon-sm" variant={view === 'list' ? 'outline' : 'ghost'} className={view === 'list' ? 'bg-background shadow-sm' : undefined} aria-label={t('files.listView')} aria-pressed={view === 'list'} title={t('files.listView')} onClick={() => setView('list')}>
        <List aria-hidden="true" />
      </Button>
    </span>
  )

  return (
    <div className="relative grid min-w-0 content-start gap-4 sm:gap-6">
      <PageHeader
        title={t('nav.files')}
        actions={
          can('manageFiles') ? selecting ? (
            <>
              <Button data-file-selection-control variant="outline" onClick={clearSelection}>{t('common.cancel')}</Button>
              <Button data-file-selection-control variant="outline" disabled={!selectedList.some((x) => x.recordType === 'projectFile')} onClick={() => setMoving(true)}>
                <FolderInput aria-hidden="true" />
                {t('files.moveToFolder')}
              </Button>
              <Button data-file-selection-control variant="destructive" disabled={selectedList.length === 0} onClick={() => setDeleting(selectedList)}>
                <Trash2 aria-hidden="true" />
                {t('files.deleteSelected', { count: selectedList.length })}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setSelecting(true)}><MousePointerClick aria-hidden="true" />{t('files.select')}</Button>
              {!openFolder && <Button variant="outline" onClick={() => setFolderDialog('new')}><FolderPlus aria-hidden="true" />{t('files.newFolder')}</Button>}
              <Button variant="secondary" onClick={() => { setAddingFiles([]); setAddingToFolder(openFolderId); setAdding(true) }}><Plus aria-hidden="true" />{t('files.add')}</Button>
            </>
          ) : undefined
        }
      />

      {openFolder && (
        <nav aria-label={t('files.folders')} className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <ol className="flex min-w-0 items-center gap-1 text-lg font-semibold">
            <li>
              <button type="button" onClick={() => goToFolder(undefined)} className="inline-flex min-h-11 items-center rounded-md px-1 text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                {t('files.allFiles')}
              </button>
            </li>
            <li aria-hidden="true"><ChevronRight className="size-5 text-muted-foreground rtl:rotate-180" /></li>
            <li aria-current="page" className="min-w-0 truncate">{openFolder.name}</li>
          </ol>
          {canManageFiles && (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setFolderDialog('rename')}><Pencil aria-hidden="true" />{t('files.renameFolder')}</Button>
              <Button variant="outline" onClick={() => setConfirmDeleteFolder(true)}><Trash2 aria-hidden="true" />{t('files.deleteFolder')}</Button>
            </div>
          )}
        </nav>
      )}

      <div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 sm:grid-cols-[auto_1fr_1fr_auto] sm:gap-3">
          <ViewTabs
            size="default"
            className="min-w-0 max-sm:w-full"
            label={t('files.kind')}
            value={kind}
            onValueChange={(v) => { clearSelection(); setKind(v as FileKind) }}
            tabs={[
              {
                value: 'photo',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {t('files.photos')}
                    <Badge variant="neutral" className="min-w-5 bg-background px-1.5 text-[11px] tabular-nums shadow-xs">{photoCount}</Badge>
                  </span>
                ),
              },
              {
                value: 'document',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {t('files.documents')}
                    <Badge variant="neutral" className="min-w-5 bg-background px-1.5 text-[11px] tabular-nums shadow-xs">{docCount}</Badge>
                  </span>
                ),
              },
            ]}
          />
          <div className="flex items-center gap-1.5 sm:hidden">
            {viewButtons}
            <Button
              type="button"
              variant={mobileFiltersOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
              size="icon"
              className="relative"
              aria-label={t('files.filters')}
              aria-expanded={mobileFiltersOpen}
              aria-controls="file-filters"
              onClick={() => setMobileFiltersOpen((open) => !open)}
            >
              <ListFilter aria-hidden="true" />
              {activeFilterCount > 0 && (
                <span className="absolute -end-1 -top-1 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground">
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </div>
          <div id="file-filters" className={`${mobileFiltersOpen ? 'grid' : 'hidden'} col-span-2 grid-cols-2 gap-2.5 sm:contents`}>
            <Dropdown className={hasSecondFilter ? undefined : 'max-sm:col-span-2'} aria-label={t('files.phase')} value={phase} onChange={(e) => setPhase(e.target.value)}>
              <option value="">{t('files.allPhases')}</option>
              <option value={WHOLE_PROJECT}>{t('files.noPhase')}</option>
              {phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {phaseName(p)}
                </option>
              ))}
            </Dropdown>
            {kind === 'photo' && hasBoth && (
              <Dropdown aria-label={t('files.source')} value={source} onChange={(e) => setSource(e.target.value as '' | 'progress' | 'receipt')}>
                <option value="">{t('files.srcAll')}</option>
                <option value="progress">{t('files.srcProgress')}</option>
                <option value="receipt">{t('files.srcReceipts')}</option>
              </Dropdown>
            )}
            {kind === 'document' && (
              <Dropdown aria-label={t('files.docType')} value={docType} onChange={(e) => setDocType(e.target.value as '' | DocType)}>
                <option value="">{t('files.allTypes')}</option>
                {DOC_TYPES.map((d) => (
                  <option key={d} value={d}>
                    {t(`ftype.${d}` as Key)}
                  </option>
                ))}
              </Dropdown>
            )}
          </div>
          <div className="hidden sm:col-start-4 sm:block">{viewButtons}</div>
        </div>
      </div>

      <div ref={filesAreaRef} className="relative min-w-0">
        {!openFolder && folders.length > 0 && (
          <section aria-label={t('files.folders')} className="mb-6">
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {folders.map((f) => (
                <li key={f.id} className="min-w-0">
                  <FolderCard
                    folder={f}
                    count={folderCounts.get(f.id) ?? 0}
                    canDrop={canManageFiles}
                    onOpen={() => goToFolder(f.id)}
                    onDropStored={(ids) => { clearSelection(); void moveIds(ids, f.id) }}
                    onDropNative={() => undefined}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      {draggingFiles && (
        <div aria-hidden="true" style={{ height: dropHeight + 8 }} className="pointer-events-none absolute -inset-x-2 -top-2 z-40 rounded-xl border-2 border-dashed border-primary/80" />
      )}
      {total === 0 ? (
        <Card>
          <EmptyState
            icon={kind === 'photo' ? Images : FolderOpen}
            title={t(openFolder && photoCount + docCount === 0 ? 'files.folderEmptyTitle' : kind === 'photo' ? 'files.emptyPhotos' : 'files.emptyDocs')}
            body={t(openFolder && photoCount + docCount === 0 ? 'files.folderEmptyBody' : kind === 'photo' ? 'files.emptyPhotosBody' : 'files.emptyDocsBody')}
          />
        </Card>
      ) : shownCount === 0 ? (
        <Card>
          <EmptyState
            icon={SearchX}
            title={t('files.noMatch')}
            body={t('files.noMatchBody')}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setPhase('')
                  setDocType('')
                  setSource('')
                }}
              >
                {t('files.clearFilters')}
              </Button>
            }
          />
        </Card>
      ) : kind === 'photo' ? (
        <div className="grid gap-6">
          {byDay.map(([day, list]) => (
            <section key={day} aria-label={formatDate(day, lang)} className="grid gap-3">
              <h2 className="text-lg font-semibold">{formatDate(day, lang)}</h2>
              <ul className={view === 'grid' ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5' : 'overflow-hidden rounded-xl border bg-card divide-y shadow-sm'}>
                {list.map((i) => {
                  const target: DeleteTarget = i.kind === 'progress'
                    ? { id: i.file.id, title: i.file.title, recordType: 'projectFile' }
                    : { id: i.attachment.id, title: i.payment.purpose, recordType: 'attachment' }
                  const selected = Boolean(selectedTargets[targetKey(target)])
                  return (
                    <li key={i.id} className="min-w-0" draggable={canManageFiles && i.kind === 'progress'} onDragStart={(e) => i.kind === 'progress' && startFileDrag(e, i.file.id)}>
                      {i.kind === 'progress' ? (
                        <PhotoTile
                          file={i.file}
                          canManage={can('manageFiles')}
                          selecting={selecting}
                          selected={selected}
                          onSelect={() => toggleTarget(target)}
                          onOpen={() => setViewingMediaId(i.id)}
                          onEdit={() => setEditing(i.file)}
                          onDelete={() => setDeleting([target])}
                          view={view}
                        />
                      ) : (
                        <ReceiptTile
                          attachment={i.attachment}
                          payment={i.payment}
                          selecting={selecting}
                          selected={selected}
                          onSelect={() => toggleTarget(target)}
                          onOpen={() => setViewingMediaId(i.id)}
                          onEdit={canEditPayments ? () => navigate(`/payments/${i.payment.id}`) : undefined}
                          onDelete={canManageFiles ? () => setDeleting([target]) : undefined}
                          view={view}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          {photoRows.length > visiblePhotos && (
            <Button type="button" variant="outline" className="mx-auto min-h-11" onClick={() => setVisiblePhotos((n) => n + PHOTO_PAGE)}>
              {t('files.showMore', { count: photoRows.length - visiblePhotos })}
            </Button>
          )}
        </div>
      ) : (
        <Card className={view === 'grid' ? 'border-0 bg-transparent p-0 shadow-none' : 'gap-0 overflow-hidden py-0'}>
          <ul className={view === 'grid' ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3' : 'divide-y'}>
            {docRows.map((d) => {
              const phaseId = documentPhaseId(d)
              // A document attached to a payment is named after its payment and says which file it is; it opens with a link back to the payment.
              const title = d.kind === 'upload' ? d.file.title : d.payment.purpose
              const size = d.kind === 'upload' ? d.file.size : d.attachment.blob?.size
              const target: DeleteTarget = d.kind === 'upload'
                ? { id: d.file.id, title, recordType: 'projectFile' }
                : { id: d.attachment.id, title, recordType: 'attachment' }
              return (
                <li key={d.id} draggable={canManageFiles && d.kind === 'upload'} onDragStart={(e) => d.kind === 'upload' && startFileDrag(e, d.file.id)} className={`group/file relative ${view === 'grid' ? 'overflow-hidden rounded-xl border bg-card shadow-sm' : ''}`}>
                  <SelectableFileButton selecting={selecting} selected={Boolean(selectedTargets[targetKey(target)])} onSelect={() => toggleTarget(target)}
                    onOpen={() => (d.kind === 'upload' ? setViewing(d.file) : setViewingReceipt({ attachment: d.attachment, payment: d.payment }))}
                    className={`relative flex w-full items-center gap-3 p-4 pe-24 text-start transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${view === 'grid' ? 'min-h-28' : ''}`}>
                    <DocumentTypeIcon
                      name={d.kind === 'upload' ? d.file.name : d.attachment.name ?? d.attachment.path}
                      mime={d.kind === 'upload' ? d.file.mime : attachmentMime(d.attachment)}
                    />
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-semibold">{title}</span>
                        {d.kind === 'upload' && d.file.docType && (
                          <Badge className="border-primary/10 bg-primary/5 text-primary/80">
                            {t(`ftype.${d.file.docType}` as Key)}
                          </Badge>
                        )}
                      </span>
                      <span className="truncate text-sm text-muted-foreground">
                        {[d.kind === 'payment' && d.attachment.name, phaseId && phaseLabel.get(phaseId), formatDate(d.date, lang), formatTime(new Date(d.createdAt), lang), size ? fileSize(size) : ''].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {d.kind === 'payment' && (
                      <Badge variant="neutral">
                        <ReceiptText aria-hidden="true" />
                        {t('files.fromPayment')}
                      </Badge>
                    )}
                  </SelectableFileButton>
                  {(canManageFiles || (d.kind === 'payment' && canEditPayments)) && !selecting && (
                    <FileCardActions
                      className="end-3 top-1/2 -translate-y-1/2"
                      onEdit={d.kind === 'upload' ? (canManageFiles ? () => setEditing(d.file) : undefined) : (canEditPayments ? () => navigate(`/payments/${d.payment.id}`) : undefined)}
                      onDelete={canManageFiles ? () => setDeleting([target]) : undefined}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        </Card>
      )}
      </div>

      <MediaGalleryDialog
        open={Boolean(viewingMediaId)}
        files={galleryFiles}
        initialFileId={viewingMediaId}
        description={t('nav.files')}
        onClose={() => setViewingMediaId(undefined)}
        onDelete={(galleryFile: GalleryFile) => {
          if (galleryFile.recordType && can('manageFiles')) {
            setDeleting([{ id: galleryFile.id, title: galleryFile.title || galleryFile.name, recordType: galleryFile.recordType }])
          }
        }}
      />
      <FileViewer
        file={current}
        phaseLabel={current?.phaseId ? phaseLabel.get(current.phaseId) : undefined}
        onClose={() => setViewing(undefined)}
        onEdit={(f) => {
          setViewing(undefined)
          setEditing(f)
        }}
        onDelete={(file) => setDeleting([{ id: file.id, title: file.title, recordType: 'projectFile' }])}
      />
      {viewingReceipt && (
        <FileViewer
          file={receiptAsFile(viewingReceipt.attachment, viewingReceipt.payment)}
          phaseLabel={viewingReceipt.payment.phaseId ? phaseLabel.get(viewingReceipt.payment.phaseId) : undefined}
          fetchBlob={() => ensureAttachmentBlob(viewingReceipt.attachment)}
          openPayment={{ id: viewingReceipt.payment.id, amount: money(viewingReceipt.payment.amount) }}
          onClose={() => setViewingReceipt(undefined)}
          onEdit={() => {
            const paymentId = viewingReceipt.payment.id
            setViewingReceipt(undefined)
            navigate(`/payments/${paymentId}`)
          }}
          onDelete={(file) => setDeleting([{ id: file.id, title: file.title, recordType: 'attachment' }])}
        />
      )}
      <ConfirmDialog
        destructive
        open={deleting.length > 0}
        title={deleting.length > 1 ? t('files.deleteManyTitle', { count: deleting.length }) : t('files.deleteTitle', { name: deleting[0]?.title ?? '' })}
        description={deleting.length > 1 ? t('files.deleteManyConfirm', { count: deleting.length }) : t('files.deleteConfirm')}
        confirmLabel={t('common.delete')}
        onClose={() => setDeleting([])}
        onConfirm={() => void remove(deleting)}
      />
      {can('manageFiles') && (
        <FileDialog
          open={adding}
          initialFiles={addingFiles}
          folder={folders.find((f) => f.id === addingToFolder)}
          defaultPhaseId={phase && phase !== WHOLE_PROJECT ? phase : undefined}
          onClose={() => { setAdding(false); setAddingFiles([]); setAddingToFolder(undefined) }}
        />
      )}
      {canManageFiles && (
        <>
          <FolderNameDialog
            open={folderDialog !== undefined}
            title={folderDialog === 'rename' ? t('files.renameFolder') : t('files.newFolder')}
            saveLabel={folderDialog === 'rename' ? t('common.save') : t('files.create')}
            initial={folderDialog === 'rename' ? openFolder?.name : ''}
            onSave={saveFolder}
            onClose={() => { setFolderDialog(undefined); moveAfterCreate.current = false }}
          />
          <MoveToFolderDialog
            open={moving}
            count={selectedList.filter((x) => x.recordType === 'projectFile').length}
            folders={folders}
            currentId={openFolderId}
            onMove={(id) => void moveSelected(id)}
            onNewFolder={() => { moveAfterCreate.current = true; setMoving(false); setFolderDialog('new') }}
            onClose={() => setMoving(false)}
          />
          <ConfirmDialog
            open={confirmDeleteFolder}
            title={t('files.folderDeleteTitle')}
            description={t('files.folderDeleteBody')}
            confirmLabel={t('files.deleteFolder')}
            destructive
            onClose={() => setConfirmDeleteFolder(false)}
            onConfirm={() => void removeFolder()}
          />
        </>
      )}
      {can('manageFiles') && <FileDialog open={!!editing} file={editing} onClose={() => setEditing(undefined)} />}
    </div>
  )
}
