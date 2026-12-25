import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { InvoiceButtons } from '../components/InvoiceButtons'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { getMyOrders, getMyAddresses, createAddress, updateAddress, deleteAddress, cancelMyOrder } from '../lib/api'
import { updateProfile } from '../lib/api/auth'
import { getTokenFromStorage, tokenMatches } from '../lib/api/core'
import { logoutUnfinished } from '../lib/logoutState'
import type { Order, Address } from '../lib/types'
import { STATUS_COLORS } from '../lib/config'
import { formatKWD } from '../lib/pricing'
import { formatAddress } from '../lib/formatAddress'
import { Seo } from '../components/Seo'
import { PageState } from '../components/PageState'
import { Input } from '../components/Input'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmptyState } from '../components/EmptyState'

import { customerStatusLabel } from '../lib/orderLabels'

// Another tab can log in as someone else. Starting again keeps one shopper's open forms and late answers out of the
// next shopper's account.
export function ProfilePage() {
  const { user } = useAuth()
  return <Profile key={user?.id} />
}

function Profile() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user, token, logout, updateUser, reloadSession } = useAuth()
  const session = token ? { Authorization: `Bearer ${token}` } : undefined
  // Storage can already hold the next shopper's login while this page still shows the last one's forms.
  // It holds nothing when it could not save this login, and the session above still names the right shopper.
  const signedOut = () => {
    if (user && !tokenMatches(token, user.id)) {
      reloadSession()
      return true
    }
    return logoutUnfinished() || ![token, null].includes(getTokenFromStorage())
  }
  const navigate = useNavigate()
  const [orders, setOrders] = useState<Order[]>([])
  const [totalOrders, setTotalOrders] = useState(0)
  const [ordersPage, setOrdersPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [addresses, setAddresses] = useState<Address[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showAddressForm, setShowAddressForm] = useState(false)
  const [editingAddressId, setEditingAddressId] = useState<number | null>(null)
  const [addrForm, setAddrForm] = useState({ label: '', street: '', city: '', area: '', block: '', building: '', floor: '', apartment: '' })
  const [addrError, setAddrError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{ message: string; action: (session?: HeadersInit) => void } | null>(null)
  const [editingInfo, setEditingInfo] = useState(false)
  const [infoForm, setInfoForm] = useState({ name_ar: '', name_en: '', phone: '' })
  const [infoError, setInfoError] = useState('')
  const [savingInfo, setSavingInfo] = useState(false)

  useEffect(() => {
    if (!user?.id) {
      navigate('/login')
      return
    }
    // A login in another tab can finish while this page reads the saved user and token.
    if (!tokenMatches(token, user.id)) return reloadSession()
    const ac = new AbortController()
    const { signal } = ac
    const session = token ? { Authorization: `Bearer ${token}` } : undefined
    const history = getMyOrders(signal, 1, 10, session).then(({ data, total }) => {
      if (signal.aborted) return
      setOrders(data)
      setTotalOrders(total)
      setOrdersPage(1)
      setError(null)
    }).catch((e) => {
      if (!signal.aborted) setError(e instanceof Error ? e.message : i18n.t('Failed to load orders'))
    })
    const addresses = getMyAddresses(signal, session).then(data => {
      if (!signal.aborted) setAddresses(data)
    }).catch(() => {
      if (!signal.aborted) setAddrError(i18n.t('Failed to load data'))
    })
    Promise.all([history, addresses]).then(() => { if (!signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [user?.id, token, navigate, i18n, reloadSession])

  function loadMoreOrders() {
    const nextPage = ordersPage + 1
    setLoadingMore(true)
    getMyOrders(undefined, nextPage, 10, session).then(({ data, total }) => {
      setOrders((prev) => [...prev, ...data])
      setOrdersPage(nextPage)
      setTotalOrders(total)
      setLoadingMore(false)
    }).catch(() => setLoadingMore(false))
  }

  function openNewAddress() {
    setEditingAddressId(null)
    setAddrForm({ label: '', street: '', city: '', area: '', block: '', building: '', floor: '', apartment: '' })
    setAddrError('')
    setShowAddressForm(true)
  }

  function openEditAddress(a: Address) {
    setEditingAddressId(a.id)
    setAddrForm({
      label: a.label || '',
      street: a.street || '',
      city: a.city || '',
      area: a.area || '',
      block: a.block || '',
      building: a.building || '',
      floor: a.floor || '',
      apartment: a.apartment || '',
    })
    setAddrError('')
    setShowAddressForm(true)
  }

  function saveAddress() {
    if (signedOut()) return
    if (!addrForm.street || !addrForm.city || !addrForm.area || !addrForm.block) {
      setAddrError(i18n.t('Street, city, area and block are required'))
      return
    }
    setSaving(true)
    setAddrError('')
    const promise = editingAddressId
      ? updateAddress(editingAddressId, addrForm, session)
      : createAddress(addrForm, session)
    promise.then(() => {
      setShowAddressForm(false)
      setEditingAddressId(null)
      setAddrForm({ label: '', street: '', city: '', area: '', block: '', building: '', floor: '', apartment: '' })
      setSaving(false)
      getMyAddresses(undefined, session).then(setAddresses).catch(console.error)
    }).catch((e) => {
      setAddrError(e instanceof Error ? e.message : (i18n.t('Save failed')))
      setSaving(false)
    })
  }

  function setDefaultAddress(id: number) {
    if (signedOut()) return
    updateAddress(id, { is_default: true }, session).then(() => {
      getMyAddresses(undefined, session).then(setAddresses).catch(console.error)
    }).catch(console.error)
  }

  function removeAddress(id: number) {
    setConfirmAction({ message: i18n.t('Delete this address?'), action: session => {
      deleteAddress(id, session).then(() => getMyAddresses(undefined, session).then(setAddresses)).catch(console.error)
    }})
  }

  function openEditInfo() {
    setInfoForm({
      name_ar: user?.name_ar || '',
      name_en: user?.name_en || '',
      phone: user?.phone || '',
    })
    setInfoError('')
    setEditingInfo(true)
  }

  function saveInfo() {
    if (signedOut()) return
    if (!infoForm.name_ar.trim() || !infoForm.name_en.trim()) {
      setInfoError(i18n.t('Both names are required'))
      return
    }
    setSavingInfo(true)
    setInfoError('')
    updateProfile({
      name_ar: infoForm.name_ar.trim(),
      name_en: infoForm.name_en.trim(),
      phone: infoForm.phone.trim(),
    }, session).then((updatedUser) => {
      updateUser(updatedUser)
      setEditingInfo(false)
      setSavingInfo(false)
    }).catch((e) => {
      setInfoError(e instanceof Error ? e.message : i18n.t('Save failed'))
      setSavingInfo(false)
    })
  }

  return (
    <>
    <PageState loading={loading} error={error}>
      <div className="max-w-4xl mx-auto px-4 py-8">
        <Seo title={i18n.t('My Profile')} description={i18n.t('Manage your orders, addresses, and account settings')} />
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl font-semibold font-display">{i18n.t('My Profile')}</h1>
          <button
            type="button"
            onClick={() => { logout(); navigate('/') }}
            className="min-h-11 min-w-11 text-destructive hover:text-destructive/80 text-sm"
          >
            {i18n.t('Logout')}
          </button>
        </div>

        <div className="mb-8 p-4 border border-border rounded-md">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">{i18n.t('Personal Info')}</h2>
            {user?.role !== 'owner' && !editingInfo && (
              <button type="button" onClick={openEditInfo} className="text-sm text-ink-dim hover:text-ink">
                ✏️ {i18n.t('Edit')}
              </button>
            )}
          </div>
          {editingInfo ? (
            <div className="space-y-3">
              <Input type="text" placeholder={i18n.t('Name (Arabic)')} value={infoForm.name_ar} onChange={(e) => setInfoForm({ ...infoForm, name_ar: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Name (English)')} value={infoForm.name_en} onChange={(e) => setInfoForm({ ...infoForm, name_en: e.target.value })} />
              <Input type="tel" placeholder={i18n.t('Phone (+965 XXXXXXXX)')} value={infoForm.phone} onChange={(e) => setInfoForm({ ...infoForm, phone: e.target.value })} />
              {infoError && <p className="text-destructive text-sm">{infoError}</p>}
              <div className="flex gap-2">
                <Button onClick={saveInfo} disabled={savingInfo}>{savingInfo ? i18n.t('Saving...') : i18n.t('Save')}</Button>
                <Button variant="ghost" onClick={() => setEditingInfo(false)}>{i18n.t('Cancel')}</Button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm text-ink-muted">
                {locale === 'ar' ? user?.name_ar : user?.name_en}
              </p>
              <p className="text-sm text-ink-muted">
                {user?.email}
              </p>
              {user?.phone && (
                <p className="text-sm text-ink-muted">
                  {user.phone}
                </p>
              )}
            </>
          )}
        </div>

        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold font-display">
              {i18n.t('Addresses')}
              {addresses.length > 0 && <span className="text-sm font-normal text-ink-dim ml-2">({addresses.length})</span>}
            </h2>
            <Button onClick={showAddressForm ? () => { setShowAddressForm(false); setAddrError('') } : openNewAddress} variant="ghost">
              {showAddressForm ? (i18n.t('Cancel')) : (i18n.t('Add Address'))}
            </Button>
          </div>

          {!showAddressForm && addrError && <p className="text-destructive text-sm">{addrError}</p>}
          {showAddressForm && (
            <div className="p-4 mb-4 border border-border rounded-md space-y-3">
              <p className="text-sm font-semibold">
                {editingAddressId ? i18n.t('Edit Address') : i18n.t('New Address')}
              </p>
              <Input type="text" placeholder={i18n.t('Label (e.g. Home)')} value={addrForm.label} onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Street *')} value={addrForm.street} onChange={(e) => setAddrForm({ ...addrForm, street: e.target.value })} />
              <Input type="text" placeholder={i18n.t('City *')} value={addrForm.city} onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Area *')} value={addrForm.area} onChange={(e) => setAddrForm({ ...addrForm, area: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Block *')} value={addrForm.block} onChange={(e) => setAddrForm({ ...addrForm, block: e.target.value })} />
              <p className="text-xs text-ink-dim -mt-2">{i18n.t('Block and street help us calculate your exact delivery fee')}</p>
              <Input type="text" placeholder={i18n.t('Building')} value={addrForm.building} onChange={(e) => setAddrForm({ ...addrForm, building: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Floor (optional)')} value={addrForm.floor} onChange={(e) => setAddrForm({ ...addrForm, floor: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Apartment (optional)')} value={addrForm.apartment} onChange={(e) => setAddrForm({ ...addrForm, apartment: e.target.value })} />
              {addrError && <p className="text-destructive text-sm">{addrError}</p>}
              <Button onClick={saveAddress} disabled={saving}>{editingAddressId ? i18n.t('Update') : i18n.t('Save')}</Button>
            </div>
          )}

          {addresses.length === 0 && !showAddressForm ? (
            <EmptyState
              icon="📍"
              title={i18n.t('No addresses saved')}
              description={i18n.t('Add a delivery address to speed up checkout')}
              ctaText={i18n.t('Add Address')}
              ctaOnClick={openNewAddress}
            />
          ) : addresses.length > 0 ? (
            <div className="space-y-3">
              {addresses.map((a) => (
                <div key={a.id} className="p-4 border border-border rounded-md text-sm flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-semibold">{a.label || (i18n.t('Address'))}</span>
                      {a.is_default ? (
                        <span className="text-xs bg-primary-dim/30 text-primary px-2 py-0.5 rounded">
                          {i18n.t('Default')}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-ink-muted">
                      {formatAddress(a, i18n.t('Block'), i18n.t('Bldg'))}
                    </p>
                    <div className="flex items-center gap-3 mt-2">
                      {!a.is_default && (
                        <button type="button" onClick={() => setDefaultAddress(a.id)} className="text-xs text-primary hover:underline">
                          {i18n.t('Set as default')}
                        </button>
                      )}
                      <button type="button" onClick={() => openEditAddress(a)} className="text-xs text-ink-dim hover:text-ink">
                        {i18n.t('Edit')}
                      </button>
                    </div>
                  </div>
                  <button type="button" onClick={() => removeAddress(a.id)} className="text-destructive hover:text-destructive/80 text-xs shrink-0">
                    {i18n.t('Delete')}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div>
          <h2 className="text-xl font-semibold font-display mb-4">{i18n.t('Order History')}</h2>
          {orders.length === 0 ? (
            <EmptyState
              icon="📦"
              title={i18n.t('No orders yet')}
              description={i18n.t("You haven't placed any orders yet. Start shopping to see your order history here.")}
              ctaText={i18n.t('Browse Products')}
              ctaTo="/products"
            />
          ) : (
            <>
              <div className="space-y-4">
                {orders.map((o) => (
                  <div key={o.id} className="p-4 border border-border rounded-md">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-semibold">
                        {i18n.t('Order')} #{o.id}
                      </span>
                      <span className={`text-xs px-2 py-0.5 rounded ${STATUS_COLORS[o.status] || STATUS_COLORS.placed}`}>
                        {customerStatusLabel(o.status)}
                      </span>
                    </div>
                    <p className="text-xs text-ink-dim mb-2">{new Date(o.created_at).toLocaleDateString(locale === 'ar' ? 'ar-KW' : 'en-KW')}</p>
                    <div className="text-xs text-ink-muted space-y-1">
                      {o.items.map((item) => (
                        <p key={item.id}>
                          {locale === 'ar' ? item.product_name_ar : item.product_name_en}
                          {(locale === 'ar' ? item.variant_name_ar : item.variant_name_en) && ` — ${locale === 'ar' ? item.variant_name_ar : item.variant_name_en}`}
                          {' '}x{item.quantity} — {formatKWD(item.unit_price)}
                        </p>
                      ))}
                    </div>
                    <p className="text-sm font-bold mt-2">{i18n.t('Total')}: {formatKWD(o.total)}</p>
                    <Link to={`/orders/${o.id}/tracking`} className="inline-flex items-center min-h-11 me-5 text-sm text-primary-text underline">{i18n.t('Track order')}</Link>
                    <InvoiceButtons id={o.id} />
                    {o.status === 'placed' && (
                      <button
                        type="button"
                        className="mt-2 text-sm text-destructive hover:underline"
                        onClick={() => setConfirmAction({ message: i18n.t('Cancel this order?'), action: session => {
                          cancelMyOrder(o.id, session).then(() => {
                            setOrders(prev => prev.map(order => order.id === o.id ? { ...order, status: 'cancelled' } : order))
                          }).catch(e => setError(e.message))
                        } })}
                      >
                        {i18n.t('Cancel')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {orders.length < totalOrders && (
                <div className="text-center mt-6">
                  <Button variant="outline" onClick={loadMoreOrders} disabled={loadingMore}>
                    {loadingMore ? i18n.t('Loading...') : i18n.t('Load More')}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </PageState>
      {confirmAction && (
        <ConfirmDialog
          message={confirmAction.message}
          onConfirm={() => { if (!signedOut()) confirmAction.action(session); setConfirmAction(null) }}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </>
  )
}
