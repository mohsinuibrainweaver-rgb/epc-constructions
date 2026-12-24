import { useEffect, useState } from 'react'
import { FileUp } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Dialog, Field } from '@/components/common'
import { FileDropzone } from '@/components/FileDropzone'
import { PickedFiles } from '@/components/FilePreview'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dropdown } from '@/components/ui/dropdown'
import { Textarea } from '@/components/ui/textarea'
import { addFiles, updateFile } from '@/db/actions'
import { usePhases } from '@/db/hooks'
import { DOC_TYPES, MAX_FILE_BYTES, type DocType, type ProjectFile } from '@/db/types'
import type { Key } from '@/i18n/en'
import { todayISO } from '@/lib/format'
import { compressImage } from '@/lib/image'
import { isImageType, isVideoType, mimeForPath, PAYMENT_ACCEPT } from '@/lib/media'

const kindOf = (file: Pick<File, 'name' | 'type'>): ProjectFile['kind'] => {
  const mime = file.type || mimeForPath(file.name) || ''
  return isImageType(mime) || isVideoType(mime) ? 'photo' : 'document'
}

/** Adds photos or documents (several at once), or edits the details of one that is already stored. */
export function FileDialog({
  open,
  file,
  defaultPhaseId,
  initialFiles,
  folder,
  onClose,
}: {
  open: boolean
  file?: ProjectFile
  defaultPhaseId?: string
  initialFiles?: File[]
  /** New files are saved in this folder. */
  folder?: { id: string; name: string }
  onClose: () => void
}) {
  const { t, project, phaseName } = useApp()
  const toast = useToast()
  const phases = usePhases(project?.id)
  const [picked, setPicked] = useState<File[]>([])
  const [title, setTitle] = useState('')
  const [docType, setDocType] = useState<DocType>('other')
  const [phaseId, setPhaseId] = useState('')
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setPicked(file ? [] : (initialFiles ?? []))
    setTitle(file?.title ?? '')
    setDocType(file?.docType ?? 'other')
    setPhaseId(file?.phaseId ?? defaultPhaseId ?? '')
    setDate(file?.date ?? todayISO())
    setNote(file?.note ?? '')
    setError('')
    setBusy(false)
  }, [open, file, defaultPhaseId, initialFiles])

  const submit = async () => {
    if (!project || busy) return
    if (file) {
      if (!title.trim()) {
        setError(t('files.errTitle'))
        return
      }
      setBusy(true)
      try {
        const chosen = picked[0]
        const replacement = chosen ? {
          name: chosen.name,
          kind: kindOf(chosen),
          blob: isImageType(chosen.type || mimeForPath(chosen.name)) ? await compressImage(chosen) : chosen,
        } : undefined
        const resultingKind = replacement?.kind ?? file.kind
        await updateFile(file.id, { title, docType: resultingKind === 'document' ? docType : undefined, phaseId, date: date || todayISO(), note }, replacement)
        toast.show({ kind: 'success', message: t('files.saved') })
        onClose()
      } finally {
        setBusy(false)
      }
      return
    }
    const usable = picked.filter((f) => {
      if (f.size > MAX_FILE_BYTES) {
        toast.show({ kind: 'warning', message: t('files.tooBig', { name: f.name }) })
        return false
      }
      return true
    })
    if (usable.length === 0) {
      setError(t('files.errNone'))
      return
    }
    setBusy(true)
    try {
      const items = await Promise.all(
        usable.map(async (f) => ({
          name: f.name,
          kind: kindOf(f),
          // Only still images are shrunk; videos, voice notes and documents are kept exactly as received.
          blob: isImageType(f.type || mimeForPath(f.name)) ? await compressImage(f) : f,
        })),
      )
      await addFiles(project.id, items, { title, docType, phaseId, date: date || todayISO(), note }, folder?.id)
      toast.show({ kind: 'success', message: t('files.saved') })
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const activeKind = picked[0] ? kindOf(picked[0]) : file?.kind
  const hasDocument = picked.some((item) => kindOf(item) === 'document')

  return (
    <Dialog
      open={open}
      title={file ? t('files.edit') : t('files.add')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={busy} onClick={() => void submit()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {!file && (
          <>
            {folder && <p className="rounded-lg bg-secondary px-3 py-2 text-sm font-semibold text-primary">{t('files.savingInto', { name: folder.name })}</p>}
            <p className="text-sm font-semibold">{t('files.kind')}</p>
            <FileDropzone
              accept={PAYMENT_ACCEPT}
              multiple
              maxBytes={MAX_FILE_BYTES}
              icon={FileUp}
              browseLabel={t('files.pick')}
              instruction={t('drop.media')}
              hint={t('files.uploadHint')}
              onFiles={(files) => {
                setPicked((xs) => [...xs, ...files])
                setError('')
              }}
            >
              <PickedFiles files={picked} onRemove={(i) => setPicked((xs) => xs.filter((_, at) => at !== i))} />
              {error && (
                <div role="alert" className="text-sm font-semibold text-danger">
                  {error}
                </div>
              )}
            </FileDropzone>
          </>
        )}

        {file && (
          <>
            <p className="text-sm font-semibold">{t('files.mediaField')}</p>
            <FileDropzone
              accept={PAYMENT_ACCEPT}
              multiple={false}
              maxBytes={MAX_FILE_BYTES}
              icon={FileUp}
              browseLabel={t('files.replaceFile')}
              instruction={t('files.replaceInstruction')}
              hint={t('files.replaceHint', { name: file.name })}
              onFiles={(files) => {
                setPicked(files.slice(0, 1))
                setError('')
              }}
            >
              <PickedFiles files={picked} onRemove={() => setPicked([])} />
            </FileDropzone>
          </>
        )}

        <Field label={t('files.titleField')} hint={file ? undefined : t('files.titleHint')} error={file ? error : undefined}>
          <Input placeholder={t('ph.fileTitle')} value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" />
        </Field>

        {(activeKind === 'document' || (!file && hasDocument)) && (
          <Field label={t('files.docType')}>
            <Dropdown value={docType} onChange={(e) => setDocType(e.target.value as DocType)}>
              {DOC_TYPES.map((d) => (
                <option key={d} value={d}>
                  {t(`ftype.${d}` as Key)}
                </option>
              ))}
            </Dropdown>
          </Field>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('files.phase')}>
            <Dropdown value={phaseId} onChange={(e) => setPhaseId(e.target.value)}>
              <option value="">{t('files.noPhase')}</option>
              {phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {phaseName(p)}
                </option>
              ))}
            </Dropdown>
          </Field>
          <Field label={t('files.date')}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label={t('files.note')}>
          <Textarea placeholder={t('ph.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  )
}
