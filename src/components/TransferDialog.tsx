import { useEffect, useState } from 'react'
import { Paperclip } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Dialog, Field, GroupField } from '@/components/common'
import { FileDropzone } from '@/components/FileDropzone'
import { FileChip, PickedFiles } from '@/components/FilePreview'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dropdown } from '@/components/ui/dropdown'
import { PillRadioGroup, PillRadioItem } from '@/components/ui/pill-radio'
import { Textarea } from '@/components/ui/textarea'
import { saveTransfer } from '@/db/actions'
import { usePayments, useTransferAttachments, useTransfers } from '@/db/hooks'
import { TRANSFER_KINDS, type Transfer, type TransferKind } from '@/db/types'
import type { Key } from '@/i18n/en'
import { groupDigits, money, parseAmount, todayISO } from '@/lib/format'
import { compressImage } from '@/lib/image'
import {
  extForMime,
  isAudioName,
  isAudioType,
  isDocumentName,
  isDocumentType,
  isVideoType,
  MAX_ATTACHMENT_BYTES,
  mimeForPath,
  PAYMENT_ACCEPT,
} from '@/lib/media'
import { memberLabel } from '@/lib/members'
import { memberCashPosition } from '@/lib/pettyCash'

/** Project cash, reimbursement, return or fee money between the project owner and a specific member. */
export function TransferDialog({ open, transfer, onClose }: { open: boolean; transfer?: Transfer; onClose: () => void }) {
  const { t, project, membersOf } = useApp()
  const toast = useToast()
  const payments = usePayments(project?.id)
  const transfers = useTransfers(project?.id)
  const attachments = useTransferAttachments(transfer?.id)
  const [kind, setKind] = useState<TransferKind>('advance')
  const [memberId, setMemberId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const [newFiles, setNewFiles] = useState<File[]>([])
  const [removedFiles, setRemovedFiles] = useState<string[]>([])
  const [errors, setErrors] = useState<{ amount?: string; member?: string }>({})

  useEffect(() => {
    if (!open) return
    setKind(transfer?.kind ?? 'advance')
    setMemberId(transfer?.memberId ?? '')
    setAmount(transfer ? groupDigits(String(transfer.amount)) : '')
    setDate(transfer?.date ?? todayISO())
    setNote(transfer?.note ?? '')
    setNewFiles([])
    setRemovedFiles([])
    setErrors({})
  }, [open, transfer])

  const submit = async () => {
    if (!project) return
    const amt = parseAmount(amount)
    if (amt <= 0) {
      setErrors({ amount: t('stl.errAmount') })
      return
    }
    if (!memberId) {
      setErrors({ member: t('cash.errMember') })
      return
    }
    const position = memberCashPosition(memberId, payments, transfers)
    const editableReturn = transfer?.memberId === memberId && transfer.kind === 'return' ? transfer.amount : 0
    const editableReimbursement = transfer?.memberId === memberId && transfer.kind === 'reimbursement' ? transfer.amount : 0
    if (kind === 'return' && amt > position.availableCash + editableReturn) {
      setErrors({ amount: t('cash.errReturn', { amount: money(Math.max(0, position.availableCash + editableReturn)) }) })
      return
    }
    if (kind === 'reimbursement' && amt > position.reimbursementDue + editableReimbursement) {
      setErrors({ amount: t('cash.errReimburse', { amount: money(Math.max(0, position.reimbursementDue + editableReimbursement)) }) })
      return
    }
    await saveTransfer(
      { id: transfer?.id, projectId: project.id, memberId, date: date || todayISO(), amount: amt, kind, note: note.trim() || undefined },
      newFiles,
      removedFiles,
    )
    toast.show({ kind: 'success', message: t('stl.saved') })
    onClose()
  }

  const members = project ? membersOf(project.id).filter((member) => member.userId !== project.ownerId) : []
  const visibleAttachments = attachments.filter((attachment) => !removedFiles.includes(attachment.id))

  /** Apply the same safe types and photo compression as payment attachments. */
  const addFiles = async (files: File[]) => {
    const prepared: File[] = []
    for (const file of files) {
      const type = file.type || mimeForPath(file.name) || ''
      if (isDocumentName(file.name) || isDocumentType(type)) {
        const name = isDocumentName(file.name) ? file.name : `${file.name || 'document'}.${extForMime(type)}`
        prepared.push(file.type === type && file.name === name ? file : new File([file], name, { type }))
      } else if (isAudioName(file.name) || isAudioType(type)) {
        const name = isAudioName(file.name) ? file.name : `${file.name || 'voice-note'}.${extForMime(type)}`
        const audioType = isAudioType(file.type) ? file.type : (mimeForPath(name) ?? type)
        prepared.push(file.type === audioType && file.name === name ? file : new File([file], name, { type: audioType }))
      } else if (isVideoType(type)) {
        prepared.push(file.type ? file : new File([file], file.name, { type }))
      } else {
        const compressed = await compressImage(file)
        prepared.push(new File([compressed], file.name, { type: compressed.type || type || 'image/jpeg' }))
      }
    }
    setNewFiles((current) => [...current, ...prepared])
  }

  return (
    <Dialog
      open={open}
      title={transfer ? t('stl.editTransfer') : t('stl.addTransfer')}
      description={t(kind === 'return' ? 'stl.builderToInvestor' : 'stl.investorToBuilder')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submit()}>{t('common.save')}</Button>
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
        <Field label={t('cash.member')} error={errors.member}>
          <Dropdown value={memberId} onChange={(event) => { setMemberId(event.target.value); setErrors({}) }} placeholder={t('cash.chooseMember')}>
            <option value="">{t('cash.chooseMember')}</option>
            {members.map((member) => <option key={member.userId} value={member.userId}>{memberLabel(member)}</option>)}
          </Dropdown>
        </Field>
        <GroupField label={t('stl.kind')}>
          {(labelId) => (
            <PillRadioGroup aria-labelledby={labelId} value={kind} onValueChange={(v) => setKind(v as TransferKind)} className="grid">
              {TRANSFER_KINDS.map((k) => (
                <PillRadioItem key={k} value={k} className="justify-start">
                  {t(`xfer.${k}` as Key)}
                </PillRadioItem>
              ))}
            </PillRadioGroup>
          )}
        </GroupField>
        <Field label={t('stl.amount')} error={errors.amount}>
          <Input placeholder={t('ph.amount')} className="tabular" inputMode="numeric" value={amount} onChange={(e) => setAmount(groupDigits(e.target.value))} autoComplete="off" />
        </Field>
        <Field label={t('stl.date')}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t('stl.note')}>
          <Textarea placeholder={t('ph.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Field label={`${t('ledger.attachments')} (${t('common.optional')})`}>
          <FileDropzone
            accept={PAYMENT_ACCEPT}
            maxBytes={MAX_ATTACHMENT_BYTES}
            multiple
            icon={Paperclip}
            browseLabel={t('files.add')}
            instruction={t('drop.media')}
            hint={t('pay.attachHint')}
            onFiles={addFiles}
          >
            {visibleAttachments.length > 0 && (
              <ul className="grid gap-1.5">
                {visibleAttachments.map((attachment) => (
                  <FileChip
                    key={attachment.id}
                    name={attachment.name}
                    size={attachment.blob?.size}
                    removeLabel={t('drop.remove', { name: attachment.name })}
                    onRemove={() => setRemovedFiles((current) => [...current, attachment.id])}
                  />
                ))}
              </ul>
            )}
            <PickedFiles files={newFiles} onRemove={(index) => setNewFiles((current) => current.filter((_, at) => at !== index))} />
          </FileDropzone>
        </Field>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  )
}
