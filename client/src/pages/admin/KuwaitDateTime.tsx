import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { Input } from '../../components/Input'
import { kuwaitInput } from '../../lib/kuwaitTime'

type Props = {
  label: string
  name: string
  initial?: string | null
  required?: boolean
  onChange?: (value: string) => void
}

// Separate native controls keep minutes and the day period visible at large text sizes.
export function KuwaitDateTime({ label, name, initial, required, onChange }: Props) {
  const { i18n } = useLingui()
  const [day, clock] = kuwaitInput(initial ?? null).split('T')
  const [date, setDate] = useState(day)
  const [time, setTime] = useState(clock ?? '')
  function change(date: string, time: string) {
    setDate(date)
    setTime(time)
    onChange?.(date && time ? `${date}T${time}` : '')
  }
  return <fieldset className="min-w-0">
    <legend className="font-semibold">{label}</legend>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2 [&_label]:min-w-0 [&_input]:min-w-0 [&_input]:max-w-full [&_input]:px-2">
      <label>{i18n.t('Date')}<Input dir="ltr" type="date" required={required || !!time} value={date} onChange={e => change(e.target.value,time)} /></label>
      <label>{i18n.t('Time')}<Input dir="ltr" type="time" required={required || !!date} value={time} onChange={e => change(date,e.target.value)} /></label>
    </div>
    <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ''} />
  </fieldset>
}
