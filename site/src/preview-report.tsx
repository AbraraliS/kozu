import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { GlassActionButton } from './liquid-glass/glass-action-button'

function SampleReport() {
  const [total, setTotal] = useState<number | null>(null)
  const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

  return (
    <div className="sample-report">
      <GlassActionButton
        size="lg"
        material="tinted"
        className="kozu-action sample-report-action"
        pendingLabel="Building"
        successLabel="Summary ready"
        onAction={() => new Promise((resolve) => setTimeout(resolve, 350))}
        sweep={{
          from: 'center',
          colors: ['#473018', '#a87730', '#e8c36a', '#f9e8bc'],
          change: () => setTotal(500 + 40),
        }}
      >
        Build summary
      </GlassActionButton>
      <p role="status" className="sample-report-result">{total === null ? 'Uses the two sample entries.' : `Two entries · ${format.format(total)} spent`}</p>
    </div>
  )
}

export function mountSampleReport(host: HTMLElement) {
  createRoot(host).render(<SampleReport />)
}
