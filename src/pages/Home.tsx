import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Building2, CalendarCheck, CalendarClock, HandCoins, Layers3, type LucideIcon, ReceiptText, Target, Wallet } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useApp } from '@/app/AppContext'
import { CardHeading } from '@/components/CardHeading'
import { BudgetBar, CardSkeleton, EmptyState, PageHeader, StatusPill } from '@/components/common'
import { ApprovalsCard } from '@/components/ApprovalsCard'
import { AttentionCard } from '@/components/AttentionCard'
import { DueActions } from '@/components/DueActions'
import { PaymentsTable } from '@/components/PaymentsTable'
import { Badge } from '@/components/ui/badge'
import { BudgetChip } from '@/components/BudgetChip'
import { Card } from '@/components/ui/card'
import { db } from '@/db/db'
import { useContracts, usePayments, usePhases, useReceiptIds, useTransfers } from '@/db/hooks'
import { attentionItems } from '@/lib/attention'
import { costSplit } from '@/lib/cost'
import { contractAlerts } from '@/lib/contracts'
import { addDays, formatDate, money, todayISO } from '@/lib/format'
import { useObjectUrl } from '@/lib/image'
import { cn } from '@/lib/utils'
import { MESH_TILE, kpiMeshCard, meshCard, type KpiTint } from '@/lib/mesh'
import { budgetState, budgetTone, buildAlerts, fullPhases, isAwaitingApproval, isPlanned, isSpent, percent, phaseProgress, sum } from '@/lib/stats'

/**
 * One headline figure. The whole card is a link to the screen that explains it.
 * On a phone the icon is small and sits beside the label, so a tile is about a third shorter; from the `sm` breakpoint up it is the
 * 48 px tile above the text, as before. (The label is written twice, once for each layout; only one is displayed.)
 */
function Kpi({ label, value, icon: Icon, mesh, tint, to, children, corner, className }: { label: string; value: string; icon: LucideIcon; /** Position in the row: picks the card's mesh gradient (lib/mesh.ts). */ mesh: number; /** The Executive Pastel mesh of a primary card; it replaces the position-based one and gives the card a lighter shadow. */ tint?: KpiTint; to: string; children?: React.ReactNode; /** Shown in the top right corner from `sm` up (it replaces the hover arrow there); on a phone put the same thing in `children`. */ corner?: React.ReactNode; className?: string }) {
  return (
    <Link
      to={to}
      className={cn(
        '@container group relative flex flex-col gap-2 rounded-xl border p-3 transition-shadow duration-150 sm:gap-3 sm:p-4',
        tint ? 'shadow-sm hover:shadow-md' : 'shadow-md hover:shadow-lg',
        tint ? kpiMeshCard(tint) : meshCard(mesh),
        className,
      )}
    >
      <span className="flex items-center gap-2 sm:contents">
        <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-lg sm:size-12 sm:rounded-xl', MESH_TILE)}>
          <Icon className="size-[1.125rem] sm:size-6" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 truncate text-[0.8125rem] font-medium text-muted-foreground sm:hidden">{label}</span>
      </span>
      {corner ? (
        <span className="absolute inset-e-4 top-4 hidden @[13.5rem]:block">{corner}</span>
      ) : (
        <ArrowUpRight
          aria-hidden="true"
          className="absolute inset-e-3 top-3 size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 rtl:-scale-x-100 max-sm:hidden sm:inset-e-4 sm:top-4"
        />
      )}
      <span className="grid min-w-0 gap-1">
        <span className="text-sm font-medium text-muted-foreground max-sm:hidden">{label}</span>
        <span className="tabular text-base font-extrabold whitespace-nowrap sm:text-2xl">{value}</span>
        {children}
      </span>
    </Link>
  )
}

export function Home() {
  const { t, lang, project, phaseName, can, isOwner, userId } = useApp()
  // Due and upcoming starts with the three that are first in line; the rest open on request (up to eight).
  const [dueAll, setDueAll] = useState(false)
  const payments = usePayments(project?.id)
  const phases = usePhases(project?.id)
  const contracts = useContracts(project?.id)
  const transfers = useTransfers(project?.id)
  const receiptIds = useReceiptIds(project?.id)
  const projectImageUrl = useObjectUrl(project?.thumbnail)
  const live = payments.filter((p) => !p.deletedAt)
  // undefined until the first read finishes, so the empty "No payments yet" state never flashes.
  const liveCount = useLiveQuery(
    () => (project ? db.payments.where('projectId').equals(project.id).filter((p) => !p.deletedAt).count() : 0),
    [project?.id],
  )
  const constructionSpent = sum(live.filter(isSpent))
  const feePaid = transfers.filter((transfer) => !transfer.deletedAt && transfer.kind === 'fee').reduce((total, transfer) => total + transfer.amount, 0)
  // Overall cash spent by the project: building payments plus professional/project fees.
  // Plot cost remains separate because it is a historical project cost, not a payment recorded in the ledger.
  const totalSpent = constructionSpent + feePaid
  const awaiting = sum(live.filter(isAwaitingApproval))
  const planned = live.filter(isPlanned).sort((a, b) => a.date.localeCompare(b.date))
  // Recent payments are the ones made (or turned down); the planned ones are in Due and upcoming.
  const recent = live.filter((p) => !isPlanned(p))
  const budget = project?.budget
  const left = budget ? budget - constructionSpent : undefined
  const tone = budgetTone(budgetState(constructionSpent, budget))
  // Plot cost and construction, each on its own, then the two together. Nothing shows when no plot cost was entered.
  const split = costSplit(project?.plotCost, constructionSpent, budget)
  const owner = isOwner()
  const canViewLedger = can('viewLedger')
  const canViewPhases = can('viewPhases')
  const canViewPlans = can('viewPlans')

  // The phases worth a line (spending or a budget; over budget first); the empty ones are only counted.
  const progress = phaseProgress(phases, payments)

  // Budgets over their limit, contracts overpaid, and the tidy-up items; due payments and approvals have their own cards.
  const attention = attentionItems(
    owner ? [...buildAlerts(project, phases, payments, phaseName, todayISO(), can('approvePayments') ? 'investor' : 'builder'), ...contractAlerts(contracts, payments)] : [],
    canViewLedger ? (owner ? payments : payments.filter((payment) => payment.addedBy === userId)) : [],
    canViewLedger ? receiptIds : undefined,
    owner && canViewPhases ? fullPhases(phases, payments).map((ph) => phaseName(ph)) : [],
  ).slice(0, 8)
  // The Planned figure is shown only when something is planned; otherwise it is an empty tile that takes room.
  const showPlanned = planned.length > 0
  // A payment that is overdue or due within three days: on a phone its card moves above the recent payments.
  const urgent = canViewPlans && planned.some((p) => p.date <= addDays(todayISO(), 3))

  if (!project) return null

  if (liveCount === undefined)
    return (
      <div className="grid gap-4" role="status" aria-busy="true">
        <span className="sr-only">{t('common.loading')}</span>
        <CardSkeleton className="h-16 max-w-sm" />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
        <CardSkeleton className="h-64" />
      </div>
    )

  const dueCard = canViewPlans ? (
    <Card className={cn('gap-0 overflow-hidden py-0 md:order-none md:col-span-6 md:col-start-7 md:row-start-2', urgent ? 'max-md:order-3' : 'max-md:order-7')} aria-labelledby="due-title">
      <div className="flex flex-wrap items-center justify-between gap-x-3 p-4">
        <CardHeading icon={CalendarClock} id="due-title" className="max-sm:text-base">
          {t('home.due')}
        </CardHeading>
        <Link to="/plans" aria-label={t('due.manage')} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline max-sm:text-[0.8125rem]">
          <span className="sm:hidden">{t('due.manageShort')}</span>
          <span className="max-sm:hidden">{t('due.manage')}</span>
        </Link>
      </div>
      {planned.length === 0 ? (
        <div className="flex flex-1 flex-col justify-center border-t">
          <EmptyState icon={CalendarCheck} title={t('home.dueEmptyTitle')} body={t('home.dueEmpty')} />
        </div>
      ) : (
        <ul className="divide-y border-t">
          {planned.slice(0, dueAll ? 8 : 3).map((p) => (
            <li key={p.id} className="grid gap-3 p-4">
              <Link to={`/payments/${p.id}`} className="flex min-w-0 items-start justify-between gap-3">
                <span className="grid min-w-0 gap-0.5">
                  <span className="truncate font-semibold max-sm:text-[0.9375rem]">{p.purpose}</span>
                  <span className="text-sm text-muted-foreground max-sm:text-xs">
                    {formatDate(p.date, lang)} · <span className="tabular whitespace-nowrap">{money(p.amount)}</span>
                  </span>
                </span>
                <StatusPill payment={p} />
              </Link>
              <DueActions payment={p} />
            </li>
          ))}
        </ul>
      )}
      {planned.length > 3 && (
        <button
          type="button"
          onClick={() => setDueAll((v) => !v)}
          aria-expanded={dueAll}
          className="min-h-11 border-t px-4 text-start text-sm font-semibold text-primary underline-offset-4 hover:underline max-sm:text-[0.8125rem]"
        >
          {dueAll ? t('home.dueLess') : t('attn.more', { count: Math.min(planned.length, 8) - 3 })}
        </button>
      )}
    </Card>
  ) : null

  const usedNote = budget ? (
    tone === 'danger' || tone === 'warning' ? (
      <Badge variant={tone === 'danger' ? 'danger' : 'warning'} className="w-fit">
        {t('home.budgetUsed', { pct: percent(constructionSpent, budget) })}
      </Badge>
    ) : (
      <span className="text-sm text-muted-foreground max-sm:text-xs">{t('home.budgetUsed', { pct: percent(constructionSpent, budget) })}</span>
    )
  ) : null

  return (
    <>
      <PageHeader
        title={project.name}
        subtitle={project.location || undefined}
        phoneTitleHidden
        subtitleClassName="text-sm"
        leading={
          <span className="grid size-14 overflow-hidden rounded-full bg-secondary text-primary shadow-sm ring-1 ring-border sm:size-16">
            {projectImageUrl ? (
              <img src={projectImageUrl} alt="" className="size-full object-cover" />
            ) : (
              <Building2 aria-hidden="true" className="m-auto size-6 sm:size-7" />
            )}
          </span>
        }
      />

      {canViewLedger && <section aria-label={t('home.budget')} className={cn('order-1 grid grid-cols-2 gap-3 md:order-none md:gap-6', showPlanned ? 'md:grid-cols-4' : 'md:grid-cols-3')}>
        <Kpi label={t('home.spent')} value={money(totalSpent)} icon={HandCoins} mesh={0} tint="champagne" to="/settlement">
          {awaiting > 0 && <span className="text-sm text-muted-foreground max-sm:text-xs">{t('home.awaiting', { amount: money(awaiting) })}</span>}
        </Kpi>
        <Kpi label={t('home.budget')} value={budget ? money(budget) : '—'} icon={Target} mesh={1} tint="amethyst" to={!budget && can('editProject') ? `/projects/${project.id}/edit` : canViewPhases ? '/phases' : '/'}>
          {!budget && <span className="text-sm text-primary underline underline-offset-4 max-sm:text-xs">{t('home.noBudget')}</span>}
        </Kpi>
        <Kpi label={t('home.left')} value={left === undefined ? '—' : money(left)} icon={Wallet} mesh={2} tint="emerald" to={canViewPhases ? '/phases' : '/'} className={showPlanned ? undefined : 'max-sm:col-span-2'} corner={budget ? usedNote : undefined}>
          {budget ? (
            <>
              <BudgetBar spent={constructionSpent} budget={budget} label={t('home.budgetUsed', { pct: percent(constructionSpent, budget) })} className="bg-white/70 ring-1 ring-[#172033]/25 ring-inset dark:bg-white/20 dark:ring-white/25" />
              {/* The note sits in the card's top right corner when the card is wide enough for it (about 216 px), and under the bar when it is narrow: a phone, or a narrow window. */}
              <span className="@[13.5rem]:hidden">{usedNote}</span>
            </>
          ) : null}
        </Kpi>
        {showPlanned && <Kpi label={t('home.planned')} value={money(sum(planned))} icon={CalendarClock} mesh={3} to="/ledger?status=planned" />}
      </section>}

      {canViewLedger && split && (
        <section aria-label={t('home.plotAndBuild')} className="order-1 md:order-none">
          <Card className="gap-0 px-3 py-2.5 md:px-5 md:py-4">
            <dl className={cn('grid gap-1 md:gap-6', split.totalPlanned !== undefined ? 'md:grid-cols-5' : 'md:grid-cols-4')}>
              {[
                [t('home.plotCost'), split.plot, false],
                [t('home.constructionSpent'), split.constructionSpent, false],
                [t('home.projectFeePaid'), feePaid, false],
                [t('home.totalSoFar'), split.totalSoFar + feePaid, true],
                ...(split.totalPlanned !== undefined ? [[t('home.totalPlanned'), split.totalPlanned, false] as const] : []),
              ].map(([label, value, strong]) => (
                <div key={String(label)} className={cn('flex items-baseline justify-between gap-3 md:grid md:gap-1', strong && 'border-t border-dashed pt-1 md:border-t-0 md:pt-0')}>
                  <dt className="text-sm text-muted-foreground max-sm:text-[0.8125rem]">{label}</dt>
                  <dd className={cn('tabular whitespace-nowrap', strong ? 'font-extrabold md:text-xl' : 'font-semibold md:text-xl md:font-extrabold')}>{money(Number(value))}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </section>
      )}

      {canViewLedger && <div className="order-2 empty:hidden md:order-none">
        <ApprovalsCard payments={live} />
      </div>}

      <div className="order-4 empty:hidden md:order-none">
        <AttentionCard items={attention} />
      </div>

      {/* On a phone this wrapper steps aside, so its cards take their place in the order above. */}
      <div className="grid gap-6 max-md:contents md:grid-cols-12">
        {/* On a phone a payment that is due or overdue comes before the recent payments; on a wide screen the places below hold. */}
        {urgent && dueCard}

        {canViewLedger && <Card className="gap-0 overflow-hidden py-0 max-md:order-6 md:col-span-12 md:col-start-1 md:row-start-1" aria-labelledby="recent-title">
          <div className="flex items-center justify-between gap-3 p-4">
            <CardHeading icon={ReceiptText} id="recent-title" className="max-sm:text-base">
              {t('home.recent')}
            </CardHeading>
            <Link to="/ledger" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline max-sm:text-[0.8125rem]">
              {t('home.viewAll')}
            </Link>
          </div>
          {recent.length === 0 ? <EmptyState compact icon={ReceiptText} title={t('home.recentEmpty')} /> : <PaymentsTable payments={recent.slice(0, 6)} compact />}
        </Card>}

        {!urgent && dueCard}

        {canViewPhases && <Card className="gap-0 overflow-hidden py-0 max-md:order-8 md:col-span-6 md:col-start-1 md:row-start-2" aria-labelledby="ph-title">
          <div className="flex flex-wrap items-center justify-between gap-x-3 p-4">
            <CardHeading icon={Layers3} id="ph-title" className="max-sm:text-base">
              {t('home.phaseProgress')}
            </CardHeading>
            <Link to="/phases" className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline max-sm:text-[0.8125rem]">
              {t('home.viewAll')}
            </Link>
          </div>
          <div className="grid divide-y border-t">
            {progress.rows.map(({ phase: ph, spent: s, budget: b, pct, done, state }) => (
              <Link key={ph.id} to={`/phases/${ph.id}`} className="grid gap-1.5 px-4 py-4 max-md:nth-[n+5]:hidden">
                <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-sm max-sm:text-[0.8125rem]">
                  <span className="font-semibold">{phaseName(ph)}</span>
                  <span className="tabular ms-auto whitespace-nowrap text-muted-foreground">
                    {done ? `${t('phases.finalCost')}: ${money(s)}` : b ? t('home.phaseOf', { spent: money(s), budget: money(b) }) : money(s)}
                  </span>
                </span>
                {/* A bar only while an estimate is being measured against; a finished phase shows how it ended. */}
                {!done && b ? <BudgetBar spent={s} budget={b} label={phaseName(ph)} /> : null}
                {b ? (
                  <span className={cn('flex flex-wrap items-center gap-2 text-sm text-muted-foreground max-sm:text-xs', (state === 'ok' || state === 'onEstimate' || state === 'under') && 'max-md:hidden')}>
                    {!done && state === 'ok' && <span>{t('phases.used', { pct })}</span>}
                    <BudgetChip state={state} spent={s} estimate={b} />
                  </span>
                ) : (
                  <span className="text-sm text-muted-foreground max-sm:text-xs">{done ? t('phases.done') : t('home.phaseNoBudget')}</span>
                )}
              </Link>
            ))}
            {progress.notStarted > 0 && <p className="px-4 py-3 text-sm text-muted-foreground max-sm:text-xs">{t('home.phasesNotStarted', { count: progress.notStarted })}</p>}
          </div>
        </Card>}
      </div>
    </>
  )
}
