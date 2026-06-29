import { Input } from './Input'
import { Button } from './Button'
import { formatAddress } from '../lib/formatAddress'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface AddressForm {
  label: string; street: string; city: string; area: string; block: string; building: string
}

interface Address {
  id: number; label?: string; street: string; city: string; area?: string; block?: string; building?: string
}

interface AddressSelectorProps {
  addresses: Address[]
  loadingAddr: boolean
  showAddrForm: boolean
  addrForm: AddressForm
  addrError: string
  savingAddr: boolean
  selectedAddress: number | null
  onToggleForm: () => void
  onAddrFormChange: (f: AddressForm) => void
  onSaveAddress: () => void
  onSelectAddress: (id: number) => void
}

export function AddressSelector({
  addresses, loadingAddr, showAddrForm, addrForm, addrError, savingAddr,
  selectedAddress, onToggleForm, onAddrFormChange, onSaveAddress, onSelectAddress,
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
          <Input type="text" placeholder={i18n.t('Street *')} value={addrForm.street} onChange={(e) => onAddrFormChange({ ...addrForm, street: e.target.value })} autoComplete="street-address" />
          <Input type="text" placeholder={i18n.t('City *')} value={addrForm.city} onChange={(e) => onAddrFormChange({ ...addrForm, city: e.target.value })} autoComplete="address-level2" />
          <Input type="text" placeholder={i18n.t('Area *')} value={addrForm.area} onChange={(e) => onAddrFormChange({ ...addrForm, area: e.target.value })} autoComplete="address-level3" />
          <Input type="text" placeholder={i18n.t('Block *')} value={addrForm.block} onChange={(e) => onAddrFormChange({ ...addrForm, block: e.target.value })} autoComplete="on" />
          <Input type="text" placeholder={i18n.t('Building')} value={addrForm.building} onChange={(e) => onAddrFormChange({ ...addrForm, building: e.target.value })} autoComplete="on" />
          {addrError && <p className="text-destructive text-sm">{addrError}</p>}
          <Button type="button" onClick={onSaveAddress} disabled={savingAddr}>{i18n.t('Save Address')}</Button>
        </div>
      )}

      {!loadingAddr && addresses.length > 0 ? (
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
        </div>
      ) : !loadingAddr ? (
        <p className="text-sm text-ink-dim">{i18n.t('No saved addresses. Add one using the button above.')}</p>
      ) : null}
    </div>
  )
}
