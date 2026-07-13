import { useState, useEffect, useRef } from 'react'
import { Input } from './Input'
import { Button } from './Button'
import { formatAddress } from '../lib/formatAddress'
import { getKuwaitAreas, getKuwaitAreaData } from '../lib/api'
import { GooglePlacesInput } from './GooglePlacesInput'
import type { Address } from '../lib/types'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface AddressForm {
  label: string; street: string; city: string; area: string; block: string; building: string
}

interface GuestAddr {
  street: string; city: string; area: string; block: string; building: string
}

interface AddressSelectorProps {
  addresses: Address[]
  loadingAddr: boolean
  showAddrForm: boolean
  addrForm: AddressForm
  addrError: string
  savingAddr: boolean
  selectedAddress: number | null
  guestAddress?: GuestAddr | null
  onToggleForm: () => void
  onAddrFormChange: (f: AddressForm) => void
  onSaveAddress: () => void
  onSelectAddress: (id: number) => void
}

export function AddressSelector({
  addresses, loadingAddr, showAddrForm, addrForm, addrError, savingAddr,
  selectedAddress, guestAddress, onToggleForm, onAddrFormChange, onSaveAddress, onSelectAddress,
}: AddressSelectorProps) {
  useLingui()
  const [areas, setAreas] = useState<string[]>([])
  const [blocks, setBlocks] = useState<string[]>([])
  const [streets, setStreets] = useState<string[]>([])
  const [areasLoading, setAreasLoading] = useState(false)
  // BUG FIX: previously a failed /delivery/areas request (network error,
  // CORS misconfig, VPS deploy issue, etc.) was swallowed by `.catch(() =>
  // {})`, leaving the Area dropdown with ZERO options and no way to type
  // one manually — the customer would see what looks like a missing/broken
  // address book with no way to check out. Track the failure and offer a
  // free-text fallback so a Kuwait-areas API problem never blocks checkout.
  const [areasError, setAreasError] = useState(false)
  const [areaDataError, setAreaDataError] = useState(false)
  const prevAreaRef = useRef('')

  useEffect(() => {
    setAreasLoading(true)
    getKuwaitAreas()
      .then((list) => { setAreas(list); setAreasError(list.length === 0) })
      .catch((err) => {
        console.error('Failed to load Kuwait areas list — falling back to manual entry:', err)
        setAreas([])
        setAreasError(true)
      })
      .finally(() => setAreasLoading(false))
  }, [])

  useEffect(() => {
    const area = addrForm.area.trim()
    if (!area || area.toLowerCase() === prevAreaRef.current.toLowerCase()) return
    prevAreaRef.current = area
    setAreaDataError(false)
    getKuwaitAreaData(area).then((data) => {
      setBlocks(data.blocks || [])
      setStreets(data.streets || [])
      if (!data.blocks?.length && !data.streets?.length) setAreaDataError(true)
    }).catch((err) => {
      console.error(`Failed to load block/street list for area "${area}" — falling back to manual entry:`, err)
      setBlocks([])
      setStreets([])
      setAreaDataError(true)
    })
  }, [addrForm.area])

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-semibold">{i18n.t('Delivery Address')}</h3>
        <Button type="button" variant="ghost" onClick={onToggleForm}>
          {showAddrForm ? i18n.t('Cancel') : i18n.t('Add Address')}
        </Button>
      </div>

      {showAddrForm && (
        <div className="p-4 mb-3 border border-border rounded-md space-y-3">
          <GooglePlacesInput onPlaceSelected={(d) => {
            onAddrFormChange({ ...addrForm, area: d.area, block: d.block, street: d.street, building: d.building, label: d.label || d.area })
          }} />
          <Input type="text" placeholder={i18n.t('Label (e.g. Home)')} value={addrForm.label} onChange={(e) => onAddrFormChange({ ...addrForm, label: e.target.value })} autoComplete="off" />

          <div>
            <label className="text-sm text-ink-dim mb-1 block">{i18n.t('Area *')}</label>
            {areasError ? (
              <>
                <Input
                  type="text"
                  placeholder={i18n.t('Type your area (e.g. Salmiya)')}
                  value={addrForm.area}
                  onChange={(e) => onAddrFormChange({ ...addrForm, area: e.target.value })}
                  autoComplete="off"
                />
                <p className="text-xs text-ink-dim mt-1">
                  {i18n.t("Couldn't load the area list automatically — please type your area, block and street.")}
                </p>
              </>
            ) : (
              <select
                value={addrForm.area}
                onChange={(e) => onAddrFormChange({ ...addrForm, area: e.target.value, block: '', street: '' })}
                className="w-full border border-border rounded-md bg-surface text-ink text-sm px-3 py-2 focus:outline-none focus:border-primary"
                disabled={areasLoading}
              >
                <option value="">{areasLoading ? i18n.t('Loading areas...') : i18n.t('Select area')}</option>
                {areas.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm text-ink-dim mb-1 block">{i18n.t('Block *')}</label>
              {areasError || areaDataError || blocks.length === 0 ? (
                <Input
                  type="text"
                  placeholder={i18n.t('Block')}
                  value={addrForm.block}
                  onChange={(e) => onAddrFormChange({ ...addrForm, block: e.target.value })}
                  autoComplete="off"
                  disabled={!addrForm.area}
                />
              ) : (
                <select
                  value={addrForm.block}
                  onChange={(e) => onAddrFormChange({ ...addrForm, block: e.target.value })}
                  className="w-full border border-border rounded-md bg-surface text-ink text-sm px-3 py-2 focus:outline-none focus:border-primary"
                  disabled={!addrForm.area}
                >
                  <option value="">{i18n.t('Select block')}</option>
                  {blocks.map((b) => (
                    <option key={b} value={b}>{i18n.t('Block')} {b}</option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="text-sm text-ink-dim mb-1 block">{i18n.t('Street *')}</label>
              {areasError || areaDataError || streets.length === 0 ? (
                <Input
                  type="text"
                  placeholder={i18n.t('Street')}
                  value={addrForm.street}
                  onChange={(e) => onAddrFormChange({ ...addrForm, street: e.target.value })}
                  autoComplete="off"
                  disabled={!addrForm.area}
                />
              ) : (
                <select
                  value={addrForm.street}
                  onChange={(e) => onAddrFormChange({ ...addrForm, street: e.target.value })}
                  className="w-full border border-border rounded-md bg-surface text-ink text-sm px-3 py-2 focus:outline-none focus:border-primary"
                  disabled={!addrForm.area}
                >
                  <option value="">{i18n.t('Select street')}</option>
                  {streets.map((s) => (
                    <option key={s} value={s}>{i18n.t('Street')} {s}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <Input type="text" placeholder={i18n.t('Building')} value={addrForm.building} onChange={(e) => onAddrFormChange({ ...addrForm, building: e.target.value })} autoComplete="on" />

          <input type="hidden" name="city" value={addrForm.city || 'Kuwait'} />

          {addrError && <p className="text-destructive text-sm">{addrError}</p>}
          <Button type="button" onClick={onSaveAddress} disabled={savingAddr}>{i18n.t('Save Address')}</Button>
        </div>
      )}

      {!loadingAddr && (addresses.length > 0 || guestAddress) ? (
        <div className="space-y-2">
          {addresses.map((a) => (
            <label key={a.id} className="flex items-start gap-3 p-3 border border-border rounded-md cursor-pointer hover:bg-surface transition-colors">
              <input type="radio" name="address" checked={selectedAddress === a.id} onChange={() => onSelectAddress(a.id)} className="mt-1" />
              <div className="text-sm">
                <p className="font-medium">{a.label || i18n.t('Address')}</p>
                <p className="text-ink-dim">{formatAddress(a, i18n.t('Blk'), i18n.t('Bldg'))}</p>
              </div>
            </label>
          ))}
          {guestAddress && (
            <label className="flex items-start gap-3 p-3 border border-border rounded-md cursor-pointer hover:bg-surface transition-colors">
              <input type="radio" name="address" checked={selectedAddress === -1} onChange={() => onSelectAddress(-1)} className="mt-1" />
              <div className="text-sm">
                <p className="font-medium">{i18n.t('Address')}</p>
                <p className="text-ink-dim">{[guestAddress.area, i18n.t('Blk') + ' ' + guestAddress.block, i18n.t('Street') + ' ' + guestAddress.street, guestAddress.building].filter(Boolean).join(', ')}</p>
              </div>
            </label>
          )}
        </div>
      ) : !loadingAddr ? (
        <p className="text-sm text-ink-dim">{i18n.t('No saved addresses. Add one using the button above.')}</p>
      ) : null}
    </div>
  )
}
