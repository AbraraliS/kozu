import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { GlassButton } from './liquid-glass/glass-button'
import { GlassActionButton } from './liquid-glass/glass-action-button'
import { GlassTabs } from './liquid-glass/glass-tabs'
import { GlassBadge } from './liquid-glass/glass-badge'
import { GlassSlideToConfirm } from './liquid-glass/glass-slide-to-confirm'
import { GlassCard } from './liquid-glass/glass-card'
import { RangeSlider } from './liquid-glass/controls/RangeSlider'
import { Switch } from './liquid-glass/controls/Switch'
import { Checkbox } from './liquid-glass/controls/Checkbox'
import { GlassSelect } from './liquid-glass/glass-select'
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from './liquid-glass/glass-button-group'
import { GlassDropdownMenu, GlassDropdownMenuTrigger, GlassDropdownMenuContent, GlassDropdownMenuItem } from './liquid-glass/glass-dropdown-menu'
import { GlassPopover, GlassPopoverTrigger, GlassPopoverContent, GlassPopoverTitle, GlassPopoverDescription, GlassPopoverClose } from './liquid-glass/glass-popover'
import { GlassMenu, GlassMenuTrigger, GlassMenuContent, GlassMenuItem, GlassMenuSub, GlassMenuSubTrigger, GlassMenuSubContent } from './liquid-glass/glass-menu'
import { GlassSearch, type GlassSearchLayer } from './liquid-glass/glass-search'
import { GlassInput, GlassInputError } from './liquid-glass/glass-input'
import { GlassDialog, GlassDialogTrigger, GlassDialogContent, GlassDialogTitle, GlassDialogDescription, GlassDialogFooter, GlassDialogClose } from './liquid-glass/glass-dialog'
import { GlassAccordion, GlassAccordionItem, GlassAccordionTrigger, GlassAccordionContent } from './liquid-glass/glass-accordion'
import { GlassToaster, toast } from './liquid-glass/glass-toast'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import './playground.css'

const gold = '#e8c36a'
const waveColors = ['#473018', '#a87730', '#e8c36a', '#f9e8bc']
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const accounts = [{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Everyday bank' }]
const views = [{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }] as const
const example = 'Petrol 500 cash and chai 40 UPI'
const spending = {
  day: { 'All activity': 540, Cash: 500, UPI: 40 },
  week: { 'All activity': 1780, Cash: 730, UPI: 1050 },
  month: { 'All activity': 6420, Cash: 2170, UPI: 4250 },
}
const filters = ['All activity', 'Cash', 'UPI'] as const
const searchLayers: GlassSearchLayer[] = [
  { value: 'entries', label: 'Entries', icon: <span aria-hidden="true">₹</span>, items: [
    { value: 'petrol', label: 'Petrol · ₹500' }, { value: 'chai', label: 'Chai · ₹40' },
  ] },
  { value: 'places', label: 'Khata', icon: <span aria-hidden="true">↗</span>, items: [
    { value: 'bank', label: 'Everyday bank' }, { value: 'cash', label: 'Cash' },
  ] },
]

function Playground() {
  const [draft, setDraft] = useState('')
  const [account, setAccount] = useState<string | null>('cash')
  const [checked, setChecked] = useState(false)
  const [confirmation, setConfirmation] = useState(0)
  const [saved, setSaved] = useState(false)
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day')
  const [budget, setBudget] = useState(1500)
  const [visible, setVisible] = useState(true)
  const [selection, setSelection] = useState('')
  const [walletItem, setWalletItem] = useState('')
  const [report, setReport] = useState('')
  const [reportBusy, setReportBusy] = useState(false)
  const [reportCycle, setReportCycle] = useState(0)
  const [filter, setFilter] = useState<(typeof filters)[number]>('All activity')
  const total = spending[period][filter]

  function loadSample() {
    setDraft(example)
    setChecked(false)
    setSaved(false)
    setConfirmation((previous) => previous + 1)
  }

  function saveSample() {
    setSaved(true)
    toast.success('Sample entries saved', { description: 'The Android app keeps its own separate diary.' })
  }

  function reset() {
    setDraft('')
    setAccount('cash')
    setChecked(false)
    setSaved(false)
    setPeriod('day')
    setBudget(1500)
    setVisible(true)
    setSelection('')
    setWalletItem('')
    setFilter('All activity')
    setReport('')
    setReportCycle((previous) => previous + 1)
    setConfirmation((previous) => previous + 1)
  }

  return (
    <div className="workshop">
      <section className="workshop-section" id="diary" aria-labelledby="diary-title">
        <div className="workshop-heading">
          <h2 id="diary-title">Write a diary entry.</h2>
          <p>Load a sample, review the entry, and confirm it.</p>
        </div>
        <div className="workshop-stage">
          <div className="scene-stack">
            <div className="scene-row">
              <GlassButton size="lg" className="kozu-button" onClick={loadSample}>Load sample</GlassButton>
            </div>
            <form className="scene-stack" onSubmit={(event) => event.preventDefault()}>
              <Field name="diary" className="diary-field">
                <FieldLabel>Diary line</FieldLabel>
                <GlassInput
                  size="lg"
                  className="kozu-input w-full"
                  value={draft}
                  onValueChange={(next) => {
                    setDraft(next)
                    setChecked(false)
                    if (saved) {
                      setSaved(false)
                      setConfirmation((previous) => previous + 1)
                    }
                  }}
                  placeholder="Write a fictional entry"
                  clearLabel="Clear diary line"
                  maxLength={120}
                  required
                  shake
                />
                <GlassInputError match="valueMissing">Add a fictional diary line first.</GlassInputError>
              </Field>
              <GlassSelect className="kozu-select max-w-full" label="Default account" options={accounts} value={account} onValueChange={setAccount} />
            </form>
          </div>
          <div className="scene-stack">
            <GlassCard className="demo-card rounded-3xl p-5" tint={0.86}>
              <p className="demo-label">Entry review</p>
              <h3>{saved ? 'Saved in this demo' : draft ? 'Your sample draft' : 'No draft yet'}</h3>
              <p className="draft-text">{draft || 'Load the sample or write a fictional entry.'}</p>
              {draft && <p className="demo-label">{accounts.find((item) => item.value === account)?.label ?? 'No account selected'}</p>}
            </GlassCard>
            <Checkbox label="I reviewed this draft" checked={checked} onChange={setChecked} disabled={!draft.trim() || saved} theme="dark" color={gold} />
            <GlassSlideToConfirm key={confirmation} size="md" className="max-w-full" fillClassName="bg-[#e8c36a]" disabled={!checked || !account || !draft.trim()} onConfirm={saveSample} successLabel="Sample saved">
              Slide to save
            </GlassSlideToConfirm>
          </div>
        </div>
      </section>

      <section className="workshop-section" id="khata" aria-labelledby="khata-title">
        <div className="workshop-heading">
          <h2 id="khata-title">Explore the khata.</h2>
          <p>Change the period, try a sample budget, or look up an entry.</p>
        </div>
        <div className="workshop-stage">
          <div className="scene-stack">
            <GlassTabs size="lg" aria-label="Activity period" options={views} value={period} onValueChange={setPeriod} highlightClassName="bg-[#725b31]" />
            <GlassCard className="demo-card rounded-3xl p-5" tint={0.86}>
              <p className="demo-label">Spent this {period}</p>
              <p className="demo-amount">{visible ? rupees.format(total) : '••••'}</p>
              <p className="demo-label">{filter}</p>
            </GlassCard>
            <Switch label="Show amounts" checked={visible} onChange={setVisible} theme="dark" color={gold} />
            <RangeSlider label="Sample budget" min={500} max={10000} step={500} value={budget} onChange={setBudget} theme="dark" color={gold} showValue startIcon="none" endIcon="none" />
          </div>
          <div className="scene-stack">
            <GlassSearch className="kozu-search" label="Search sample entries and accounts" placeholder="Search khata" layers={searchLayers} onAction={(item) => { setSelection(String(item.label)) }} />
            <p className="demo-label" role="status">{selection ? `Selected: ${selection}` : 'Try searching for “petrol” or “bank”.'}</p>
            <div className="scene-row">
              <GlassButtonGroup size="lg" aria-label="Change activity period">
                <GlassButtonGroupItem aria-label="Previous period" disabled={period === 'day'} onClick={() => setPeriod(period === 'month' ? 'week' : 'day')}>‹</GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem aria-label="Next period" disabled={period === 'month'} onClick={() => setPeriod(period === 'day' ? 'week' : 'month')}>›</GlassButtonGroupItem>
              </GlassButtonGroup>
              <GlassDropdownMenu over="center">
                <GlassDropdownMenuTrigger className="kozu-button h-12">Filter</GlassDropdownMenuTrigger>
                <GlassDropdownMenuContent>
                  {filters.map((name) => <GlassDropdownMenuItem key={name} onSelect={() => setFilter(name)}>{name}</GlassDropdownMenuItem>)}
                </GlassDropdownMenuContent>
              </GlassDropdownMenu>
              <GlassPopover>
                <GlassPopoverTrigger className="kozu-button">Budget help</GlassPopoverTrigger>
                <GlassPopoverContent className="max-w-[calc(100vw-2rem)]">
                  <GlassPopoverTitle>Sample budget</GlassPopoverTitle>
                  <GlassPopoverDescription>The slider changes this preview’s budget. The selected period shows sample spending.</GlassPopoverDescription>
                  <GlassPopoverClose>Got it</GlassPopoverClose>
                </GlassPopoverContent>
              </GlassPopover>
            </div>
            <p className="demo-label" aria-live="polite">Budget {rupees.format(budget)}</p>
          </div>
        </div>
      </section>

      <section className="workshop-section" id="vault" aria-labelledby="vault-title">
        <div className="workshop-heading">
          <h2 id="vault-title">See how the vault works.</h2>
          <p>Open sample items, then try the report and status controls.</p>
        </div>
        <div className="workshop-stage">
          <div className="scene-stack">
            <div className="scene-row">
              <GlassMenu>
                <GlassMenuTrigger className="kozu-button">Browse wallet</GlassMenuTrigger>
                <GlassMenuContent>
                  <GlassMenuItem onSelect={() => setWalletItem('Sample debit card')}>Debit card</GlassMenuItem>
                  <GlassMenuSub>
                    <GlassMenuSubTrigger>Documents</GlassMenuSubTrigger>
                    <GlassMenuSubContent>
                      <GlassMenuItem onSelect={() => setWalletItem('Sample driving licence')}>Driving licence</GlassMenuItem>
                      <GlassMenuItem onSelect={() => setWalletItem('Sample passport')}>Passport</GlassMenuItem>
                    </GlassMenuSubContent>
                  </GlassMenuSub>
                </GlassMenuContent>
              </GlassMenu>
              <GlassDialog>
                <GlassDialogTrigger size="lg" className="kozu-button">Vault check</GlassDialogTrigger>
                <GlassDialogContent className="max-w-[calc(100vw-2rem)]">
                  <GlassDialogTitle>Saved secrets</GlassDialogTitle>
                  <GlassDialogDescription>The Android app asks for a biometric check or device PIN before you reveal a saved secret. This sample dialog has no real credentials.</GlassDialogDescription>
                  <GlassDialogFooter><GlassDialogClose variant="solid">Close</GlassDialogClose></GlassDialogFooter>
                </GlassDialogContent>
              </GlassDialog>
            </div>
            {walletItem && <p className="demo-label" role="status">Selected: {walletItem}</p>}
            <GlassAccordion variant="tiles" className="w-full">
              <GlassAccordionItem value="wallet">
                <GlassAccordionTrigger className="kozu-accordion-trigger">What stays on the phone?</GlassAccordionTrigger>
                <GlassAccordionContent><p>Saved cards and logins stay out of sync. Kozu stores them in the phone’s encrypted vault.</p></GlassAccordionContent>
              </GlassAccordionItem>
              <GlassAccordionItem value="offline">
                <GlassAccordionTrigger className="kozu-accordion-trigger">What works offline?</GlassAccordionTrigger>
                <GlassAccordionContent><p>The quick reader, khata, wallet and notes. Connected AI and optional sync need a network.</p></GlassAccordionContent>
              </GlassAccordionItem>
            </GlassAccordion>
          </div>
          <div className="scene-stack">
            <GlassCard className="demo-card rounded-3xl p-5" tint={0.86}>
              <div><GlassBadge className="kozu-badge" dotColor="#6f4d1b">Demo</GlassBadge></div>
              <h3>{report ? 'Report ready' : 'Build a khata summary'}</h3>
              <p>{report || 'Create a summary of the currently selected period.'}</p>
            </GlassCard>
            <div className="scene-row">
              <GlassActionButton
                material="tinted"
                size="lg"
                className="kozu-action"
                onAction={() => {
                  setReportBusy(true)
                  return new Promise((resolve) => setTimeout(resolve, 350))
                }}
                onActionError={() => setReportBusy(false)}
                sweep={{
                  from: 'center',
                  colors: waveColors,
                  change: () => {
                    setReport(`Spent ${rupees.format(total)} this ${period} · ${filter}.`)
                    setReportBusy(false)
                    toast.success('Sample report ready')
                  },
                }}
                resetKey={reportCycle}
                resetAfter={1800}
                pendingLabel="Building"
                successLabel="Report ready"
              >
                Build report
              </GlassActionButton>
              <GlassButton size="lg" className="kozu-button" disabled={reportBusy} onClick={reset}>Reset demo</GlassButton>
            </div>
          </div>
        </div>
      </section>
      <GlassToaster side="bottom" align="center" maxVisible={2} />
    </div>
  )
}

const root = document.getElementById('playground-root')
if (root) createRoot(root).render(<Playground />)
