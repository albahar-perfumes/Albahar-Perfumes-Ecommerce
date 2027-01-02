import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { InvoiceButtons } from '../components/InvoiceButtons'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { getMyOrders, getMyAddresses, createAddress, updateAddress, deleteAddress, cancelMyOrder, HttpError } from '../lib/api'
import { updateProfile } from '../lib/api/auth'
import { getMyOrderStatus } from '../lib/api/orders'
import { tokenMatches } from '../lib/api/core'
import type { OrderStatus } from '../lib/config'
import type { Order, Address } from '../lib/types'
import { formatKWD } from '../lib/pricing'
import { formatAddress } from '../lib/formatAddress'
import { isoTime, shopDate } from '../lib/shopDate'
import { Seo } from '../components/Seo'
import { Skeleton } from '../components/Skeleton'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ShopIcon } from '../components/shop/ShopIcon'
import { ButtonLink, Field, FormError, PageHead, SubmitButton } from '../components/shop/ShopPage'
import { customerStatusLabel } from '../lib/orderLabels'
import { AbroadAddressFields, CountrySelect } from '../components/CountryAddress'
import type { AddressForm } from '../components/AddressSelector'
import { useDestinations } from '../hooks/useShipping'
import { countryAbroad } from '../lib/abroad'

const blankAddress: AddressForm = { label: '', street: '', city: '', area: '', block: '', building: '', floor: '', apartment: '' }
const infoFields = ['name_ar', 'name_en', 'phone'] as const

function addressChanges(original: Address, draft: AddressForm) {
  const fields = ['label', 'street', 'city', 'area', 'block', 'building', 'floor', 'apartment', 'recipient', 'region', 'postal_code'] as const
  const changes: Partial<AddressForm> = {}
  for (const key of fields) {
    const value = draft[key] ?? ''
    if (value !== (original[key] ?? '')) changes[key] = value
  }
  return { ...changes, expected_address: original }
}

function focusAddressError(message: HTMLParagraphElement | null) {
  if (!message || (document.activeElement !== document.body && !message.closest('form')?.contains(document.activeElement))) return
  message.focus({ preventScroll: true })
  message.scrollIntoView({ block: 'center', behavior: 'instant' })
}

// Another tab can log in as someone else. Starting again keeps one shopper's open forms and late answers out of the
// next shopper's account.
export function ProfilePage() {
  const { user } = useAuth()
  return <Profile key={user?.id} />
}

function Profile() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user, token, logout, updateUser, reloadSession, checkSession } = useAuth()
  const session = token ? { Authorization: `Bearer ${token}` } : undefined
  // Another tab can log in or out while this page still shows the last shopper's forms. The page then changes to the
  // current login.
  const signedOut = () => !checkSession()
  const navigate = useNavigate()
  const [orders, setOrders] = useState<Order[]>([])
  const [cancellations, setCancellations] = useState<Partial<Record<number, 'pending' | 'checking' | 'unknown' | OrderStatus>>>({})
  const [totalOrders, setTotalOrders] = useState(0)
  const [ordersPage, setOrdersPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const [addresses, setAddresses] = useState<Address[]>([])
  const [loadingOrders, setLoadingOrders] = useState(true)
  const [loadingAddresses, setLoadingAddresses] = useState(true)
  const [addressesFailed, setAddressesFailed] = useState(false)
  const [addressAction, setAddressAction] = useState<'pending' | { id: number; error: 'default' | 'delete' | 'linked' | 'changedDefault' | 'changedDelete' } | null>(null)
  const changingAddress = addressAction === 'pending'
  // On phones the panel stays hidden until the orders above it have their height.
  const [waiting, setWaiting] = useState(onPhone)
  const [ordersLast, setOrdersLast] = useState(false)
  // Loading orders below the panel fill a screen, but only from a moment when the footer is off screen. Growing would move it.
  const [ordersTall, setOrdersTall] = useState(false)
  // Turns false one frame after the orders are drawn. The browser picks what to keep still while it draws them.
  const [ordersLate, setOrdersLate] = useState(false)
  // The token the server last accepted. Until it accepts this one the login can be expired, so the saved details stay hidden.
  const [accepted, setAccepted] = useState<string | null>(null)
  const confirmed = accepted === token
  const [attempt, setAttempt] = useState(0)
  // Late orders keep the height of their loading shapes, so the footer stays where it is.
  const [ordersHeight, setOrdersHeight] = useState<number>()
  // After Retry, the addresses reach the bottom of the screen until a form opens. A long list then moves nothing on screen.
  const [addressesHeight, setAddressesHeight] = useState<number>()
  const [error, setError] = useState<string | null>(null)
  const [showAddressForm, setShowAddressForm] = useState(false)
  const [editingAddress, setEditingAddress] = useState<Address | null>(null)
  const [addrForm, setAddrForm] = useState(blankAddress)
  const [addrError, setAddrError] = useState<'' | 'changed' | 'deleted' | 'invalid' | 'failed'>('')
  const destinations = useDestinations() ?? []
  const [saving, setSaving] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{ message: string; action: (session?: { Authorization: string }) => void } | null>(null)
  const [infoForm, setInfoForm] = useState({ name_ar: '', name_en: '', phone: '' })
  const [originalInfo, setOriginalInfo] = useState<typeof infoForm | null>(null)
  const [infoError, setInfoError] = useState<'' | 'names' | 'phone' | 'failed'>('')
  const [savingInfo, setSavingInfo] = useState(false)

  // Only the latest read counts, so a slow one cannot undo a newer save.
  const addressRead = useRef<AbortController>(null)
  // A save can finish after the shopper logs in again. The read after it uses the new login.
  const currentToken = useRef<string>(null)
  const ordersStart = useRef(0)
  const readAddresses = useCallback(() => {
    const token = currentToken.current
    if (!token) return
    addressRead.current?.abort()
    const read = addressRead.current = new AbortController()
    getMyAddresses(read.signal, { Authorization: `Bearer ${token}` }).then(data => {
      if (read.signal.aborted) return
      setAddresses(data)
      setAddressesFailed(false)
      setAccepted(token)
    }).catch(() => {
      if (!read.signal.aborted) setAddressesFailed(true)
    }).finally(() => { if (!read.signal.aborted) setLoadingAddresses(false) })
  }, [])

  useEffect(() => {
    if (!user?.id) {
      navigate('/login')
      return
    }
    // A login in another tab can finish while this page reads the saved user and token.
    if (!tokenMatches(token, user.id)) return reloadSession()
    currentToken.current = token
    const ac = new AbortController()
    const { signal } = ac
    ordersStart.current = performance.now()
    getMyOrders(signal, 1, 10, { Authorization: `Bearer ${token}` }).finally(() => {
      if (!signal.aborted) setOrdersHeight(document.getElementById('orders-title')?.closest('section')?.offsetHeight)
    }).then(({ data, total }) => {
      if (signal.aborted) return
      setOrders(data)
      setTotalOrders(total)
      setOrdersPage(1)
      setMoreFailed(false)
      setError(null)
      setAccepted(token)
    }).catch((e) => {
      if (!signal.aborted) setError(e instanceof Error ? e.message : i18n.t('Failed to load orders'))
    }).finally(() => { if (!signal.aborted) setLoadingOrders(false) })
    readAddresses()
    return () => { ac.abort(); addressRead.current?.abort(); currentToken.current = null }
  }, [user?.id, token, navigate, i18n, reloadSession, readAddresses, attempt])

  const nextFocus = useRef('')
  const moveOrders = useCallback(() => {
    if (!onPhone()) return
    if (document.activeElement?.id === 'orders-title') nextFocus.current = 'info-title'
    setOrdersLast(true)
  }, [])
  // On phones, slow orders go below the panel, so they cannot push an open form away. They stay on top while the
  // addresses load, because a late address list would move them, and the panel has nothing to use until then.
  // Failed addresses wait longer, because Retry can still bring a list.
  useEffect(() => {
    if (!loadingOrders || loadingAddresses) return
    const wait = ordersStart.current + (addressesFailed ? 10_000 : 5000) - performance.now()
    const timer = setTimeout(moveOrders, Math.max(0, wait))
    return () => clearTimeout(timer)
  }, [loadingOrders, loadingAddresses, addressesFailed, moveOrders])
  // A wide screen always shows the panel, so turning it into the phone layout must not hide a form that is open there.
  useEffect(() => {
    if (!loadingOrders && !loadingMore) return
    const phone = matchMedia(PHONE)
    const turned = () => {
      if (!phone.matches) setWaiting(false)
      else if (loadingOrders && loadingAddresses && !ordersLast && !showAddressForm) setWaiting(true)
      else if (loadingOrders) moveOrders()
    }
    phone.addEventListener('change', turned)
    return () => phone.removeEventListener('change', turned)
  }, [loadingOrders, loadingAddresses, loadingMore, ordersLast, showAddressForm, moveOrders])

  // Screen readers announce text that is added to a status already on the page, and often skip text it starts with.
  const loading = loadingOrders || loadingAddresses
  const [notice, setNotice] = useState<'' | 'loading' | 'info' | 'address'>('')
  useEffect(() => {
    if (!loading) return
    const timer = setTimeout(() => setNotice('loading'), 500)
    return () => { clearTimeout(timer); setNotice(notice => notice === 'loading' ? '' : notice) }
  }, [loading])

  useEffect(() => {
    const frame = requestAnimationFrame(() => setOrdersLate(loadingOrders))
    return () => cancelAnimationFrame(frame)
  }, [loadingOrders])

  useEffect(() => {
    const footer = document.querySelector('.store-footer')
    if (!loadingOrders || !footer) return
    const watch = new IntersectionObserver(([{ isIntersecting }]) => setOrdersTall(tall => !isIntersecting || (ordersLast && tall)), { rootMargin: '-1px' })
    watch.observe(footer)
    return () => watch.disconnect()
  }, [loadingOrders, ordersLast])

  // Closing a form or loading more orders removes the button that had focus. This runs once the change is on the page.
  const returnFocus = (id: string) => { nextFocus.current = id }
  useEffect(() => {
    const id = nextFocus.current
    nextFocus.current = ''
    // A tap in Safari does not focus a button, so the page around it can have the focus.
    if (id && document.activeElement?.matches('body, main')) document.getElementById(id)?.focus()
  })

  function loadMoreOrders() {
    const nextPage = ordersPage + 1
    setLoadingMore(true)
    setWaiting(onPhone())
    setMoreFailed(false)
    getMyOrders(AbortSignal.timeout(10_000), nextPage, 10, session, orders[0].id).then(({ data, total }) => {
      setOrders((prev) => [...prev, ...data])
      setOrdersPage(nextPage)
      setTotalOrders(total)
      setLoadingMore(false)
      if (data[0]) returnFocus(`order-${data[0].id}`)
    }).catch(() => {
      setLoadingMore(false)
      setMoreFailed(true)
      returnFocus('orders-retry')
    })
  }

  // A lost reply can mean the cancellation succeeded. Only a fresh 'placed' permits another attempt.
  async function checkOrder(id: number) {
    const token = currentToken.current
    if (!token) return
    setCancellations(prev => ({ ...prev, [id]: 'checking' }))
    const status = await getMyOrderStatus(id, { Authorization: `Bearer ${token}` }).catch(() => 'unknown' as const)
    setCancellations(prev => ({ ...prev, [id]: status }))
    returnFocus(`order-${id}`)
  }

  function cancelOrder(id: number) {
    setConfirmAction({ message: i18n.t('Cancel this order?'), action: session => {
      setCancellations(prev => ({ ...prev, [id]: 'pending' }))
      cancelMyOrder(id, session).then(() => {
        setCancellations(prev => ({ ...prev, [id]: 'cancelled' }))
        returnFocus(`order-${id}`)
      }, () => checkOrder(id))
    } })
  }

  function retryAddresses() {
    const section = document.getElementById('addresses-title')?.closest('section')
    if (section) setAddressesHeight(innerHeight - section.getBoundingClientRect().top)
    setAddressesFailed(false)
    setLoadingAddresses(true)
    returnFocus('addresses-title')
    readAddresses()
  }

  function retryAll() {
    setError(null)
    setAddressesFailed(false)
    setLoadingOrders(true)
    setWaiting(onPhone())
    // An address form can be open here, and it stays on the page.
    const ordersFirst = onPhone() && !showAddressForm
    setOrdersLast(onPhone() && showAddressForm)
    setLoadingAddresses(true)
    returnFocus(ordersFirst ? 'orders-title' : 'info-title')
    setAttempt(attempt + 1)
  }

  function openNewAddress() {
    setAddressAction(null)
    setNotice('')
    setAddressesHeight(undefined)
    setEditingAddress(null)
    setAddrForm(blankAddress)
    setAddrError('')
    setShowAddressForm(true)
  }

  function closeAddress() {
    setShowAddressForm(false)
    setAddrError('')
    returnFocus('addresses-title')
  }

  function closeInfo() {
    setOriginalInfo(null)
    returnFocus('info-title')
  }

  function openEditAddress(a: Address) {
    setAddressAction(null)
    setNotice('')
    setAddressesHeight(undefined)
    setEditingAddress(a)
    setAddrForm({
      label: a.label || '',
      street: a.street || '',
      city: a.city || '',
      area: a.area || '',
      block: a.block || '',
      building: a.building || '',
      floor: a.floor || '',
      apartment: a.apartment || '',
      country: countryAbroad(a),
      recipient: a.recipient || '',
      region: a.region || '',
      postal_code: a.postal_code || '',
    })
    setAddrError('')
    setShowAddressForm(true)
  }

  function saveAddress() {
    if (signedOut()) return
    setSaving(true)
    setAddrError('')
    const promise = editingAddress
      ? updateAddress(editingAddress.id, addressChanges(editingAddress, addrForm), session)
      : createAddress(addrForm, session)
    promise.then(saved => {
      // The list shows the address before the read below answers, in the order the server uses.
      setAddresses(prev => editingAddress ? prev.map(a => a.id === editingAddress.id ? { ...a, ...saved } : a)
        : [...prev, saved].sort((a, b) => Number(b.is_default) - Number(a.is_default) || b.id - a.id))
      closeAddress()
      setNotice('address')
      setSaving(false)
      readAddresses()
    }).catch((e) => {
      if (editingAddress && e instanceof HttpError && (e.status === 404 || e.message === 'ADDRESS_CHANGED')) {
        setAddrError(e.status === 404 ? 'deleted' : 'changed')
        setAddresses(prev => prev.filter(a => a.id !== editingAddress.id))
        setLoadingAddresses(true)
        readAddresses()
      } else {
        setAddrError(e instanceof Error && e.message === 'INVALID_ADDRESS' ? 'invalid' : 'failed')
      }
      setSaving(false)
    })
  }

  function refreshChangedAddress(id: number, error: 'changedDefault' | 'changedDelete') {
    setAddressAction({ id, error })
    setAddresses(prev => prev.filter(a => a.id !== id))
    setLoadingAddresses(true)
    readAddresses()
  }

  function setDefaultAddress(address: Address) {
    if (changingAddress || signedOut()) return
    const { id } = address
    setAddressAction('pending')
    updateAddress(id, { is_default: true, expected_address: address }, session).then(() => {
      setAddresses(prev => prev.map(a => ({ ...a, is_default: Number(a.id === id) })))
      setAddressAction(null)
      readAddresses()
    }, e => {
      if (e instanceof HttpError && e.status === 409 && e.message === 'ADDRESS_CHANGED') {
        refreshChangedAddress(id, 'changedDefault')
      } else setAddressAction({ id, error: 'default' })
    })
  }

  function removeAddress(address: Address) {
    if (changingAddress) return
    const { id } = address
    setConfirmAction({ message: i18n.t('Delete this address?'), action: session => {
      setAddressAction('pending')
      deleteAddress(id, session, address).then(() => {
        setAddresses(prev => prev.filter(a => a.id !== id))
        setAddressAction(null)
        readAddresses()
      }, e => {
        if (e instanceof HttpError && e.message === 'ADDRESS_CHANGED') {
          refreshChangedAddress(id, 'changedDelete')
        } else {
          setAddressAction({ id, error: e instanceof HttpError && e.status === 409 ? 'linked' : 'delete' })
        }
      })
    }})
  }

  function openEditInfo() {
    setNotice('')
    const initial = {
      name_ar: user?.name_ar || '',
      name_en: user?.name_en || '',
      phone: user?.phone || '',
    }
    setOriginalInfo(initial)
    setInfoForm(initial)
    setInfoError('')
  }

  function saveInfo() {
    if (savingInfo || signedOut() || !user || !originalInfo) return
    if (!infoForm.name_ar.trim() || !infoForm.name_en.trim()) {
      setInfoError('names')
      return
    }
    // Another tab can change the profile while this draft is open.
    const changes: Partial<typeof infoForm> = {}
    for (const field of infoFields) {
      const value = infoForm[field].trim()
      if (value !== originalInfo[field].trim()) changes[field] = value
    }
    if (!Object.keys(changes).length) return closeInfo()
    const storedProfile = () => {
      try {
        const stored = JSON.parse(localStorage.getItem('user') ?? 'null') as typeof user | null
        if (stored?.id === user.id) return stored
      } catch { /* A login can stay in memory when storage is unavailable. */ }
    }
    const before = storedProfile()
    setSavingInfo(true)
    setInfoError('')
    updateProfile(changes, session).then((updatedUser) => {
      if (updatedUser.id !== undefined && updatedUser.id !== user.id) throw new Error(i18n.t('Save failed'))
      const saved = { ...user, ...changes, ...updatedUser }
      // Keep other tabs' changes to untouched fields, even after leaving Profile.
      const after = storedProfile()
      if (before && after) for (const field of infoFields) {
        if (!(field in changes) && after[field] !== before[field]) Object.assign(saved, { [field]: after[field] })
      }
      updateUser(saved)
      closeInfo()
      setNotice('info')
      setSavingInfo(false)
    }).catch((e) => {
      setInfoError(e instanceof HttpError && e.status === 422 && e.message === 'Invalid phone number format' ? 'phone' : 'failed')
      setSavingInfo(false)
    })
  }

  // The answer to a save closes the form, so later edits would be lost. Read-only fields keep their focus, unlike disabled ones.
  const addressField = (name: 'label' | 'area' | 'city' | 'block' | 'street' | 'building' | 'floor' | 'apartment') => ({
    id: `address-${name}`, name, readOnly: saving, value: addrForm[name], onValue: (value: string) => setAddrForm(form => ({ ...form, [name]: value })),
  })
  const infoField = (name: keyof typeof infoForm) => ({
    id: `info-${name}`, name, readOnly: savingInfo, value: infoForm[name], onValue: (value: string) => setInfoForm(form => ({ ...form, [name]: value })),
  })

  // The saved details can belong to a different shopper than the login. The first effect sorts that out.
  if (!user || !tokenMatches(token, user.id)) return null

  const changedAddress = !changingAddress && (addressAction?.error === 'changedDefault' || addressAction?.error === 'changedDelete') ? addressAction : null
  const addressWarning = changedAddress && !loadingAddresses && <p className="shop-error" role="alert" tabIndex={-1} ref={focusAddressError}>
    {changedAddress.error === 'changedDefault' ? i18n.t('This address changed. Review it before setting it as default.')
      : i18n.t('This address changed. Review it before deleting it.')}
  </p>

  const ordersSection = (
    <section aria-labelledby="orders-title" aria-busy={loadingOrders || loadingMore} style={{ minHeight: ordersLast ? ordersHeight : undefined }}>
      <div className="shop-section-head"><h2 id="orders-title" tabIndex={-1}>{i18n.t('My Orders')}</h2></div>
      <FormError>{error}</FormError>
      {loadingOrders ? <ul className="shop-orders" aria-hidden="true">{[1, 2].map(i => <OrderPlaceholder key={i} />)}</ul>
        : orders.length > 0 ? <ul className="shop-orders">
          {orders.map(o => {
            // A late list can still say 'placed' after we have checked this order.
            const result = o.status === 'placed' ? cancellations[o.id] : undefined
            const status = result ?? o.status
            const busy = status === 'pending' || status === 'checking'
            const retry = status === 'unknown' || status === 'checking'
            return <li key={o.id}>
              <div className="shop-order-top">
                <h3 id={`order-${o.id}`} tabIndex={-1}>{i18n.t('Order')} <bdi>#{o.id}</bdi></h3>
                <span className="shop-tag" aria-live="polite">
                  {busy ? i18n.t('Loading...') : status === 'unknown' ? i18n.t('Unknown') : customerStatusLabel(status)}
                </span>
                {o.created_at && <time dateTime={isoTime(o.created_at)}>{shopDate(o.created_at, locale)}</time>}
              </div>
              <ul className="shop-lines">
                {o.items.map(item => {
                  const variant = locale === 'ar' ? item.variant_name_ar : item.variant_name_en
                  return <li key={item.id}>
                    <span>
                      {locale === 'ar' ? item.product_name_ar : item.product_name_en}
                      {variant && <> · <bdi>{variant}</bdi></>}
                      {item.quantity > 1 && ` × ${item.quantity}`}
                    </span>
                    <bdi>{formatKWD(item.unit_price * item.quantity)}</bdi>
                  </li>
                })}
                {o.discount > 0 && <li><span>{i18n.t('Discount')}</span><bdi dir="ltr">-{formatKWD(o.discount)}</bdi></li>}
                <li><span>{i18n.t('Delivery')}</span><bdi>{formatKWD(o.shipping_fee)}</bdi></li>
              </ul>
              <p className="shop-order-total"><span>{i18n.t('Total')}</span><bdi>{formatKWD(o.total)}</bdi></p>
              <div className="shop-links">
                <Link to={`/orders/${o.id}/tracking`} className="shop-link">{i18n.t('Track order')}</Link>
                <InvoiceButtons id={o.id} />
                {(status === 'placed' || busy || retry) && (
                  <Button type="button" variant="ghost" aria-disabled={busy} onClick={() => {
                    if (busy || signedOut()) return
                    if (retry) void checkOrder(o.id)
                    else cancelOrder(o.id)
                  }}>
                    {retry ? i18n.t('Retry') : i18n.t('Cancel')}
                  </Button>
                )}
              </div>
              <FormError>{result === 'unknown' ? i18n.t('Could not check the order status. Retry to check again.')
                : result === 'placed' && i18n.t('Could not cancel this order. Try again.')}</FormError>
            </li>
          })}
          {(loadingMore || moreFailed) && <li className="shop-more">
            {moreFailed && <div>
              <FormError>{i18n.t('Failed to load orders')}</FormError>
              <Button id="orders-retry" type="button" variant="secondary" onClick={loadMoreOrders}>{i18n.t('Retry')}</Button>
            </div>}
            <ul className="shop-orders" aria-hidden="true">
              {Array.from({ length: Math.min(3, totalOrders - orders.length) }, (_, i) => <OrderPlaceholder key={i} />)}
            </ul>
          </li>}
        </ul> : !error && <div className="shop-empty">
          <strong>{i18n.t('No orders yet')}</strong>
          <p>{i18n.t('Your first order will appear here.')}</p>
          <ButtonLink to="/products">{i18n.t('Browse Products')}</ButtonLink>
        </div>}
      {orders.length < totalOrders && !moreFailed && (
        <Button type="button" variant="secondary" onClick={loadMoreOrders} disabled={loadingMore}>
          {loadingMore ? i18n.t('Loading...') : i18n.t('Load More')}
        </Button>
      )}
    </section>
  )

  return (
    <div className="shop-page">
      <Seo title={i18n.t('My Profile')} description={i18n.t('Manage your orders, addresses, and account settings')} />
      <PageHead title={i18n.t('My Profile')}
        action={<Button type="button" variant="ghost" onClick={() => { logout(); navigate('/') }}>{i18n.t('Log Out')}</Button>} />
      <p role="status" className="sr-only">{notice === 'loading' ? i18n.t('Loading...')
        : notice === 'info' ? i18n.t('Personal info saved.')
        : notice === 'address' && i18n.t('Address saved.')}</p>
      <div className={`shop-columns-2${ordersLate ? ' shop-orders-late' : ''}${ordersLast ? ` shop-orders-last${ordersTall ? ' shop-orders-tall' : ''}` : waiting && (loadingOrders || loadingMore) ? ' shop-waiting' : ''}`}>
        {!ordersLast && ordersSection}
        <div className="shop-panel">
          <section className="shop-section" aria-labelledby="info-title">
            <div className="shop-section-head">
              <h2 id="info-title" tabIndex={-1}>{i18n.t('Personal Info')}</h2>
              {confirmed && user.role !== 'owner' && !originalInfo && <Button type="button" variant="ghost" onClick={openEditInfo}>{i18n.t('Edit')}</Button>}
            </div>
            {!confirmed && !originalInfo ? (error && addressesFailed ? <>
              <FormError>{i18n.t('Failed to load data')}</FormError>
              <Button type="button" variant="ghost" onClick={retryAll}>{i18n.t('Retry')}</Button>
            </> : (
              <div className="shop-details" aria-hidden="true">
                <strong><Skeleton /></strong>
                <span><Skeleton /></span>
                {user.phone && <span><Skeleton /></span>}
              </div>
            )) : originalInfo ? (
              <form className="shop-form" onSubmit={event => { event.preventDefault(); saveInfo() }}>
                <Field {...infoField('name_ar')} label={i18n.t('Name (Arabic)')} required autoFocus />
                <Field {...infoField('name_en')} label={i18n.t('Name (English)')} required />
                <Field {...infoField('phone')} label={i18n.t('Phone')} type="tel" dir="ltr" autoComplete="tel" />
                <FormError>{infoError === 'names' ? i18n.t('Both names are required')
                  : infoError === 'phone' ? `${i18n.t('Phone')}: ${i18n.t('Check your details and try again.')}`
                  : infoError === 'failed' && i18n.t('Save failed')}</FormError>
                <div className="shop-form-actions">
                  <SubmitButton busy={savingInfo}>{savingInfo ? i18n.t('Saving...') : i18n.t('Save')}</SubmitButton>
                  <Button type="button" variant="ghost" disabled={savingInfo} onClick={closeInfo}>{i18n.t('Cancel')}</Button>
                </div>
              </form>
            ) : (
              <div className="shop-details">
                <strong>{locale === 'ar' ? user.name_ar : user.name_en}</strong>
                <span><bdi>{user.email}</bdi></span>
                {user.phone && <span><bdi dir="ltr">{user.phone}</bdi></span>}
              </div>
            )}
          </section>

          <section className="shop-section" aria-labelledby="addresses-title" aria-busy={loadingAddresses} style={{ minHeight: addressesHeight }}>
            <div className="shop-section-head">
              <h2 id="addresses-title" tabIndex={-1}>{i18n.t('Addresses')}</h2>
              {!showAddressForm && (addresses.length > 0 || addressesFailed) && <Button type="button" variant="ghost" disabled={changingAddress} onClick={openNewAddress}><ShopIcon name="plus" />{i18n.t('Add Address')}</Button>}
            </div>
            {showAddressForm ? <>
              <h3>{editingAddress ? i18n.t('Edit Address') : i18n.t('New Address')}</h3>
              <form className="shop-form shop-address-form" onSubmit={event => { event.preventDefault(); saveAddress() }}>
                {/* A saved address keeps its country, because the two forms share almost no fields. */}
                {!editingAddress && <CountrySelect id="address-country" label={i18n.t('Country')} value={addrForm.country} destinations={destinations} disabled={saving}
                  onChange={country => setAddrForm(form => ({ ...form, country, street: '', city: '', region: '', postal_code: '' }))} />}
                <Field {...addressField('label')} label={i18n.t('Address label')} half={!addrForm.country} autoFocus />
                {addrForm.country ? <AbroadAddressFields prefix="address" country={addrForm.country} form={addrForm} readOnly={saving}
                  onChange={change => setAddrForm(form => ({ ...form, ...change }))} /> : <>
                <Field {...addressField('area')} label={i18n.t('Area')} half required />
                <Field {...addressField('city')} label={i18n.t('City')} half required />
                <Field {...addressField('block')} label={i18n.t('Block')} half required />
                <Field {...addressField('street')} label={i18n.t('Street')} note={i18n.t('We use your block and street to calculate the delivery fee.')} required />
                <Field {...addressField('building')} label={i18n.t('Building')} half />
                <Field {...addressField('floor')} label={i18n.t('Floor')} half />
                <Field {...addressField('apartment')} label={i18n.t('Apartment')} half />
                </>}
                {addrError && <p className="shop-error" role="alert" tabIndex={-1} ref={focusAddressError}>
                  {addrError === 'changed' ? i18n.t('This address changed. Copy your edits, then cancel and review the saved address.')
                  : addrError === 'deleted' ? i18n.t('This address was deleted. Copy your edits before you cancel.')
                  : addrError === 'invalid' ? i18n.t('Fill in the required address fields.')
                  : i18n.t('Save failed')}
                </p>}
                <div className="shop-form-actions">
                  <SubmitButton busy={saving}>{saving ? i18n.t('Saving...') : i18n.t('Save')}</SubmitButton>
                  <Button type="button" variant="ghost" disabled={saving} onClick={closeAddress}>{i18n.t('Cancel')}</Button>
                </div>
              </form>
            </> : <>
              {changedAddress && !addresses.some(a => a.id === changedAddress.id) && addressWarning}
              {addressesFailed && <>
                <FormError>{i18n.t('Failed to load data')}</FormError>
                <Button type="button" variant="ghost" onClick={retryAddresses}>{i18n.t('Retry')}</Button>
              </>}
              {loadingAddresses ? <ul className="shop-addresses" aria-hidden="true"><li><strong><Skeleton /></strong><p><Skeleton /></p><div className="shop-link" /></li></ul>
                : addresses.length > 0 ? <ul className="shop-addresses">
                  {addresses.map(a => (
                    <li key={a.id}>
                      <div>
                        <strong>{a.label || i18n.t('Address')}</strong>
                        {!!a.is_default && <span className="shop-tag">{i18n.t('Default')}</span>}
                      </div>
                      <p>{formatAddress(a, i18n.t('Block'), i18n.t('Building'))}</p>
                      {changedAddress?.id === a.id && addressWarning}
                      <div className="shop-links">
                        {!a.is_default && <Button type="button" variant="ghost" aria-disabled={changingAddress} onClick={() => setDefaultAddress(a)}>{i18n.t('Set as default')}</Button>}
                        <Button type="button" variant="ghost" disabled={changingAddress} onClick={() => openEditAddress(a)}>{i18n.t('Edit')}</Button>
                        <Button type="button" variant="ghost" aria-disabled={changingAddress} onClick={() => removeAddress(a)}>{i18n.t('Delete')}</Button>
                      </div>
                      {!changingAddress && !changedAddress && addressAction?.id === a.id && <FormError>
                        {addressAction.error === 'default' ? i18n.t('Could not set this address as default. Try again.')
                          : addressAction.error === 'linked' ? i18n.t("You can't delete an address linked to an order.")
                          : i18n.t('Could not delete this address. Try again.')}
                      </FormError>}
                    </li>
                  ))}
                </ul> : !addressesFailed && <div className="shop-empty">
                  <strong>{i18n.t('No addresses saved')}</strong>
                  <p>{i18n.t('Save a delivery address to use at checkout.')}</p>
                  <Button type="button" variant="secondary" className="shop-button" onClick={openNewAddress}>{i18n.t('Add Address')}</Button>
                </div>}
            </>}
          </section>
        </div>
        {ordersLast && ordersSection}
      </div>
      {confirmAction && (
        <ConfirmDialog
          message={confirmAction.message}
          onConfirm={() => { if (!signedOut()) confirmAction.action(session); setConfirmAction(null) }}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  )
}

// Matches the one-column layout in pages.css.
const PHONE = '(max-width: 860px)'
const onPhone = () => matchMedia(PHONE).matches

function OrderPlaceholder() {
  return <li>
    <div className="shop-order-top"><h3><Skeleton /></h3><time><Skeleton /></time></div>
    <ul className="shop-lines">{[1, 2].map(i => <li key={i}><Skeleton /></li>)}</ul>
    <p className="shop-order-total"><Skeleton /></p>
    <div className="shop-link" />
  </li>
}
