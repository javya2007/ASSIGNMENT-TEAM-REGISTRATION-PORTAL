import { RefreshCw } from 'lucide-react'

export default function AutoRefreshBar({
  lastUpdatedText,
  isRefreshing,
  onRefresh,
}) {
  return (
    <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 shadow-2xs">
      <span className="whitespace-nowrap">
        Last updated:{' '}
        <strong className="font-mono text-[#010D47]">{lastUpdatedText}</strong>
      </span>
      <button
        type="button"
        disabled={isRefreshing}
        onClick={() => onRefresh()}
        title="Refresh now (auto-refreshes every 2 minutes)"
        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-[#F5F7FC] px-2.5 py-1 font-bold text-[#010D47] hover:bg-slate-200/70 disabled:opacity-60 transition cursor-pointer"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[#FF6600]' : ''}`} />
        <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
      </button>
    </div>
  )
}
