import { Input } from './Input'
import { Button } from './Button'
import { formatAddress } from '../lib/formatAddress'
import type { Address } from '../lib/types'
import { NominatimAreaInput } from './NominatimAreaInput'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface AddressForm {
  label: string; street: string; city: string; area: string; block: string; building: string; floor: string; apartment: string
  latitude?: number; longitude?: number
}

interface GuestAddr {
  street: string; city: string; area: string; block: string; building: string
  latitude?: number; longitude?: number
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
          <Input type="text" placeholder={i18n.t('Label (e.g. Home)')} value={addrForm.label} onChange={(e) => onAddrFormChange({ ...addrForm, label: e.target.value })} autoComplete="off" />

          <NominatimAreaInput
            area={addrForm.area}
            street={addrForm.street}
            block={addrForm.block}
            building={addrForm.building}
            onPlaceSelected={(d) => onAddrFormChange({ ...addrForm, area: d.area, block: d.block, street: d.street, building: d.building, label: addrForm.label || d.area, latitude: d.latitude ?? addrForm.latitude, longitude: d.longitude ?? addrForm.longitude })}
            onAreaChange={(area) => onAddrFormChange({ ...addrForm, area })}
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm text-ink-dim mb-1 block">{i18n.t('Block *')}</label>
              <Input type="text" placeholder={i18n.t('Block number')} value={addrForm.block} onChange={(e) => onAddrFormChange({ ...addrForm, block: e.target.value })} autoComplete="off" />
            </div>
            <div>
              <NominatimAreaInput
                area={addrForm.street}
                street={addrForm.street}
                block={addrForm.block}
                building={addrForm.building}
                searchPrefix={addrForm.area}
                label={i18n.t('Street *')}
                placeholder={i18n.t('Street name')}
                onPlaceSelected={(d) => onAddrFormChange({ ...addrForm, area: d.area || addrForm.area, block: d.block || addrForm.block, street: d.street, building: d.building || addrForm.building, latitude: d.latitude ?? addrForm.latitude, longitude: d.longitude ?? addrForm.longitude })}
                onAreaChange={(val) => onAddrFormChange({ ...addrForm, street: val })}
              />
            </div>
          </div>

          <Input type="text" placeholder={i18n.t('Building / House No. (optional)')} value={addrForm.building} onChange={(e) => onAddrFormChange({ ...addrForm, building: e.target.value })} autoComplete="on" />

          <div className="grid grid-cols-2 gap-3">
            <Input type="text" placeholder={i18n.t('Floor (optional)')} value={addrForm.floor} onChange={(e) => onAddrFormChange({ ...addrForm, floor: e.target.value })} autoComplete="off" />
            <Input type="text" placeholder={i18n.t('Apartment (optional)')} value={addrForm.apartment} onChange={(e) => onAddrFormChange({ ...addrForm, apartment: e.target.value })} autoComplete="off" />
          </div>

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
