import { useEffect, useState } from 'react'
import { ReactDocxViewer } from '@extend-ai/react-docx'
import { ReactPptxViewer } from '@extend-ai/react-pptx'
import { XlsxViewer } from '@extend-ai/react-xlsx'
import '@extend-ai/react-pptx/styles.css'

type OfficePreviewProps = {
  blob: Blob
  extension: string
  fileName: string
  loadingLabel: string
  errorLabel: string
}

export default function OfficePreview(props: OfficePreviewProps) {
  if (props.extension === 'docx') return <WordPreview {...props} />
  if (props.extension === 'xlsx' || props.extension === 'xls') return <SpreadsheetPreview {...props} />
  if (props.extension === 'pptx' || props.extension === 'ppt') return <PresentationPreview {...props} />
  return <TextPreview {...props} />
}

function useBuffer(blob: Blob) {
  const [state, setState] = useState<{ buffer?: ArrayBuffer; error?: Error }>({})

  useEffect(() => {
    let live = true
    setState({})
    void blob.arrayBuffer().then(
      (buffer) => live && setState({ buffer }),
      (error: unknown) => live && setState({ error: error instanceof Error ? error : new Error(String(error)) }),
    )
    return () => {
      live = false
    }
  }, [blob])

  return state
}

function WordPreview({ blob, loadingLabel, errorLabel }: OfficePreviewProps) {
  const { buffer, error } = useBuffer(blob)
  if (error) return <PreviewError label={errorLabel} />
  if (!buffer) return <PreviewLoading label={loadingLabel} />

  return (
    <div className="h-full min-h-0 overflow-auto rounded-lg border bg-muted/60 p-3 shadow-inner sm:p-5">
      <ReactDocxViewer
        file={buffer}
        defaultZoom="fit-width"
        className="mx-auto grid max-w-4xl justify-items-center gap-4 [&>div]:shadow-lg"
      />
    </div>
  )
}

function SpreadsheetPreview({ blob, fileName, loadingLabel, errorLabel }: OfficePreviewProps) {
  const { buffer, error } = useBuffer(blob)
  if (error) return <PreviewError label={errorLabel} />
  if (!buffer) return <PreviewLoading label={loadingLabel} />

  return (
    <div className="h-full min-h-0 overflow-hidden rounded-lg border bg-white shadow-inner">
      <XlsxViewer
        file={buffer}
        fileName={fileName}
        height="100%"
        readOnly
        showDefaultToolbar
        rounded
        loadingState={<PreviewLoading label={loadingLabel} />}
        errorState={<PreviewError label={errorLabel} />}
      />
    </div>
  )
}

function PresentationPreview({ blob, loadingLabel, errorLabel }: OfficePreviewProps) {
  return (
    <div className="h-full min-h-0 overflow-hidden rounded-lg border bg-neutral-950 shadow-inner">
      <ReactPptxViewer
        source={blob}
        mode="continuous"
        height="100%"
        defaultZoom="fit-page"
        showToolbar
        showThumbnails
        renderLoading={() => <PreviewLoading label={loadingLabel} />}
        renderError={() => <PreviewError label={errorLabel} />}
      />
    </div>
  )
}

function TextPreview({ blob, extension, loadingLabel, errorLabel }: OfficePreviewProps) {
  const [state, setState] = useState<{ text?: string; error?: Error }>({})

  useEffect(() => {
    let live = true
    setState({})
    void blob.text().then(
      (text) => live && setState({ text }),
      (error: unknown) => live && setState({ error: error instanceof Error ? error : new Error(String(error)) }),
    )
    return () => {
      live = false
    }
  }, [blob])

  if (state.error) return <PreviewError label={errorLabel} />
  if (state.text === undefined) return <PreviewLoading label={loadingLabel} />

  const text = extension === 'rtf' ? readableRtf(state.text) : state.text
  return (
    <pre className="h-full min-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-white p-4 font-mono text-sm leading-6 shadow-inner">
      {text}
    </pre>
  )
}

function readableRtf(value: string) {
  return value
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\'[0-9a-fA-F]{2}/g, '')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .trim()
}

function PreviewLoading({ label }: { label: string }) {
  return <div role="status" className="grid min-h-64 place-items-center p-6 text-sm text-muted-foreground">{label}</div>
}

function PreviewError({ label }: { label: string }) {
  return <p role="alert" className="grid min-h-64 place-items-center p-6 text-center text-sm text-danger">{label}</p>
}
