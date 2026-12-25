import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Crown,
  Loader2,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { api } from '../../services/api'
import AlertBanner from '../AlertBanner'

const REG_NO_RE = /^[0-9]{5}[A-Z0-9]{5}$/

function createEmptySlot() {
  return {
    registration_number: '',
    lookupLoading: false,
    lookupError: '',
    student: null, // fetched AdminStudentLookupResponse
    mobile_number: '',
    email: '',
    github_url: '',
    linkedin_url: '',
  }
}

export default function RegisterTeamModal({ open, onClose, onCreated }) {
  const [teamSize, setTeamSize] = useState(2)
  const [slots, setSlots] = useState(() => [createEmptySlot(), createEmptySlot()])
  const [leaderIndex, setLeaderIndex] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (open) {
      setTeamSize(2)
      setSlots([createEmptySlot(), createEmptySlot()])
      setLeaderIndex(0)
      setSubmitting(false)
      setFormError('')
    }
  }, [open])

  if (!open) return null

  const handleSizeChange = (nextSize) => {
    setTeamSize(nextSize)
    setSlots((prev) => {
      if (nextSize > prev.length) {
        return [
          ...prev,
          ...Array.from({ length: nextSize - prev.length }, createEmptySlot),
        ]
      }
      return prev.slice(0, nextSize)
    })
    if (leaderIndex >= nextSize) {
      setLeaderIndex(0)
    }
    setFormError('')
  }

  const updateSlot = (idx, patch) => {
    setSlots((prev) =>
      prev.map((slot, i) => (i === idx ? { ...slot, ...patch } : slot))
    )
  }

  const fetchStudent = async (idx, rawReg) => {
    const reg = String(rawReg || '').trim().toUpperCase()
    if (!reg) {
      updateSlot(idx, { student: null, lookupError: '', lookupLoading: false })
      return
    }
    if (!REG_NO_RE.test(reg)) {
      updateSlot(idx, {
        student: null,
        lookupError: 'Enter a valid 10-character registration number (e.g., 25091A0501).',
        lookupLoading: false,
      })
      return
    }

    updateSlot(idx, { lookupLoading: true, lookupError: '', student: null })
    try {
      const info = await api.lookupAdminStudent(reg)
      setSlots((prev) =>
        prev.map((slot, i) => {
          if (i !== idx) return slot
          // Guard against stale response if admin kept typing
          if (slot.registration_number.trim().toUpperCase() !== reg) return slot
          return {
            ...slot,
            registration_number: info.registration_number,
            lookupLoading: false,
            lookupError: info.eligible ? '' : info.message,
            student: info,
            mobile_number: slot.mobile_number || info.mobile_number || '',
            email: slot.email || info.email || '',
          }
        })
      )
    } catch (err) {
      setSlots((prev) =>
        prev.map((slot, i) => {
          if (i !== idx) return slot
          if (slot.registration_number.trim().toUpperCase() !== reg) return slot
          return {
            ...slot,
            lookupLoading: false,
            student: null,
            lookupError: err.message || 'Student not found.',
          }
        })
      )
    }
  }

  const handleRegChange = (idx, value) => {
    const upper = value.toUpperCase().replace(/\s+/g, '')
    updateSlot(idx, {
      registration_number: upper,
      student: null,
      lookupError: '',
    })
    if (REG_NO_RE.test(upper)) {
      fetchStudent(idx, upper)
    }
  }

  const regList = slots.map((s) => s.registration_number.trim().toUpperCase()).filter(Boolean)
  const duplicateRegs = regList.filter((r, i) => regList.indexOf(r) !== i)
  const fetchedStudents = slots.map((s) => s.student).filter(Boolean)
  const hasMale = fetchedStudents.some((s) => s.gender === 'Male')
  const hasFemale = fetchedStudents.some((s) => s.gender === 'Female')
  const allFetchedEligible =
    slots.length === teamSize &&
    slots.every((s) => s.student && s.student.eligible && !s.lookupLoading)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')

    if (slots.some((s) => !s.student)) {
      setFormError('Please enter and verify a valid registration number for every team member.')
      return
    }
    if (duplicateRegs.length > 0) {
      setFormError(`Duplicate registration number(s) in team: ${[...new Set(duplicateRegs)].join(', ')}`)
      return
    }
    if (!allFetchedEligible) {
      setFormError('One or more selected students are not eligible (already registered or missing required records).')
      return
    }
    if (!hasMale || !hasFemale) {
      setFormError('Every team must include at least one Male and at least one Female member.')
      return
    }
    const leaderSlot = slots[leaderIndex]
    if (!leaderSlot || !leaderSlot.student) {
      setFormError('Please select a valid team leader from the team members.')
      return
    }

    for (let i = 0; i < slots.length; i += 1) {
      const s = slots[i]
      if (!s.mobile_number.trim() || !s.email.trim() || !s.github_url.trim() || !s.linkedin_url.trim()) {
        setFormError(`Member ${i + 1} (${s.student.registration_number}): Mobile, Email, GitHub URL, and LinkedIn URL are all required.`)
        return
      }
    }

    const payload = {
      team_size: teamSize,
      leader_registration_number: leaderSlot.student.registration_number,
      members: slots.map((s) => ({
        registration_number: s.student.registration_number,
        student_name: s.student.name,
        gender: s.student.gender,
        section: s.student.section,
        mobile_number: s.mobile_number.trim(),
        email: s.email.trim().toLowerCase(),
        github_url: s.github_url.trim(),
        linkedin_url: s.linkedin_url.trim(),
      })),
    }

    setSubmitting(true)
    try {
      const createdTeam = await api.createAdminTeam(payload)
      onCreated(createdTeam)
    } catch (err) {
      setFormError(err.message || 'Failed to register team. Please check all details and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-team-modal-title"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 bg-[#010D47] px-6 py-5 text-white border-b border-[#00FFFF]/25">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-[#00FFFF]">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 id="register-team-modal-title" className="text-lg sm:text-xl font-extrabold">
                Register New Team
              </h2>
              <p className="text-xs text-slate-200">
                Manually create a team. A unique batch ID (e.g., 24CSE001) is generated automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!submitting) onClose()
            }}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-5">
            {formError && <AlertBanner type="error">{formError}</AlertBanner>}

            {/* Team Size Selector */}
            <div className="rounded-2xl border border-slate-200 bg-[#F5F7FC] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-[#010D47]" />
                <div>
                  <p className="text-sm font-bold text-[#010D47]">Select Team Size</p>
                  <p className="text-xs text-slate-500">
                    Choose 2, 3, or 4 members. Must include at least 1 Male &amp; 1 Female.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {[2, 3, 4].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => handleSizeChange(sz)}
                    className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                      teamSize === sz
                        ? 'bg-[#010D47] text-white shadow-sm ring-2 ring-[#00FFFF]/60'
                        : 'border border-slate-300 bg-white text-[#010D47] hover:bg-slate-50'
                    }`}
                  >
                    {sz} Members
                  </button>
                ))}
              </div>
            </div>

            {/* Live Gender & Duplicate Status */}
            {fetchedStudents.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-full px-3 py-1 font-bold ${
                    hasMale && hasFemale
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  Gender Diversity: {hasMale ? 'Male ✓' : 'Male missing'} •{' '}
                  {hasFemale ? 'Female ✓' : 'Female missing'}
                </span>
                {duplicateRegs.length > 0 && (
                  <span className="rounded-full bg-red-100 px-3 py-1 font-bold text-red-800">
                    Duplicate: {[...new Set(duplicateRegs)].join(', ')}
                  </span>
                )}
              </div>
            )}

            {/* Member Cards */}
            <div className="space-y-4">
              {slots.map((slot, idx) => {
                const isLeader = leaderIndex === idx
                const isDup =
                  slot.registration_number &&
                  duplicateRegs.includes(slot.registration_number.trim().toUpperCase())
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-4 space-y-3 transition ${
                      isLeader
                        ? 'border-[#010D47]/50 bg-blue-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#010D47] text-xs font-bold text-white">
                          {idx + 1}
                        </span>
                        <h3 className="text-sm font-extrabold text-[#010D47]">
                          Member {idx + 1}
                        </h3>
                        {isLeader && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                            <Crown className="h-3 w-3 text-amber-600" />
                            Team Leader
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setLeaderIndex(idx)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                          isLeader
                            ? 'bg-amber-500 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Crown className="h-3.5 w-3.5" />
                        {isLeader ? 'Selected Leader' : 'Set as Leader'}
                      </button>
                    </div>

                    {/* Reg No Lookup Row */}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          value={slot.registration_number}
                          onChange={(e) => handleRegChange(idx, e.target.value)}
                          placeholder="Enter Registration No (e.g., 25091A0501)"
                          maxLength={10}
                          className={`w-full rounded-xl border px-3 py-2 text-sm font-mono uppercase text-[#010D47] focus:outline-none ${
                            isDup || slot.lookupError
                              ? 'border-red-400 focus:border-red-500'
                              : slot.student?.eligible
                              ? 'border-emerald-400 focus:border-emerald-500'
                              : 'border-slate-300 focus:border-[#010D47]'
                          }`}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={slot.lookupLoading || !slot.registration_number.trim()}
                        onClick={() => fetchStudent(idx, slot.registration_number)}
                        className="btn-secondary px-4 py-2 text-xs disabled:opacity-50"
                      >
                        {slot.lookupLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Search className="h-3.5 w-3.5 text-[#00FFFF]" />
                        )}
                        Fetch Details
                      </button>
                    </div>

                    {isDup && (
                      <p className="text-xs font-semibold text-red-600">
                        This registration number is duplicated within the team.
                      </p>
                    )}
                    {slot.lookupError && (
                      <p className="text-xs font-semibold text-red-600">
                        {slot.lookupError}
                      </p>
                    )}

                    {/* Auto-fetched Student Summary */}
                    {slot.student && (
                      <div
                        className={`rounded-xl border px-3.5 py-2.5 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 ${
                          slot.student.eligible
                            ? 'border-emerald-200 bg-emerald-50/70'
                            : 'border-red-200 bg-red-50/70'
                        }`}
                      >
                        <div className="col-span-2 sm:col-span-1">
                          <span className="block text-[10px] font-bold uppercase text-slate-500">
                            Name
                          </span>
                          <span className="font-bold text-[#010D47] flex items-center gap-1">
                            {slot.student.eligible && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            )}
                            <span className="truncate">{slot.student.name}</span>
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-slate-500">
                            Reg. No
                          </span>
                          <span className="font-mono font-bold text-[#010D47]">
                            {slot.student.registration_number}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-slate-500">
                            Gender
                          </span>
                          <span className="font-bold text-slate-800">
                            {slot.student.gender || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-slate-500">
                            Section
                          </span>
                          <span className="font-bold text-[#010D47]">
                            {slot.student.section || '—'}
                            {slot.student.group_name ? ` (${slot.student.group_name})` : ''}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Required Member Contact & Profile Links */}
                    {slot.student?.eligible && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            Mobile Number *
                          </label>
                          <input
                            type="tel"
                            required
                            value={slot.mobile_number}
                            onChange={(e) => updateSlot(idx, { mobile_number: e.target.value })}
                            placeholder="10-digit mobile (6-9...)"
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#010D47] focus:border-[#010D47] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            Email Address *
                          </label>
                          <input
                            type="email"
                            required
                            value={slot.email}
                            onChange={(e) => updateSlot(idx, { email: e.target.value })}
                            placeholder="student@domain.com"
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#010D47] focus:border-[#010D47] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            GitHub Profile URL *
                          </label>
                          <input
                            type="url"
                            required
                            value={slot.github_url}
                            onChange={(e) => updateSlot(idx, { github_url: e.target.value })}
                            placeholder="https://github.com/username"
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#010D47] focus:border-[#010D47] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            LinkedIn Profile URL *
                          </label>
                          <input
                            type="url"
                            required
                            value={slot.linkedin_url}
                            onChange={(e) => updateSlot(idx, { linkedin_url: e.target.value })}
                            placeholder="https://www.linkedin.com/in/username/"
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#010D47] focus:border-[#010D47] focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="btn-outline px-4 py-2 text-xs sm:text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !allFetchedEligible || duplicateRegs.length > 0 || !hasMale || !hasFemale}
              className="btn-primary px-5 py-2 text-xs sm:text-sm disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Registering Team...
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4" />
                  Register Team
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
