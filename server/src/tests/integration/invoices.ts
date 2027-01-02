import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, pdfText as extract, type TestApp } from '../helpers.js'

const as = (token: string, method = 'GET') => ({ method, headers: { Authorization: `Bearer ${token}` } })

describe('order invoices', () => {
  let app: TestApp
  let customer: string
  let staff: Awaited<ReturnType<TestApp['loginAs']>>
  let denied: string
  before(async () => {
    app = await createFullTestApp()
    customer = (await app.loginAs('customer')).token
    staff = await app.loginAs('staff', ['view_orders'])
    denied = (await app.loginAs('staff', ['pack_and_book_courier'])).token
    app.db.exec(`INSERT INTO orders (id,user_id,total,shipping_fee,payment_method) VALUES (42,1,15.5,3,'cash_on_delivery');
      INSERT INTO order_items(order_id,product_id,variant_id,quantity,unit_price) VALUES (42,1,1,2,6.25)`)
  })
  after(() => app.server.close())

  it('prints the sizes purchased after the catalogue changes and shows the amount actually refunded', async () => {
    app.db.exec(`UPDATE products SET volume='30 ml' WHERE id=2`)
    const placed = await app.fetch('/api/orders', { ...as(customer, 'POST'), body: JSON.stringify({
      items: [{ product_id: 1, variant_id: 2, quantity: 1 }, { product_id: 2, quantity: 1 }],
    }) })
    const { data: { id, total } } = await placed.json() as { data: { id: number; total: number } }
    app.db.exec(`UPDATE products SET volume='60 ml' WHERE id=2;
      UPDATE product_variants SET name_en='New size' WHERE id=2;
      UPDATE orders SET payment_status='refunded' WHERE id=${id};
      INSERT INTO refund_audit(order_id,admin_id,amount,state) VALUES (${id},2,${total},'completed')`)
    const text = await extract(await app.fetch(`/api/orders/${id}/invoice?lang=en`, as(customer)))
    assert.match(text, /Large/)
    assert.match(text, /30 ml/)
    assert.ok(text.includes(`Refunded ${total.toFixed(3)} KWD`), text)
  })

  it('records a WhatsApp handoff to the delivery phone without a server message or payment change', async () => {
    app.db.exec(`INSERT INTO orders(id,user_id,total,shipping_address,guest_locale)
      VALUES (39,1,15,'{"phone":"5000 0012"}','ar')`)
    const path = '/api/admin/orders/39/invoice-whatsapp'
    assert.equal((await app.fetch(path, as(denied, 'POST'))).status, 403)
    const alerts = app.armada.alerts.length
    const response = await app.fetch(path, as(staff.token, 'POST'))
    assert.equal(response.status, 200)
    const { data } = await response.json() as { data: { phone: string; url: string; subject: string } }
    assert.equal(data.phone, '96550000012')
    assert.equal(data.subject, 'فاتورة البحر للعطور ALB-39')
    const link = new URL(data.url)
    assert.match(await extract(await app.fetch(link.pathname + link.search)), /ALB-39/)
    assert.equal(app.armada.alerts.length, alerts)
    const order = await detail(39)
    assert.equal(order.payment_status, 'pending')
    assert.deepEqual(order.history.map(e => [e.field, e.new_value, e.staff_id]), [['invoice', 'whatsapp', staff.userId]])
  })

  async function detail(id: number) {
    const response = await app.fetch(`/api/admin/orders/${id}`, as(staff.token))
    return (await response.json() as { data: { payment_status: string; history: {
      field: string; new_value: string; staff_id: number; actor: string
    }[] } }).data
  }

  it('sends localized links only to the order email and logs successful sends with their actor', async t => {
    const original = globalThis.fetch
    const emails: { to: string; from: string; subject: string; text: string }[] = []
    const oldKey = process.env.RESEND_API_KEY
    process.env.RESEND_API_KEY = 're_local_fixture'
    t.after(() => {
      if (oldKey) process.env.RESEND_API_KEY = oldKey
      else delete process.env.RESEND_API_KEY
    })
    let fail = true
    t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).startsWith(`http://localhost:${app.port}/`)) return original(input, init)
      const request = new Request(input, init)
      assert.equal(request.url, 'https://api.resend.com/emails')
      emails.push(await request.json() as typeof emails[number])
      return fail ? Response.json({ message: 'offline' }, { status: 503 }) : Response.json({ id: 'accepted' })
    })
    app.db.exec(`UPDATE users SET email='customer@example.test', locale='ar' WHERE id=1;
      INSERT INTO orders(id,user_id,total,guest_locale) VALUES (40,1,20,'en')`)
    const email = (id: number, token = staff.token) => app.fetch(`/api/admin/orders/${id}/invoice-email`, {
      ...as(token, 'POST'), body: JSON.stringify({ to: 'other@example.test' }),
    })
    assert.equal((await email(42, denied)).status, 403)
    assert.equal(emails.length, 0)
    assert.equal((await email(42)).status, 502)
    assert.equal((await detail(42)).history.length, 0)
    fail = false
    for (const id of [42, 40]) {
      assert.equal((await email(id)).status, 200)
      const message = emails.at(-1)!
      assert.equal(message.to, 'customer@example.test')
      assert.match(message.from, /@albaharperfumes\.com>$/)
      assert.match(message.subject, id === 42 ? /فاتورة/ : /invoice/i)
      const url = new URL(message.text.match(/https?:\/\/\S+/)![0])
      assert.match(await extract(await app.fetch(url.pathname + url.search)), id === 42 ? /المبلغ المستحق/ : /Amount due/)
      const { history, payment_status } = await detail(id)
      assert.equal(payment_status, 'pending')
      assert.deepEqual(history.map(e => [e.field, e.new_value, e.actor, e.staff_id]), [['invoice', 'email', 'staff', staff.userId]])
    }
  })

  it('lets only staff with view orders replace expired links for another 30 days', async t => {
    app.db.exec(`INSERT INTO orders(id,user_id,total,created_at) VALUES (41,1,12,datetime('now','-60 days'))`)
    const path = '/api/admin/orders/41/invoice-link'
    assert.equal((await app.fetch(path, as(denied, 'POST'))).status, 403)
    const issue = async () => {
      const response = await app.fetch(path, as(staff.token, 'POST'))
      assert.equal(response.status, 200)
      const url = new URL((await response.json() as { data: { url: string } }).data.url)
      return url.pathname + url.search
    }
    const link = await issue()
    assert.notEqual(link, await issue())
    assert.equal((await app.fetch(link)).status, 200)
    const now = Date.now()
    t.mock.method(Date, 'now', () => now + 30 * 86400000)
    assert.equal((await app.fetch(link)).status, 404)
  })

  it('binds a guest link to one order and extends the original deadline after delivery', async t => {
    app.db.exec('UPDATE products SET price=10 WHERE id=2')
    const checkout = await app.fetch('/api/checkout', { method: 'POST', body: JSON.stringify({
      guest_email: 'buyer@example.test', locale: 'ar', phone: '50000012', payment_method: 'cash_on_delivery',
      address: { city: 'Kuwait', area: 'Salmiya', street: '3' }, items: [{ product_id: 2, quantity: 1 }],
    }) })
    const { data: { order_id: id, sig } } = await checkout.json() as { data: { order_id: number; sig: string } }
    const confirmation = `/api/orders/${id}/invoice-link?sig=${sig}`
    assert.equal((await app.fetch(`${confirmation}x`)).status, 404)
    const response = await app.fetch(confirmation)
    assert.equal(response.status, 200)
    const { data: { url } } = await response.json() as { data: { url: string } }
    const { pathname, search } = new URL(url)
    const path = pathname + search
    assert.match(await extract(await app.fetch(path)), /مسك اختبار/)
    for (const bad of [path.replace(`/${id}/`, '/42/'), path.replace('token=', 'token=x'), `${pathname}?token=${sig}`]) {
      const denied = await app.fetch(bad)
      assert.equal(denied.status, 404)
      assert.match(await denied.text(), /contact the store|تواصل مع المتجر/i)
    }
    const now = Date.now()
    const day = 86400000
    t.mock.method(Date, 'now', () => now + 31 * day)
    assert.equal((await app.fetch(path)).status, 404)
    assert.equal((await app.fetch(confirmation)).status, 404)
    app.db.prepare(`INSERT INTO order_history(order_id,field,new_value,actor,created_at)
      VALUES (?,'fulfilment','delivered','armada',datetime('now','+2 days'))`).run(id)
    assert.equal((await app.fetch(path)).status, 200)
    t.mock.restoreAll()
    t.mock.method(Date, 'now', () => now + 32 * day + 1000)
    const expired = await app.fetch(path)
    assert.equal(expired.status, 404)
    assert.match(await expired.text(), /تواصل مع المتجر/)
  })

  it('keeps the sale and code at purchase and subtracts only completed refunds', async () => {
    app.db.exec(`UPDATE products SET price=1800 WHERE id=2;
      UPDATE coupons SET applies_to_sale_items=1 WHERE id=1;
      INSERT INTO sales(name,type,value,starts_at) VALUES ('Winter','fixed',300,'2020-01-01T00:00:00.000Z');
      INSERT INTO sale_targets(sale_id,product_id) VALUES (last_insert_rowid(),2)`)
    const placed = await app.fetch('/api/orders', { ...as(customer, 'POST'), body: JSON.stringify({
      items: [{ product_id: 2, quantity: 1 }], coupon_code: 'PERCENT10',
    }) })
    const { data: { id } } = await placed.json() as { data: { id: number } }
    app.db.exec(`UPDATE products SET price=900 WHERE id=2;
      UPDATE sales SET active=0;
      UPDATE coupons SET code='CHANGED' WHERE id=1;
      UPDATE orders SET payment_status='paid' WHERE id=${id};
      INSERT INTO refund_audit(order_id,admin_id,amount,state) VALUES (${id},2,50.125,'completed'),(${id},2,2,'pending'),(${id},2,5,'rejected')`)
    const text = await extract(await app.fetch(`/api/orders/${id}/invoice?lang=en`, as(customer)))
    for (const label of ['Sale', '1800.000', '1500.000', 'PERCENT10', '-150.000', '1350.000',
      'Refund -50.125', 'Refund pending 2.000', 'Paid 1299.875']) assert.ok(text.includes(label), text)
    assert.doesNotMatch(text, /CHANGED|5\.000 KWD/)
  })

  it('extracts Arabic product, size and payment text in logical reading order', async () => {
    const text = await extract(await app.fetch('/api/admin/orders/42/invoice?lang=ar', as(staff.token)))
    for (const label of ['عود اختبار', 'حجم صغير', 'المبلغ المستحق', 'الدفع عند الاستلام', 'ALB-42', '15.500', 'على طريقة أخرى']) {
      assert.ok(text.includes(label), text)
    }
  })

  it('prints purchase prices and current return terms without collecting cash', async () => {
    const owner = await app.loginAs('owner')
    const update = await app.fetch('/api/admin/settings', { ...as(owner.token, 'PATCH'), body: JSON.stringify({ returnDays: 21 }) })
    assert.equal(update.status, 200)
    const text = await extract(await app.fetch('/api/orders/42/invoice?lang=en', as(customer)))
    for (const label of ['ALB-42', 'Test Oud', 'Small', '6.250', '12.500', 'Delivery', '3.000', '15.500',
      'Amount due 15.500 KWD', 'Cash on delivery', '21 days', 'original payment method', 'AlBahar Perfumes', 'Al-Mubarakiya']) assert.ok(text.includes(label), text)
    const order = await app.fetch('/api/orders/42', as(customer))
    assert.equal((await order.json() as { data: { payment_status: string } }).data.payment_status, 'pending')
  })

  it('shows zero due after cancellation of an unpaid cash order in both languages', async () => {
    app.db.exec(`INSERT INTO orders(id,user_id,total,shipping_fee,payment_method,status)
      VALUES (38,1,15.5,3,'cash_on_delivery','confirmed');
      INSERT INTO order_items(order_id,product_id,variant_id,quantity,unit_price) VALUES (38,1,1,2,6.25)`)
    const owner = await app.loginAs('owner')
    const cancelled = await app.fetch('/api/admin/orders/38/status', {
      ...as(owner.token, 'PATCH'), body: JSON.stringify({ status: 'cancelled' }),
    })
    assert.equal(cancelled.status, 200)
    const invoice = (lang: string) => app.fetch(`/api/orders/38/invoice?lang=${lang}`, as(customer)).then(extract)
    const en = await invoice('en')
    const ar = await invoice('ar')
    assert.match(ar, /المبلغ المستحق 0\.000 KWD/)
    assert.match(ar, /تم إلغاء الطلب/)
    assert.match(en, /Amount due 0\.000 KWD/)
    assert.match(en, /Order cancelled/)
    assert.match(en, /Total 15\.500 KWD/)
    assert.equal((await detail(38)).payment_status, 'pending')
  })

  it('shows zero due in both languages when the whole order came back without cash collection', async () => {
    app.db.exec(`INSERT INTO orders(id,user_id,total,shipping_fee,payment_method,status,payment_status)
      VALUES (37,1,12,2,'cash_on_delivery','returned','pending');
      INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES (37,2,1,10)`)
    const en = await extract(await app.fetch('/api/orders/37/invoice?lang=en', as(customer)))
    const ar = await extract(await app.fetch('/api/admin/orders/37/invoice?lang=ar', as(staff.token)))
    assert.match(en, /Amount due 0\.000 KWD/)
    assert.match(ar, /المبلغ المستحق 0\.000 KWD/)
    assert.match(en, /Order returned in full/)
    assert.match(ar, /تم إرجاع الطلب بالكامل/)
    assert.match(en, /1 × 10\.000 KWD Delivery 2\.000 KWD Total 12\.000 KWD/)
    assert.equal((await detail(37)).payment_status, 'pending')
  })

  it('only lets the purchasing customer and staff with view orders download the PDF', async () => {
    const url = '/api/orders/42/invoice?lang=en'
    const admin = '/api/admin/orders/42/invoice?lang=en'
    const signup = await app.fetch('/api/auth/signup', { method: 'POST', body: JSON.stringify({
      email: 'other@example.test', password: 'password123', name_en: 'Other', name_ar: 'آخر', phone: '50000002',
    }) })
    const { data } = await signup.json() as { data: { token: string } }
    assert.equal((await app.fetch(url, as(data.token))).status, 404)
    assert.equal((await app.fetch(url)).status, 401)
    assert.equal((await app.fetch(admin, as(denied))).status, 403)
    for (const response of [await app.fetch(url, as(customer)), await app.fetch(admin, as(staff.token))]) {
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), 'application/pdf')
      assert.match(response.headers.get('content-disposition')!, /attachment;.*ALB-42.pdf/)
      assert.match(response.headers.get('cache-control')!, /no-store/)
      assert.equal((await response.text()).slice(0, 5), '%PDF-')
    }
  })
})
