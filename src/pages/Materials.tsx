import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Anvil, BrickWall, Boxes, CalendarDays, ChevronRight, DoorOpen, Droplets, Grid2x2, Mountain, Package, Pencil, Plus, ReceiptText, Shapes, Trash2, Waves, type LucideIcon } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { CardHeading } from '@/components/CardHeading'
import { Dialog, EmptyState, Field, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dropdown } from '@/components/ui/dropdown'
import { Drawer, DrawerBody, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { deleteMaterialUsage, saveMaterialUsage } from '@/db/actions'
import { useMaterialUsage, usePayments, usePhases } from '@/db/hooks'
import type { MaterialType, MaterialUsage } from '@/db/types'
import type { Key } from '@/i18n/en'
import { formatDate, money, todayISO } from '@/lib/format'
import { itemKey, materialSummaries, num, parseDecimal, stockRows, type MaterialSummary, type StockRow } from '@/lib/materials'
import { isSpent } from '@/lib/stats'
import { cn } from '@/lib/utils'

function UsageDialog({ open, usage, rows, onClose }: { open: boolean; usage?: MaterialUsage; rows: StockRow[]; onClose: () => void }) {
  const { t, project, phaseName } = useApp()
  const phases = usePhases(project?.id)
  const usageKey = usage ? `${itemKey(usage.item)}|${usage.unit}` : ''
  const availableRows = rows.filter((r) => r.remaining > 0 || r.key === usageKey)
  const initialKey = usageKey || availableRows[0]?.key || ''
  const [materialKey, setMaterialKey] = useState(initialKey)
  const [quantity, setQuantity] = useState(usage ? String(usage.quantity) : '')
  const [date, setDate] = useState(usage?.date ?? todayISO())
  const [phaseId, setPhaseId] = useState(usage?.phaseId ?? '')
  const [note, setNote] = useState(usage?.note ?? '')
  const [error, setError] = useState('')
  const selected = rows.find((r) => r.key === materialKey)

  const submit = async () => {
    const qty = parseDecimal(quantity)
    const available = (selected?.remaining ?? 0) + (usage && selected?.key === initialKey ? usage.quantity : 0)
    if (!selected || qty <= 0) return setError(t('materials.errQuantity'))
    if (qty > available) return setError(t('materials.errAvailable', { amount: num(Math.max(0, available)), unit: t(`unit.${selected.unit}` as Key) }))
    if (!project) return
    await saveMaterialUsage({
      ...(usage ? { id: usage.id } : {}),
      projectId: project.id,
      item: selected.item,
      unit: selected.unit,
      quantity: qty,
      date,
      phaseId: phaseId || undefined,
      note: note || undefined,
    })
    onClose()
  }

  return (
    <Dialog
      open={open}
      title={t(usage ? 'materials.editUsage' : 'materials.recordUsage')}
      description={t('materials.usageHelp')}
      onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button onClick={() => void submit()}>{t('common.save')}</Button></>}
    >
      <Field label={t('materials.material')}>
        <Dropdown value={materialKey} onChange={(e) => { setMaterialKey(e.target.value); setError('') }}>
          {availableRows.map((r) => <option key={r.key} value={r.key}>{r.item} · {num(Math.max(0, r.remaining + (r.key === usageKey ? usage?.quantity ?? 0 : 0)))} {t(`unit.${r.unit}` as Key)} {t('materials.available')}</option>)}
        </Dropdown>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('materials.quantityUsed')} error={error}>
          <Input inputMode="decimal" value={quantity} onChange={(e) => { setQuantity(e.target.value); setError('') }} placeholder="0" />
        </Field>
        <Field label={t('pay.date')}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label={t('pay.phase')}>
        <Dropdown value={phaseId} onChange={(e) => setPhaseId(e.target.value)}>
          <option value="">{t('pay.noPhase')}</option>
          {phases.map((p) => <option key={p.id} value={p.id}>{phaseName(p)}</option>)}
        </Dropdown>
      </Field>
      <Field label={t('pay.note')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('materials.notePlaceholder')} />
      </Field>
    </Dialog>
  )
}

function InventoryLine({ row, showName }: { row: StockRow; showName: boolean }) {
  const { t } = useApp()
  const pct = Math.round(row.utilization)
  const over = row.remaining < 0
  return (
    <div className="grid gap-3 rounded-lg bg-muted/35 p-3">
      {showName && <div><p className="text-sm font-semibold [overflow-wrap:anywhere]">{row.item}</p><p className="text-xs text-muted-foreground">{t(`unit.${row.unit}` as Key)} · {t('materials.avgRate', { rate: money(row.average) })}</p></div>}
      <div className="grid grid-cols-3 gap-2 text-sm">
        <div><span className="block text-xs text-muted-foreground">{t('materials.purchased')}</span><strong className="tabular">{num(row.quantity)}</strong></div>
        <div><span className="block text-xs text-muted-foreground">{t('materials.used')}</span><strong className="tabular">{num(row.used)}</strong></div>
        <div><span className="block text-xs text-muted-foreground">{t('materials.remaining')}</span><strong className={cn('tabular', over && 'text-danger')}>{num(row.remaining)}</strong></div>
      </div>
      <div className="grid gap-1.5">
        <div className="flex justify-between gap-3 text-xs"><span>{t('materials.utilized')}</span><strong className={cn('tabular', over && 'text-danger')}>{pct}%</strong></div>
        <Progress value={Math.min(100, row.utilization)} className={cn('h-1.5', over && '[&>[data-slot=progress-indicator]]:bg-danger')} />
      </div>
    </div>
  )
}

/** One colour and one icon per material type (the colours live in src/index.css as `mat-*`), so a card is told apart at a glance. */
const TYPE_LOOK: Record<MaterialType, { icon: LucideIcon; tag: string }> = {
  cement: { icon: Package, tag: 'mat-cement' },
  bricks: { icon: BrickWall, tag: 'mat-bricks' },
  steel: { icon: Anvil, tag: 'mat-steel' },
  sand: { icon: Waves, tag: 'mat-sand' },
  gravel: { icon: Mountain, tag: 'mat-gravel' },
  tiles: { icon: Grid2x2, tag: 'mat-tiles' },
  doorFrame: { icon: DoorOpen, tag: 'mat-door-frame' },
  plumbing: { icon: Droplets, tag: 'mat-plumbing' },
  miscellaneous: { icon: Shapes, tag: 'mat-miscellaneous' },
}

function MaterialTypeCard({ summary, share, onDetails }: { summary: MaterialSummary; /** This type's part of all material spending, in percent. */ share: number; onDetails: () => void }) {
  const { t } = useApp()
  const { icon: Icon, tag } = TYPE_LOOK[summary.type]
  const name = t(`materialType.${summary.type}` as Key)
  const hasCost = summary.spent > 0
  const trackedCost = summary.inventory.reduce((sum, row) => sum + row.spent, 0)
  const usedCost = summary.inventory.reduce((sum, row) => sum + Math.min(row.used, row.quantity) * row.average, 0)
  const utilization = trackedCost > 0 ? Math.round((usedCost / trackedCost) * 100) : 0
  const tracked = summary.inventory.length > 0
  // A plain word for where the stock stands, as a small tag: nothing used, some used, or all of it.
  const status = utilization >= 100 ? { text: t('materials.fullyUsed'), cls: 'bg-success-soft text-success' } : utilization > 0 ? { text: t('materials.inUse'), cls: 'bg-info-soft text-info' } : { text: t('materials.notUsedYet'), cls: 'bg-muted text-muted-foreground' }
  return (
    <Card className={cn('mat-card h-full gap-4 p-4', tag, !hasCost && 'opacity-80')}>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="mat-tile grid size-12 shrink-0 place-items-center rounded-xl"><Icon className="size-6" strokeWidth={1.75} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold [overflow-wrap:anywhere]">{name}</h2>
          {hasCost ? <p className="text-xs text-muted-foreground">{summary.items.length === 1 ? t('materials.itemOne') : t('materials.itemsCount', { count: summary.items.length })}{tracked ? ` · ${t('materials.quantityTracked')}: ${summary.inventory.length}` : ''}</p> : <p className="text-xs text-muted-foreground">{t('materials.noPurchases')}</p>}
        </div>
        {hasCost && tracked && <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold', status.cls)}>{status.text}</span>}
      </div>
      {hasCost && (
        <>
          <div>
            <span className="block text-xs text-muted-foreground">{t('materials.cost')}</span>
            <strong className="tabular text-2xl font-extrabold whitespace-nowrap">{money(summary.spent)}</strong>
          </div>
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-3 text-xs"><span className="text-muted-foreground">{t('materials.shareOfSpend', { pct: share })}</span></div>
            <div role="progressbar" aria-label={t('materials.shareOfSpend', { pct: share })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-[var(--mat-bar)]" style={{ width: `${share}%` }} />
            </div>
          </div>
          {!tracked && <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">{t('materials.trackHint')}</p>}
          {tracked && (
            <div className="mat-tile grid gap-1.5 rounded-lg px-3 py-2.5">
              <div className="flex justify-between gap-3 text-sm font-medium"><span>{t('materials.utilized')}</span><strong className="tabular">{utilization}%</strong></div>
              <div role="progressbar" aria-label={t('materials.utilized')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, utilization)} className="h-2 overflow-hidden rounded-full bg-white/70 ring-1 ring-inset ring-black/10 dark:bg-black/30 dark:ring-white/15">
                <div className="h-full rounded-full bg-[var(--mat-bar)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.min(100, utilization)}%` }} />
              </div>
            </div>
          )}
        </>
      )}
      <Button type="button" variant="outline" className="group/btn mt-auto w-full" onClick={onDetails} disabled={!hasCost}>
        {t('materials.viewDetails')}
        <ChevronRight aria-hidden="true" className="transition-transform group-hover/btn:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover/btn:-translate-x-0.5 motion-reduce:transition-none" />
      </Button>
    </Card>
  )
}

function MaterialDetails({ summary, onClose }: { summary?: MaterialSummary; onClose: () => void }) {
  const { t } = useApp()
  return (
    <Drawer open={Boolean(summary)} onOpenChange={(open) => !open && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle className="text-xl font-bold">{summary ? t(`materialType.${summary.type}` as Key) : t('materials.title')}</DrawerTitle>
          <DrawerDescription>{summary ? t('materials.detailsDescription', { amount: money(summary.spent) }) : ''}</DrawerDescription>
        </DrawerHeader>
        <DrawerBody className="grid content-start gap-4 p-4 sm:p-5">
          {summary && <>
            {summary.inventory.length > 0 ? <div className="grid gap-2">{summary.inventory.map((row) => <InventoryLine key={row.key} row={row} showName />)}</div> : <p className="rounded-lg bg-muted/35 px-3 py-2 text-sm text-muted-foreground">{t('materials.quantityMissing')}</p>}
            <div className="grid gap-1.5 border-t pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('materials.costBreakdownAll')}</p>
              {summary.items.map((item) => <div key={item.label} className="flex items-start justify-between gap-3 text-sm"><span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span><strong className="tabular whitespace-nowrap">{money(item.amount)}</strong></div>)}
            </div>
          </>}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  )
}

export function Materials() {
  const { t, lang, project, phaseName, can } = useApp()
  const payments = usePayments(project?.id)
  const usage = useMaterialUsage(project?.id)
  const phases = usePhases(project?.id)
  const rows = useMemo(() => stockRows(payments, usage), [payments, usage])
  const summaries = useMemo(() => materialSummaries(payments, usage), [payments, usage])
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<MaterialUsage>()
  const [removing, setRemoving] = useState<MaterialUsage>()
  const [details, setDetails] = useState<MaterialSummary>()
  const canRecord = can('addPayments')
  const canEdit = can('editPayments')
  const canDelete = can('deletePayments')
  const totalCost = payments.filter((p) => isSpent(p) && p.category === 'material').reduce((s, p) => s + p.amount, 0)
  const usedCost = rows.reduce((s, r) => s + Math.min(r.used, r.quantity) * r.average, 0)
  const activeTypes = summaries.filter((s) => s.spent > 0).length
  const phaseMap = new Map(phases.map((p) => [p.id, phaseName(p)]))

  return (
    <>
      <PageHeader title={t('materials.title')} subtitle={t('materials.subtitle')} actions={canRecord ? <><Button variant="outline" asChild><Link to="/add?category=material"><Plus aria-hidden="true" />{t('materials.addPurchase')}</Link></Button>{rows.length > 0 && <Button variant="secondary" onClick={() => setAdding(true)}><Plus aria-hidden="true" />{t('materials.recordUsage')}</Button>}</> : undefined} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <Card className="gap-1 p-4"><span className="text-sm text-muted-foreground">{t('materials.totalCost')}</span><strong className="tabular text-xl">{money(totalCost)}</strong></Card>
        <Card className="gap-1 p-4"><span className="text-sm text-muted-foreground">{t('materials.usedCost')}</span><strong className="tabular text-xl">{money(usedCost)}</strong></Card>
        <Card className="col-span-2 justify-center p-4 sm:col-span-1"><strong className="tabular text-xl">{t('materials.typesUsedCount', { count: activeTypes, total: summaries.length })}</strong></Card>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{summaries.map((summary) => <MaterialTypeCard key={summary.type} summary={summary} share={totalCost > 0 ? Math.round((summary.spent / totalCost) * 100) : 0} onDetails={() => setDetails(summary)} />)}</div>
      {totalCost === 0 && <Card><EmptyState icon={Boxes} title={t('materials.empty')} body={t('materials.emptyBody')} action={canRecord ? <Button asChild><Link to="/add?category=material"><Plus aria-hidden="true" />{t('materials.addPurchase')}</Link></Button> : undefined} /></Card>}
      {totalCost > 0 && (
          <Card className="gap-0 overflow-hidden py-0">
            <div className="flex items-center justify-between gap-3 border-b p-4"><CardHeading icon={CalendarDays}>{t('materials.usageHistory')}</CardHeading><span className="text-sm text-muted-foreground">{usage.length}</span></div>
            {usage.length === 0 ? <EmptyState compact icon={ReceiptText} title={t('materials.noUsage')} body={t('materials.noUsageBody')} /> : (
              <ul className="divide-y">
                {usage.map((u) => <li key={u.id} className="flex min-h-16 items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1"><p className="font-semibold">{u.item} · <span className="tabular">{num(u.quantity)} {t(`unit.${u.unit}` as Key)}</span></p><p className="text-sm text-muted-foreground">{formatDate(u.date, lang)}{u.phaseId && phaseMap.get(u.phaseId) ? ` · ${phaseMap.get(u.phaseId)}` : ''}{u.note ? ` · ${u.note}` : ''}</p></div>
                  {canEdit && <Button size="icon-sm" variant="ghost" aria-label={t('common.edit')} onClick={() => setEditing(u)}><Pencil aria-hidden="true" /></Button>}
                  {canDelete && <Button size="icon-sm" variant="ghost" className="text-danger" aria-label={t('common.delete')} onClick={() => setRemoving(u)}><Trash2 aria-hidden="true" /></Button>}
                </li>)}
              </ul>
            )}
          </Card>
      )}
      {canRecord && <UsageDialog key={`add-${adding}`} open={adding} rows={rows} onClose={() => setAdding(false)} />}
      {editing && <UsageDialog key={editing.id} open usage={editing} rows={rows} onClose={() => setEditing(undefined)} />}
      <MaterialDetails summary={details} onClose={() => setDetails(undefined)} />
      <Dialog open={canDelete && Boolean(removing)} title={t('materials.deleteUsage')} description={removing?.item} onClose={() => setRemoving(undefined)} footer={<><Button variant="outline" onClick={() => setRemoving(undefined)}>{t('common.cancel')}</Button><Button variant="destructive" onClick={() => { if (removing) void deleteMaterialUsage(removing.id); setRemoving(undefined) }}>{t('common.delete')}</Button></>}><p>{t('materials.deleteHelp')}</p></Dialog>
    </>
  )
}
