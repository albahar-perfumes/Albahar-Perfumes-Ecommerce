import { useRef, useEffect } from 'react'
import { Input } from './Input'
import { Button } from './Button'
import { formatAddress } from '../lib/formatAddress'
import type { Address } from '../lib/types'
import { NominatimAreaInput } from './NominatimAreaInput'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import type { Country } from '../../../server/lib/destinations'
import type { OpenDestination } from '../lib/api/shipping'
import { AbroadAddressFields, CountrySelect } from './CountryAddress'

export interface AddressForm {
  label: string; street: string; city: string; area: string; block: string; building: string; floor: string; apartment: string
  latitude?: number; longitude?: number
  /** Missing for an address in Kuwait. */
  country?: Country; recipient?: string; region?: string; postal_code?: string
}

interface AddressSelectorProps {
  destinations: OpenDestination[]
  addresses: Address[]
  loadingAddr: boolean
  showAddrForm: boolean
  addrForm: AddressForm
  addrError: string
  savingAddr: boolean
  selectedAddress: number | null
  guestAddress?: AddressForm | null
  onToggleForm: () => void
  onAddrFormChange: (f: AddressForm) => void
  onSaveAddress: () => void
  onSelectAddress: (id: number) => void
}

export function AddressSelector({
  destinations,
  addresses, loadingAddr, showAddrForm, addrForm, addrError, savingAddr,
  selectedAddress, guestAddress, onToggleForm, onAddrFormChange, onSaveAddress, onSelectAddress,
}: AddressSelectorProps) {
  useLingui()
  const missing = (value: string) => !!addrError && !value.trim()
  const saved = useRef<HTMLInputElement>(null)
  const wasEditing = useRef(false)
  const save = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // The form is disabled during a save, which drops the focus. Return it after a failure.
    if (!savingAddr && addrError && document.activeElement === document.body) save.current?.focus()
  }, [savingAddr, addrError])
  useEffect(() => {
    // Saving removes the focused button. Keep the selected radio visible even in a long list.
    if (wasEditing.current && !showAddrForm && document.activeElement === document.body) saved.current?.focus()
    wasEditing.current = showAddrForm
  }, [showAddrForm])
  useEffect(() => {
    // The page can choose an address below the visible part of a long list. Scroll only the list.
    const row = saved.current?.closest('label'), list = row?.parentElement
    if (!row || !list) return
    const { top, bottom } = row.getBoundingClientRect(), box = list.getBoundingClientRect()
    if (top < box.top) list.scrollTop -= box.top - top
    // Show the start of an address that is taller than the list.
    else if (bottom > box.bottom) list.scrollTop += Math.min(bottom - box.bottom, top - box.top)
  }, [selectedAddress, loadingAddr])

  return (
    <section className="order-address" aria-busy={loadingAddr || savingAddr}>
      <div className="order-heading">
        <h2>{i18n.t('Delivery Address')}</h2>
        <Button type="button" id="add-address" variant="ghost" aria-expanded={showAddrForm} onClick={onToggleForm} disabled={loadingAddr || savingAddr}>
          {showAddrForm ? i18n.t('Cancel') : i18n.t('Add Address')}
        </Button>
      </div>

      {/* The answer to a save closes the form and selects the new address, so nothing here can change until then. */}
      {showAddrForm && (
        <fieldset className="my-3 space-y-3" disabled={savingAddr}>
          <CountrySelect id="checkout-country" label={i18n.t('Country')} value={addrForm.country} destinations={destinations}
            onChange={country => onAddrFormChange({ ...addrForm, country, city: country ? '' : 'Kuwait', street: '', region: '', postal_code: '', latitude: undefined, longitude: undefined })} />
          <label className="block"><span className="text-sm text-ink-dim mb-1 block">{i18n.t('Label (e.g. Home)')}</span>
            <Input type="text" value={addrForm.label} onChange={(e) => onAddrFormChange({ ...addrForm, label: e.target.value })} autoComplete="off" />
          </label>

          {addrForm.country ? <div className="shop-form shop-address-form">
            <AbroadAddressFields prefix="checkout" country={addrForm.country} form={addrForm} invalid={!!addrError}
              onChange={change => onAddrFormChange({ ...addrForm, ...change })} />
          </div> : <><NominatimAreaInput
            area={addrForm.area}
            invalid={missing(addrForm.area)}
            street={addrForm.street}
            block={addrForm.block}
            building={addrForm.building}
            onPlaceSelected={(d) => onAddrFormChange({ ...addrForm, ...d, label: addrForm.label || d.area })}
            onAreaChange={(area) => onAddrFormChange({ ...addrForm, area, latitude: undefined, longitude: undefined })}
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="checkout-block" className="text-sm text-ink-dim mb-1 block">{i18n.t('Block *')}</label>
              <Input id="checkout-block" type="text" required aria-invalid={missing(addrForm.block)} aria-describedby={missing(addrForm.block) ? 'address-error' : undefined}
                placeholder={i18n.t('Block number')} value={addrForm.block} onChange={(e) => onAddrFormChange({ ...addrForm, block: e.target.value, latitude: undefined, longitude: undefined })} autoComplete="off" />
            </div>
            <div>
              <NominatimAreaInput
                area={addrForm.street}
                invalid={missing(addrForm.street)}
                street={addrForm.street}
                block={addrForm.block}
                building={addrForm.building}
                searchPrefix={addrForm.area}
                label={i18n.t('Street *')}
                placeholder={i18n.t('Street name')}
                onPlaceSelected={(d) => onAddrFormChange({ ...addrForm, ...d, area: d.area || addrForm.area })}
                onAreaChange={(street) => onAddrFormChange({ ...addrForm, street, latitude: undefined, longitude: undefined })}
              />
            </div>
          </div>

          <label className="block"><span className="text-sm text-ink-dim mb-1 block">{i18n.t('Building')}</span>
            <Input type="text" placeholder={i18n.t('Building / House No. (optional)')} value={addrForm.building} onChange={(e) => onAddrFormChange({ ...addrForm, building: e.target.value, latitude: undefined, longitude: undefined })} autoComplete="on" />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label><span className="text-sm text-ink-dim mb-1 block">{i18n.t('Floor (optional)')}</span>
              <Input type="text" value={addrForm.floor} onChange={(e) => onAddrFormChange({ ...addrForm, floor: e.target.value })} autoComplete="off" />
            </label>
            <label><span className="text-sm text-ink-dim mb-1 block">{i18n.t('Apartment (optional)')}</span>
              <Input type="text" value={addrForm.apartment} onChange={(e) => onAddrFormChange({ ...addrForm, apartment: e.target.value })} autoComplete="off" />
            </label>
          </div>

          <input type="hidden" name="city" value={addrForm.city || 'Kuwait'} /></>}

          {addrError && <p id="address-error" role="alert" className="text-sm">{addrError}</p>}
          <Button ref={save} type="button" onClick={onSaveAddress}>{i18n.t('Save Address')}</Button>
        </fieldset>
      )}

      {!loadingAddr && (addresses.length > 0 || guestAddress) ? (
        <div className="order-addresses">
          {addresses.map((a) => (
            <label key={a.id}>
              <input type="radio" name="address" disabled={savingAddr} ref={selectedAddress === a.id ? saved : undefined} checked={selectedAddress === a.id} onChange={() => onSelectAddress(a.id)} />
              <div className="text-sm">
                <p className="font-medium">{a.label || i18n.t('Address')}</p>
                <p className="text-ink-dim">{formatAddress(a, i18n.t('Blk'), i18n.t('Bldg'))}</p>
              </div>
            </label>
          ))}
          {guestAddress && (
            <label>
              <input type="radio" name="address" ref={saved} checked={selectedAddress === -1} onChange={() => onSelectAddress(-1)} />
              <div className="text-sm">
                <p className="font-medium">{i18n.t('Address')}</p>
                <p className="text-ink-dim">{formatAddress(guestAddress, i18n.t('Blk'), i18n.t('Bldg'))}</p>
              </div>
            </label>
          )}
        </div>
      ) : !loadingAddr ? (
        <p className="text-sm text-ink-dim min-h-12">{i18n.t('No saved addresses. Add one using the button above.')}</p>
      ) : <div className="store-skeleton min-h-12" />}
    </section>
  )
}
