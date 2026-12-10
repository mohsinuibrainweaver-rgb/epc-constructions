import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react'
import { Link } from 'react-router-dom'
import { Download, ExternalLink, FileText, Loader2, Maximize2, Minus, Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { Document, Page, pdfjs } from 'react-pdf'
import { useApp } from '@/app/AppContext'
import { Dialog } from '@/components/common'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import type { ProjectFile } from '@/db/types'
import type { Key } from '@/i18n/en'
import { fileSize, formatDate } from '@/lib/format'
import { useObjectUrl } from '@/lib/image'
import { extOfName, isAudioType, isVideoType, normalizeMime } from '@/lib/media'
import { ensureFileBlob } from '@/sync/engine'

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

const OfficePreview = lazy(() => import('@/components/file-previews/OfficePreview'))

/** The file's blob: from this device, or downloaded the first time another person's upload is shown. */
export function useFileBlob(file: ProjectFile | undefined, fetchBlob: (f: ProjectFile) => Promise<Blob | undefined> = ensureFileBlob): { blob?: Blob; failed: boolean } {
  const [fetched, setFetched] = useState<{ id: string; blob?: Blob }>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    if (!file || file.blob) return
    let live = true
    void fetchBlob(file).then((b) => {
      if (!live) return
      if (b) setFetched({ id: file.id, blob: b })
      else setFailed(true)
    })
    return () => {
      live = false
    }
  }, [file?.id, file?.blob, file?.path]) // eslint-disable-line react-hooks/exhaustive-deps
  return { blob: file?.blob ?? (fetched?.id === file?.id ? fetched?.blob : undefined), failed }
}

/** Opens one photo or document with its details, and lets you save, edit or delete it. */
export function FileViewer({
  file,
  phaseLabel,
  onClose,
  onEdit,
  onDelete,
  fetchBlob,
  openPayment,
}: {
  file?: ProjectFile
  phaseLabel?: string
  onClose: () => void
  onEdit: (f: ProjectFile) => void
  onDelete: (f: ProjectFile) => void
  /** Where to download it from when this device has not got it yet (a receipt is stored differently from an upload). */
  fetchBlob?: (f: ProjectFile) => Promise<Blob | undefined>
  /** For a payment's receipt: the payment to open. Its photo is changed there, so there is no edit or delete here. */
  openPayment?: { id: string; amount: string }
}) {
  const { t, lang, can } = useApp()
  const toast = useToast()
  const { blob, failed } = useFileBlob(file, fetchBlob)
  const url = useObjectUrl(blob)
  const isVideo = !!file && (isVideoType(blob?.type) || isVideoType(file.mime))
  const isSound = !!file && (isAudioType(blob?.type) || isAudioType(file.mime))
  const isImage = !!file && !isVideo && (file.kind === 'photo' || file.mime.startsWith('image/'))
  const isPdf = !!file && (normalizeMime(blob?.type || file.mime) === 'application/pdf' || extOfName(file.name) === 'pdf')
  const extension = extOfName(file?.name)
  const isOffice = ['docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(extension)
  const isText = ['txt', 'csv', 'rtf'].includes(extension)
  const hasRichPreview = isPdf || isOffice || isText

  useEffect(() => {
    if (failed) toast.show({ kind: 'error', message: t('files.fetchFail') })
  }, [failed]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!file) return null

  const details = [
    openPayment && t('files.receipt'),
    openPayment?.amount,
    file.docType && t(`ftype.${file.docType}` as Key),
    phaseLabel,
    formatDate(file.date, lang),
    file.size > 0 && fileSize(file.size),
  ].filter(Boolean)

  return (
    <Dialog
      open
      title={file.title}
      description={details.join(' · ')}
      onClose={onClose}
      contentClassName={
        hasRichPreview
          ? '!h-dvh !max-h-none !w-screen !max-w-none grid-rows-[auto_minmax(0,1fr)_auto] rounded-none border-0 sm:!h-[min(54rem,calc(100dvh-3rem))] sm:!w-[min(66rem,calc(100vw-3rem))] sm:!max-h-none sm:!max-w-none sm:rounded-xl sm:border'
          : undefined
      }
      bodyClassName={hasRichPreview ? 'min-h-0 !max-h-none overflow-hidden bg-muted/45 p-3 sm:p-5' : undefined}
      footer={
        <>
          {openPayment ? (
            <>
              <Button asChild variant="outline">
                <Link to={`/payments/${openPayment.id}`}>
                  <ReceiptText aria-hidden="true" />
                  {t('files.openPayment')}
                </Link>
              </Button>
              {can('manageFiles') && (
                <Button variant="outline" onClick={() => onDelete(file)}>
                  <Trash2 aria-hidden="true" />
                  {t('common.delete')}
                </Button>
              )}
            </>
          ) : can('manageFiles') ? (
            <>
              <Button variant="outline" onClick={() => onEdit(file)}>
                <Pencil aria-hidden="true" />
                {t('common.edit')}
              </Button>
              <Button variant="outline" onClick={() => onDelete(file)}>
                <Trash2 aria-hidden="true" />
                {t('common.delete')}
              </Button>
            </>
          ) : null}
          {url && (
            <Button asChild>
              <a href={url} download={file.name}>
                <Download aria-hidden="true" />
                {t('files.download')}
              </a>
            </Button>
          )}
        </>
      }
    >
      {isVideo ? (
        url ? (
          // Native controls: play, pause, seek, volume and full screen all work with a keyboard and a screen reader.
          <video src={url} controls playsInline preload="metadata" aria-label={file.title} className="max-h-[55dvh] w-full rounded-lg bg-black object-contain" />
        ) : (
          <Loading label={t('files.loading')} />
        )
      ) : isImage ? (
        url ? (
          <img src={url} alt={file.title} className="max-h-[55dvh] w-full rounded-lg bg-muted object-contain" />
        ) : (
          <Loading label={t('files.loading')} />
        )
      ) : isSound ? (
        url ? (
          // A voice note: the native player (play, pause, seek, speed).
          <audio src={url} controls preload="metadata" aria-label={file.title} className="w-full" />
        ) : (
          <Loading label={t('files.loading')} />
        )
      ) : isPdf ? (
        blob ? (
          <PdfPreview blob={blob} title={file.title} loadingLabel={t('files.loading')} errorLabel={t('files.previewFail')} />
        ) : (
          <Loading label={t('files.loading')} />
        )
      ) : (isOffice || isText) && blob ? (
        <Suspense fallback={<Loading label={t('files.loading')} />}>
          <OfficePreview
            blob={blob}
            extension={extension}
            fileName={file.name}
            loadingLabel={t('files.loading')}
            errorLabel={t('files.previewFail')}
          />
        </Suspense>
      ) : url ? (
        <div className="grid justify-items-start gap-3">
          <div className="flex items-center gap-3 text-muted-foreground">
            <FileText aria-hidden="true" className="size-8" />
            <span className="break-all">{file.name}</span>
          </div>
          <Button asChild variant="outline">
            <a href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" />
              {t('files.open')}
            </a>
          </Button>
        </div>
      ) : (
        <Loading label={t('files.loading')} />
      )}
      {file.note && <p className="whitespace-pre-wrap">{file.note}</p>}
    </Dialog>
  )
}

function PdfPreview({ blob, title, loadingLabel, errorLabel }: { blob: Blob; title: string; loadingLabel: string; errorLabel: string }) {
  const host = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | undefined>(undefined)
  const [fitWidth, setFitWidth] = useState(0)
  const [pageCount, setPageCount] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const node = host.current
    if (!node) return
    const update = () => setFitWidth(Math.min(760, Math.max(240, node.clientWidth - 32)))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setPageCount(0)
    setZoom(1)
    setReady(false)
    setLoadError(false)
  }, [blob])

  const changeZoom = (amount: number) => setZoom((value) => Math.min(3, Math.max(0.5, Math.round((value + amount) * 100) / 100)))

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    const node = host.current
    if (!node) return
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: node.scrollLeft, top: node.scrollTop }
    node.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = drag.current
    const node = host.current
    if (!origin || !node || origin.pointerId !== event.pointerId) return
    node.scrollLeft = origin.left - (event.clientX - origin.x)
    node.scrollTop = origin.top - (event.clientY - origin.y)
  }

  const stopDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = undefined
    setDragging(false)
  }

  const zoomWithWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey) return
    event.preventDefault()
    changeZoom(event.deltaY < 0 ? 0.15 : -0.15)
  }

  const pageWidth = Math.round(fitWidth * zoom)

  return (
    <div className="relative h-full min-h-0 overflow-hidden rounded-lg border bg-muted/60 shadow-inner">
      <div
        data-pdf-toolbar
        className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border bg-background/95 p-1 shadow-md backdrop-blur"
        role="toolbar"
        aria-label="PDF zoom controls"
      >
        <button
          type="button"
          className="grid size-8 place-items-center rounded-md hover:bg-muted disabled:opacity-40"
          onClick={() => changeZoom(-0.25)}
          disabled={zoom <= 0.5}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <span className="min-w-14 text-center text-xs font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="grid size-8 place-items-center rounded-md hover:bg-muted disabled:opacity-40"
          onClick={() => changeZoom(0.25)}
          disabled={zoom >= 3}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <Plus aria-hidden="true" className="size-4" />
        </button>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
        <button
          type="button"
          className="grid size-8 place-items-center rounded-md hover:bg-muted disabled:opacity-40"
          onClick={() => setZoom(1)}
          disabled={zoom === 1}
          title="Fit to screen"
          aria-label="Fit to screen"
        >
          <Maximize2 aria-hidden="true" className="size-4" />
        </button>
      </div>

      {!ready && !loadError && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-muted/60">
          <Loading label={loadingLabel} />
        </div>
      )}

      <div
        ref={host}
        className={`h-full min-h-0 touch-pan-x touch-pan-y overflow-auto select-none pt-14 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        aria-label={`${title} preview`}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onWheel={zoomWithWheel}
      >
        {fitWidth > 0 && (
          <Document
            file={blob}
            onLoadSuccess={({ numPages }) => {
              setPageCount(numPages)
              setLoadError(false)
            }}
            onLoadError={() => setLoadError(true)}
            loading={null}
            error={<p role="alert" className="grid min-h-64 place-items-center p-6 text-center text-sm text-danger">{errorLabel}</p>}
            className={`flex min-w-max flex-col items-center gap-4 p-4 transition-opacity duration-150 ${ready ? 'opacity-100' : 'opacity-0'}`}
          >
            {Array.from({ length: pageCount }, (_, index) => (
              <Page
                key={index + 1}
                pageNumber={index + 1}
                width={pageWidth}
                renderAnnotationLayer={false}
                renderTextLayer={false}
                loading={null}
                onRenderSuccess={() => index === 0 && setReady(true)}
                className="overflow-hidden rounded-sm bg-white shadow-lg [&_canvas]:!h-auto"
              />
            ))}
          </Document>
        )}
      </div>
    </div>
  )
}

function Loading({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <Loader2 aria-hidden="true" className="size-4 animate-spin" />
      {label}
    </p>
  )
}
