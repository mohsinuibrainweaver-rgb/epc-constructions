import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, FileText, FolderOpen, Images, ListFilter, Loader2, Mic, Plus, ReceiptText, SearchX, Trash2 } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Dialog, EmptyState, PageHeader } from '@/components/common'
import { FileDialog } from '@/components/FileDialog'
import { FileViewer, useFileBlob } from '@/components/FileViewer'
import { MediaGalleryDialog, type GalleryFile } from '@/components/PaymentAttachmentsDialog'
import { useToast } from '@/components/Toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dropdown } from '@/components/ui/dropdown'
import { ViewTabs } from '@/components/ui/tabs'
import { deleteAttachment, deleteFile, restoreAttachment, restoreFile } from '@/db/actions'
import { useFiles, usePayments, usePhases, useProjectAttachments } from '@/db/hooks'
import { DOC_TYPES, type Attachment, type DocType, type FileKind, type Payment, type ProjectFile } from '@/db/types'
import type { Key } from '@/i18n/en'
import { fileSize, formatDate, money } from '@/lib/format'
import { useObjectUrl } from '@/lib/image'
import { attachmentMime, isAudio } from '@/lib/media'
import { documentItems, documentPhaseId, itemPhaseId, photoItems, receiptAsFile } from '@/lib/receipts'
import { MediaPreview } from '@/components/FilePreview'
import { ensureAttachmentBlob, ensureFileBlob } from '@/sync/engine'

type DeleteTarget = { id: string; title: string; recordType: 'projectFile' | 'attachment' }

const targetKey = (target: DeleteTarget) => `${target.recordType}:${target.id}`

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

function PhotoTile({ file, onOpen, onSelect, selecting, selected }: { file: ProjectFile; onOpen: () => void; onSelect: () => void; selecting: boolean; selected: boolean }) {
  const { blob } = useFileBlob(file)
  const url = useObjectUrl(blob)
  return (
    <SelectableFileButton selecting={selecting} selected={selected} onOpen={onOpen} onSelect={onSelect}
      className="group relative grid min-w-0 gap-1.5 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      <span className="relative block aspect-square overflow-hidden rounded-xl border bg-muted">
        {url ? (
          <MediaPreview url={url} blob={blob} className="transition-transform group-hover:scale-105" />
        ) : (
          <Loader2 aria-hidden="true" className="absolute inset-0 m-auto size-5 animate-spin text-muted-foreground" />
        )}
      </span>
      <span className="truncate text-sm font-semibold">{file.title}</span>
    </SelectableFileButton>
  )
}

/** A receipt photo attached to a payment: the picture, a "Receipt" tag, and what it was for. */
function ReceiptTile({ attachment, payment, onOpen, onSelect, selecting, selected }: { attachment: Attachment; payment: Payment; onOpen: () => void; onSelect: () => void; selecting: boolean; selected: boolean }) {
  const { t } = useApp()
  // A receipt another phone uploaded is downloaded the first time it is shown.
  const [fetched, setFetched] = useState<Blob>()
  useEffect(() => {
    if (!attachment.blob) void ensureAttachmentBlob(attachment).then(setFetched)
  }, [attachment])
  const blob = attachment.blob ?? fetched
  const url = useObjectUrl(blob)
  return (
    <SelectableFileButton selecting={selecting} selected={selected} onOpen={onOpen} onSelect={onSelect}
      className="group relative grid min-w-0 gap-1.5 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      <span className="relative block aspect-square overflow-hidden rounded-xl border bg-muted">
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
      </span>
    </SelectableFileButton>
  )
}

export function Files() {
  const { t, lang, project, phaseName, can } = useApp()
  const toast = useToast()
  const files = useFiles(project?.id)
  const payments = usePayments(project?.id)
  const receipts = useProjectAttachments(project?.id)
  const phases = usePhases(project?.id)
  const [kind, setKind] = useState<FileKind>('photo')
  const [phase, setPhase] = useState('')
  // Photos are what was uploaded here plus the receipt photos attached to payments; this narrows to one of the two.
  const [source, setSource] = useState<'' | 'progress' | 'receipt'>('')
  const [docType, setDocType] = useState<'' | DocType>('')
  const [viewingMediaId, setViewingMediaId] = useState<string>()
  const [viewing, setViewing] = useState<ProjectFile | undefined>()
  const [viewingReceipt, setViewingReceipt] = useState<{ attachment: Attachment; payment: Payment } | undefined>()
  const [editing, setEditing] = useState<ProjectFile | undefined>()
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selectedTargets, setSelectedTargets] = useState<Record<string, DeleteTarget>>({})
  const [deleting, setDeleting] = useState<DeleteTarget[]>([])
  const [adding, setAdding] = useState(false)

  const phaseLabel = useMemo(() => new Map(phases.map((p) => [p.id, phaseName(p)])), [phases, phaseName])
  const items = useMemo(() => photoItems(files, receipts, payments), [files, receipts, payments])
  // Documents are what was uploaded here plus the documents (PDF, Word, Excel ...) attached to payments.
  const docs = useMemo(() => documentItems(files, receipts, payments), [files, receipts, payments])
  const photoRows = items.filter((i) => (!source || (source === 'progress') === (i.kind === 'progress')) && (!phase || itemPhaseId(i) === phase))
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
  const docRows = docs.filter((d) => (!phase || documentPhaseId(d) === phase) && (!docType || (d.kind === 'upload' && d.file.docType === docType)))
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
    for (const i of photoRows) m.set(i.date, [...(m.get(i.date) ?? []), i])
    return [...m.entries()]
  }, [photoRows])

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

  return (
    <>
      <PageHeader
        title={t('nav.files')}
        actions={
          can('manageFiles') ? selecting ? (
            <>
              <Button data-file-selection-control variant="outline" onClick={clearSelection}>{t('common.cancel')}</Button>
              <Button data-file-selection-control variant="destructive" disabled={selectedList.length === 0} onClick={() => setDeleting(selectedList)}>
                <Trash2 aria-hidden="true" />
                {t('files.deleteSelected', { count: selectedList.length })}
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setAdding(true)}><Plus aria-hidden="true" />{t('files.add')}</Button>
              <Button variant="outline" onClick={() => setSelecting(true)}><Trash2 aria-hidden="true" />{t('files.deleteFiles')}</Button>
            </>
          ) : undefined
        }
      />

      <div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 sm:grid-cols-[auto_1fr_1fr] sm:gap-3">
          <ViewTabs
            size="default"
            className="min-w-0 max-sm:w-full"
            label={t('files.kind')}
            value={kind}
            onValueChange={(v) => { clearSelection(); setKind(v as FileKind) }}
            tabs={[
              { value: 'photo', label: `${t('files.photos')} (${photoCount})` },
              { value: 'document', label: `${t('files.documents')} (${docCount})` },
            ]}
          />
          <Button
            type="button"
            variant={mobileFiltersOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
            size="icon"
            className="relative sm:hidden"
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
          <div id="file-filters" className={`${mobileFiltersOpen ? 'grid' : 'hidden'} col-span-2 grid-cols-2 gap-2.5 sm:contents`}>
            <Dropdown className={hasSecondFilter ? undefined : 'max-sm:col-span-2'} aria-label={t('files.phase')} value={phase} onChange={(e) => setPhase(e.target.value)}>
              <option value="">{t('files.allPhases')}</option>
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
        </div>
      </div>

      {total === 0 ? (
        <Card>
          <EmptyState
            icon={kind === 'photo' ? Images : FolderOpen}
            title={t(kind === 'photo' ? 'files.emptyPhotos' : 'files.emptyDocs')}
            body={t(kind === 'photo' ? 'files.emptyPhotosBody' : 'files.emptyDocsBody')}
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
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {list.map((i) => {
                  const target: DeleteTarget = i.kind === 'progress'
                    ? { id: i.file.id, title: i.file.title, recordType: 'projectFile' }
                    : { id: i.attachment.id, title: i.payment.purpose, recordType: 'attachment' }
                  const selected = Boolean(selectedTargets[targetKey(target)])
                  return (
                    <li key={i.id} className="min-w-0">
                      {i.kind === 'progress' ? (
                        <PhotoTile file={i.file} selecting={selecting} selected={selected} onSelect={() => toggleTarget(target)} onOpen={() => setViewingMediaId(i.id)} />
                      ) : (
                        <ReceiptTile attachment={i.attachment} payment={i.payment} selecting={selecting} selected={selected} onSelect={() => toggleTarget(target)} onOpen={() => setViewingMediaId(i.id)} />
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <ul className="divide-y">
            {docRows.map((d) => {
              const phaseId = documentPhaseId(d)
              // A document attached to a payment is named after its payment and says which file it is; it opens with a link back to the payment.
              const title = d.kind === 'upload' ? d.file.title : d.payment.purpose
              const size = d.kind === 'upload' ? d.file.size : d.attachment.blob?.size
              const target: DeleteTarget = d.kind === 'upload'
                ? { id: d.file.id, title, recordType: 'projectFile' }
                : { id: d.attachment.id, title, recordType: 'attachment' }
              return (
                <li key={d.id}>
                  <SelectableFileButton selecting={selecting} selected={Boolean(selectedTargets[targetKey(target)])} onSelect={() => toggleTarget(target)}
                    onOpen={() => (d.kind === 'upload' ? setViewing(d.file) : setViewingReceipt({ attachment: d.attachment, payment: d.payment }))}
                    className="relative flex w-full items-center gap-3 p-4 text-start transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                    {d.kind === 'payment' && isAudio(d.attachment) ? (
                      <Mic aria-hidden="true" className="size-6 shrink-0 text-muted-foreground" />
                    ) : (
                      <FileText aria-hidden="true" className="size-6 shrink-0 text-muted-foreground" />
                    )}
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="truncate font-semibold">{title}</span>
                      <span className="truncate text-sm text-muted-foreground">
                        {[d.kind === 'payment' && d.attachment.name, phaseId && phaseLabel.get(phaseId), formatDate(d.date, lang), size ? fileSize(size) : ''].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {d.kind === 'upload' && d.file.docType && <Badge variant="neutral">{t(`ftype.${d.file.docType}` as Key)}</Badge>}
                    {d.kind === 'payment' && (
                      <Badge variant="neutral">
                        <ReceiptText aria-hidden="true" />
                        {t('files.fromPayment')}
                      </Badge>
                    )}
                  </SelectableFileButton>
                </li>
              )
            })}
          </ul>
        </Card>
      )}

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
          onEdit={() => undefined}
          onDelete={(file) => setDeleting([{ id: file.id, title: file.title, recordType: 'attachment' }])}
        />
      )}
      <Dialog
        open={deleting.length > 0}
        title={deleting.length > 1 ? t('files.deleteManyTitle', { count: deleting.length }) : t('files.deleteTitle')}
        description={deleting.length > 1 ? t('files.deleteManyConfirm', { count: deleting.length }) : t('files.deleteConfirm')}
        onClose={() => setDeleting([])}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleting([])}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={() => void remove(deleting)}>{t('common.delete')}</Button>
          </>
        }
      >
        <p className="break-words font-semibold">{deleting.length === 1 ? deleting[0]?.title : t('files.selectedCount', { count: deleting.length })}</p>
      </Dialog>
      {can('manageFiles') && <FileDialog open={adding} defaultPhaseId={phase || undefined} onClose={() => setAdding(false)} />}
      {can('manageFiles') && <FileDialog open={!!editing} file={editing} onClose={() => setEditing(undefined)} />}
    </>
  )
}
