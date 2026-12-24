import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { loadConflicts, type ConflictItem } from '../sync/conflicts'
import type { Attachment, Contract, Folder, MaterialUsage, ProjectFile, Payment, PaymentPlan, Phase, Transfer, Vendor } from './types'

export function usePhases(projectId: string | undefined): Phase[] {
  return (
    useLiveQuery(
      async () =>
        projectId ? (await db.phases.where('projectId').equals(projectId).sortBy('order')).filter((p) => !p.deletedAt) : [],
      [projectId],
    ) ?? []
  )
}

export function useVendors(projectId: string | undefined): Vendor[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.vendors.where('projectId').equals(projectId).toArray())
              .filter((v) => !v.deletedAt)
              .sort((a, b) => a.name.localeCompare(b.name))
          : [],
      [projectId],
    ) ?? []
  )
}

/** All payments of a project, newest first. Includes the bin; callers filter with `!deletedAt`. */
export function usePayments(projectId: string | undefined): Payment[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.payments.where('projectId').equals(projectId).toArray()).sort(
              (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
            )
          : [],
      [projectId],
    ) ?? []
  )
}

/** Material consumed on site, newest first. */
export function useMaterialUsage(projectId: string | undefined): MaterialUsage[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.materialUsage.where('projectId').equals(projectId).toArray())
              .filter((u) => !u.deletedAt)
              .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
          : [],
      [projectId],
    ) ?? []
  )
}

export function useAttachments(paymentId: string | undefined): Attachment[] {
  return (
    useLiveQuery(
      async () =>
        paymentId ? (await db.attachments.where('paymentId').equals(paymentId).toArray()).filter((a) => !a.deletedAt) : [],
      [paymentId],
    ) ?? []
  )
}

/** Files proving a settlement transfer (receipt, bank slip, PDF, voice note, and so on). */
export function useTransferAttachments(transferId: string | undefined): Attachment[] {
  return (
    useLiveQuery(
      async () =>
        transferId ? (await db.attachments.where('transferId').equals(transferId).toArray()).filter((a) => !a.deletedAt) : [],
      [transferId],
    ) ?? []
  )
}

/** Every receipt photo attached to a payment of the project (not removed), for the Files page. */
export function useProjectAttachments(projectId: string | undefined): Attachment[] {
  return (
    useLiveQuery(
      async () => (projectId ? (await db.attachments.where('projectId').equals(projectId).toArray()).filter((a) => !a.deletedAt) : []),
      [projectId],
    ) ?? []
  )
}

export function usePlans(projectId: string | undefined): PaymentPlan[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.plans.where('projectId').equals(projectId).toArray())
              .filter((p) => !p.deletedAt)
              .sort((a, b) => a.weekday - b.weekday || a.purpose.localeCompare(b.purpose))
          : [],
      [projectId],
    ) ?? []
  )
}

/** Transfers of a project, newest first. Includes the bin; callers filter with `!deletedAt`. */
export function useTransfers(projectId: string | undefined): Transfer[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.transfers.where('projectId').equals(projectId).toArray()).sort(
              (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
            )
          : [],
      [projectId],
    ) ?? []
  )
}

/** Documents and photos of a project, newest first. */
export function useFolders(projectId: string | undefined): Folder[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.folders.where('projectId').equals(projectId).toArray())
              .filter((f) => !f.deletedAt)
              .sort((a, b) => a.name.localeCompare(b.name))
          : [],
      [projectId],
    ) ?? []
  )
}

export function useFiles(projectId: string | undefined): ProjectFile[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.files.where('projectId').equals(projectId).toArray())
              .filter((f) => !f.deletedAt)
              .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
          : [],
      [projectId],
    ) ?? []
  )
}

/** Ids of the payments that have a receipt photo. Undefined until the first read, so "no receipt" is never claimed too early. */
export function useReceiptIds(projectId: string | undefined): Set<string> | undefined {
  return useLiveQuery(
    async () =>
      projectId
        ? new Set(
            (await db.attachments.where('projectId').equals(projectId).toArray())
              .filter((a) => !a.deletedAt && a.paymentId)
              .map((a) => a.paymentId as string),
          )
        : new Set<string>(),
    [projectId],
  )
}

/** Edits of this device that a newer edit from another phone replaced, each with the row as it is now. */
export function useConflicts(): ConflictItem[] {
  return useLiveQuery(loadConflicts, []) ?? []
}

/** How many such edits are waiting for a decision; undefined until the first read. */
export function useConflictCount(): number | undefined {
  return useLiveQuery(() => db.conflicts.count(), [])
}

/** Contracts of a project, newest first. */
export function useContracts(projectId: string | undefined): Contract[] {
  return (
    useLiveQuery(
      async () =>
        projectId
          ? (await db.contracts.where('projectId').equals(projectId).toArray())
              .filter((c) => !c.deletedAt)
              .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
          : [],
      [projectId],
    ) ?? []
  )
}
