import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react'
import { Loader2, Maximize2, Minus, Plus } from 'lucide-react'
import { Document, Page, pdfjs } from 'react-pdf'

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

export default function PdfPreview({ blob, title, loadingLabel, errorLabel }: { blob: Blob; title: string; loadingLabel: string; errorLabel: string }) {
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
        className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border bg-background/95 p-1 shadow-md backdrop-blur"
        role="toolbar"
        aria-label="PDF zoom controls"
      >
        <button type="button" className="grid size-8 place-items-center rounded-md hover:bg-muted disabled:opacity-40" onClick={() => changeZoom(-0.25)} disabled={zoom <= 0.5} title="Zoom out" aria-label="Zoom out">
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <span className="min-w-14 text-center text-xs font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
        <button type="button" className="grid size-8 place-items-center rounded-md hover:bg-muted disabled:opacity-40" onClick={() => changeZoom(0.25)} disabled={zoom >= 3} title="Zoom in" aria-label="Zoom in">
          <Plus aria-hidden="true" className="size-4" />
        </button>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
        <button type="button" className="grid size-8 place-items-center rounded-md hover:bg-muted disabled:opacity-40" onClick={() => setZoom(1)} disabled={zoom === 1} title="Fit to screen" aria-label="Fit to screen">
          <Maximize2 aria-hidden="true" className="size-4" />
        </button>
      </div>

      {!ready && !loadError && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-muted/60">
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            {loadingLabel}
          </p>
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
