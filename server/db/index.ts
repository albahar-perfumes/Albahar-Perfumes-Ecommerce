import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PERMISSIONS } from '../lib/permissions.js'
import { seedSettings } from '../lib/settings.js'
import { countryCodes, type Destination } from '../lib/destinations.js'
import { policyKey } from '../lib/policies.js'
import { priceView } from '../lib/pricing.js'
import { wishlistSchema } from './wishlist.js'
import { firstPolicies } from './first-policies.js'
import { ensurePerfumeOilsCatalogue, restoreMuskOilsFromPerfumeOils, simplifyIncenseCatalogue } from './variant-policy.js'
const __dirname = dirname(fileURLToPath(import.meta.url))

const DB_PATH = process.env.DATABASE_PATH
  ? resolve(process.env.DATABASE_PATH)
  : resolve(__dirname, '..', '..', 'data', 'store.db')

let db: Database.Database | undefined

export function getDb(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.pragma('busy_timeout = 5000')
  }
  return db
}

const MIGRATIONS: Array<{ name: string; rebuildsParent?: boolean; run: (db: Database.Database) => void }> = [
  {
    name: '2025-01-01-add-failed-attempts',
    run(db) {
      for (const sql of [
        'ALTER TABLE users ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE users ADD COLUMN locked_until TEXT',
        'ALTER TABLE orders ADD COLUMN address_id INTEGER REFERENCES addresses(id)',
        'ALTER TABLE orders ADD COLUMN shipping_address TEXT',
      ]) {
        try { db.exec(sql) } catch (e: any) {
          if (!e.message?.includes('duplicate column name')) throw e
        }
      }
    },
  },
  {
    name: '2025-01-02-add-upi-columns',
    run(db) {
      for (const sql of [
        'ALTER TABLE orders ADD COLUMN upi_payment_id TEXT',
        'ALTER TABLE orders ADD COLUMN upi_session_id TEXT',
        'ALTER TABLE orders ADD COLUMN upi_status TEXT',
        'ALTER TABLE products ADD COLUMN wholesale_price INTEGER',
        'ALTER TABLE users ADD COLUMN is_wholesale INTEGER NOT NULL DEFAULT 0',
        "ALTER TABLE orders ADD COLUMN payment_terms TEXT CHECK (payment_terms IS NULL OR payment_terms IN ('net30', 'net60'))",
        "ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'overdue'))",
      ]) {
        try { db.exec(sql) } catch (e: any) {
          if (!e.message?.includes('duplicate column name')) throw e
        }
      }
    },
  },
  {
    name: '2025-01-03-add-upi-tracking',
    run(db) {
      for (const sql of [
        'ALTER TABLE orders ADD COLUMN upi_track_id TEXT',
        'ALTER TABLE orders ADD COLUMN upi_result TEXT',
        'ALTER TABLE orders ADD COLUMN upi_refund_order_id TEXT',
      ]) {
        try { db.exec(sql) } catch (e: any) {
          if (!e.message?.includes('duplicate column name')) throw e
        }
      }
    },
  },
  {
    name: '2025-01-04-add-origin',
    run(db) {
      try { db.exec('ALTER TABLE products ADD COLUMN origin TEXT') } catch (e: any) {
        if (!e.message?.includes('duplicate column name')) throw e
      }
    },
  },
  {
    name: '2025-01-06-add-user-locale',
    run(db) {
      try { db.exec("ALTER TABLE users ADD COLUMN locale TEXT NOT NULL DEFAULT 'ar'") } catch (e: any) {
        if (!e.message?.includes('duplicate column name')) throw e
      }
    },
  },
  {
    name: '2025-01-07-add-instagram-posts',
    run(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS instagram_posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_url TEXT NOT NULL UNIQUE,
        thumbnail_url TEXT,
        caption TEXT,
        permalink TEXT,
        display_order INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      )`)
    },
  },
  {
    name: '2026-07-15-add-webhook-errors',
    run(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS webhook_errors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER,
        track_id TEXT,
        message TEXT NOT NULL,
        details TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      )`)
    },
  },
  {
    name: '2026-07-15-add-floor-apartment',
    run(db) {
      for (const sql of [
        'ALTER TABLE addresses ADD COLUMN floor TEXT',
        'ALTER TABLE addresses ADD COLUMN apartment TEXT',
      ]) {
        try { db.exec(sql) } catch (e: any) {
          if (!e.message?.includes('duplicate column name')) throw e
        }
      }
    },
  },
  {
    name: '2025-01-05-add-slug',
    run(db) {
      try {
        db.exec('ALTER TABLE products ADD COLUMN slug TEXT')
        const rows = db.prepare('SELECT id, name_en FROM products').all() as { id: number; name_en: string }[]
        const update = db.prepare("UPDATE products SET slug = ? WHERE id = ?")
        const slugs = new Set<string>()
        for (const row of rows) {
          let slug = row.name_en
            .toLowerCase()
            .replace(/[-–—|/\\]/g, ' ')
            .replace(/[^a-z0-9\s]/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '')
          if (slugs.has(slug)) slug += '-' + row.id
          slugs.add(slug)
          update.run(slug, row.id)
        }
      } catch (e: any) {
        if (!e.message?.includes('duplicate column name')) throw e
      }
    },
  },
  {
    name: '2025-01-08-add-delivery',
    run(db) {
      for (const sql of [
        'ALTER TABLE orders ADD COLUMN delivery_id TEXT',
        'ALTER TABLE orders ADD COLUMN delivery_status TEXT',
        'ALTER TABLE orders ADD COLUMN delivery_tracking_url TEXT',
        'ALTER TABLE orders ADD COLUMN delivery_branch TEXT',
        'ALTER TABLE orders ADD COLUMN delivery_fee REAL',
        'ALTER TABLE addresses ADD COLUMN block TEXT',
        'ALTER TABLE addresses ADD COLUMN building TEXT',
      ]) {
        try { db.exec(sql) } catch (e: any) {
          if (!e.message?.includes('duplicate column name')) throw e
        }
      }
    },
  },
  {
    name: '2025-01-09-fix-address-fk',
    rebuildsParent: true,
    run(db) {
      db.exec('DROP TABLE IF EXISTS orders_new')
      db.exec(`CREATE TABLE IF NOT EXISTS orders_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER REFERENCES users(id),
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
          total INTEGER NOT NULL,
          discount INTEGER NOT NULL DEFAULT 0,
          coupon_id INTEGER REFERENCES coupons(id),
          shipping_fee INTEGER NOT NULL DEFAULT 0,
          address_id INTEGER REFERENCES addresses(id) ON DELETE SET NULL,
          shipping_address TEXT,
          notes TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          upi_payment_id TEXT,
          upi_session_id TEXT,
          upi_status TEXT,
          payment_terms TEXT CHECK (payment_terms IS NULL OR payment_terms IN ('net30', 'net60')),
          payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'overdue')),
          upi_track_id TEXT,
          upi_result TEXT,
          upi_refund_order_id TEXT,
          delivery_id TEXT,
          delivery_status TEXT,
          delivery_tracking_url TEXT,
          delivery_branch TEXT,
          delivery_fee REAL
      )`)
      db.exec("UPDATE orders SET payment_status = 'unpaid' WHERE payment_status IS NULL")
      const columns = (db.pragma('table_info(orders_new)') as { name: string }[]).map(column => column.name).join(', ')
      db.exec(`INSERT INTO orders_new (${columns}) SELECT ${columns} FROM orders`)
      db.exec('DROP TABLE orders')
      db.exec('ALTER TABLE orders_new RENAME TO orders')
    },
  },
  {
    name: '2026-07-13-add-address-coords',
    run(db) {
      for (const sql of [
        'ALTER TABLE addresses ADD COLUMN latitude REAL',
        'ALTER TABLE addresses ADD COLUMN longitude REAL',
      ]) {
        try { db.exec(sql) } catch (e: any) {
          if (!e.message?.includes('duplicate column name')) throw e
        }
      }
    },
  },
  {
    name: '2026-07-24-add-product-meta-and-blog',
    run(db) {
      for (const sql of [
        'ALTER TABLE products ADD COLUMN meta_title_ar TEXT',
        'ALTER TABLE products ADD COLUMN meta_title_en TEXT',
        'ALTER TABLE products ADD COLUMN meta_description_ar TEXT',
        'ALTER TABLE products ADD COLUMN meta_description_en TEXT',
      ]) {
        try { db.exec(sql) } catch (e: any) {
          if (!e.message?.includes('duplicate column name')) throw e
        }
      }
      db.exec(`CREATE TABLE IF NOT EXISTS blog_posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title_ar TEXT NOT NULL,
        title_en TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        excerpt_ar TEXT,
        excerpt_en TEXT,
        body_ar TEXT NOT NULL,
        body_en TEXT NOT NULL,
        image_url TEXT,
        meta_title_ar TEXT,
        meta_title_en TEXT,
        meta_description_ar TEXT,
        meta_description_en TEXT,
        published INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )`)
    },
  },
  {
    name: '2026-08-07-add-session-version',
    run(db) {
      try { db.exec('ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1') } catch (e: any) {
        if (!e.message?.includes('duplicate column name')) throw e
      }
    },
  },
  {
    name: '2026-08-07-add-audit-tables',
    run(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS admin_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        admin_id INTEGER NOT NULL REFERENCES users(id),
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id INTEGER NOT NULL,
        details TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      )`)
      db.exec(`CREATE TABLE IF NOT EXISTS refund_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id),
        admin_id INTEGER NOT NULL REFERENCES users(id),
        amount INTEGER NOT NULL,
        gateway_response TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      )`)
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_admin_audit_admin_id ON admin_audit(admin_id)') } catch {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit(target_type, target_id)') } catch {}
    },
  },
  {
    name: '2026-08-07-add-reset-tokens',
    run(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id),
        token TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      )`)
    },
  },
  {
    // Data migration: converge existing databases with the perfume-oils
    // catalogue (category, base volume, ml-size variants). Fresh (empty)
    // databases are handled by seedDatabase() instead, which runs after
    // initializeDb(). The rules live in variant-policy.ts.
    name: '2026-09-04-oil-variants',
    run(db) {
      ensurePerfumeOilsCatalogue(db)
    },
  },
  {
    // Correction for the 2026-09-04 convergence: the ml ladder briefly landed
    // on the musk line and the perfume-oils slug was taken from the real
    // Fragrance Oils category. Restore musk-oils (single 12ml bottle) and
    // hand the perfume-oils slug + ladder to the Fragrance Oils products.
    name: '2026-09-05-restore-musk-and-perfume-oils',
    run(db) {
      restoreMuskOilsFromPerfumeOils(db)
      ensurePerfumeOilsCatalogue(db)
    },
  },
  {
    // Incense is sold as single 12gm items: drop every piece-count ladder in
    // the incense category (order-referenced variants survive) and normalize
    // volumes to '12gm'. Price-preserving — see simplifyIncenseCatalogue.
    name: '2026-09-14-simplify-incense',
    run(db) {
      simplifyIncenseCatalogue(db)
    },
  },
  {
    // The 2026-09-05 correction deleted the empty perfume-oils category,
    // which broke the storefront nav link. Keep the category in place
    // (it awaits the real Fragrance Oils products) — see variant-policy.ts.
    name: '2026-09-15-restore-perfume-oils-category',
    run(db) {
      ensurePerfumeOilsCatalogue(db)
    },
  },
  {
    name: '2026-12-16-delivery-retry-attempt',
    run(db) {
      db.exec('ALTER TABLE orders ADD COLUMN delivery_retry_attempt INTEGER NOT NULL DEFAULT 0')
    },
  },
  {
    name: '2026-12-17-payment-reference',
    run(db) {
      db.exec('ALTER TABLE orders ADD COLUMN upi_reference TEXT')
    },
  },
  {
    name: '2026-12-17-owner-and-staff',
    rebuildsParent: true,
    run(db) {
      const email = process.env.ADMIN_EMAIL?.trim() || null
      const owner = db.prepare("SELECT id FROM users WHERE role='admin' AND email = ?").get(email) as { id: number } | undefined
      if (!owner && db.prepare("SELECT 1 FROM users WHERE role='admin'").get()) {
        throw new Error('ADMIN_EMAIL must match an existing admin before migrating accounts')
      }
      db.exec(`CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name_ar TEXT NOT NULL,
        name_en TEXT NOT NULL,
        phone TEXT,
        role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'staff', 'owner')),
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        session_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now')),
        is_wholesale INTEGER NOT NULL DEFAULT 0,
        locale TEXT NOT NULL DEFAULT 'ar'
      )`)
      db.prepare(`INSERT INTO users_new
        SELECT id, email, password_hash, name_ar, name_en, phone,
          CASE WHEN id = ? THEN 'owner' WHEN role = 'admin' THEN 'staff' ELSE role END,
          failed_attempts, locked_until, session_version, created_at, is_wholesale, locale FROM users`)
        .run(owner?.id ?? null)
      db.exec(`UPDATE sqlite_sequence SET seq = max(seq, (SELECT seq FROM sqlite_sequence WHERE name='users'))
          WHERE name='users_new' AND EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='users');
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
        CREATE UNIQUE INDEX one_owner ON users(role) WHERE role='owner';
        CREATE TRIGGER keep_owner BEFORE DELETE ON users WHEN OLD.role='owner'
          BEGIN SELECT RAISE(ABORT, 'Cannot remove the owner'); END;
        CREATE TRIGGER keep_owner_role BEFORE UPDATE OF role ON users WHEN OLD.role='owner' AND NEW.role!='owner'
          BEGIN SELECT RAISE(ABORT, 'Cannot demote the owner'); END;
        CREATE TABLE staff_permissions (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          permission TEXT NOT NULL,
          PRIMARY KEY (user_id, permission)
        )`)
      const grant = db.prepare("INSERT INTO staff_permissions SELECT id, ? FROM users WHERE role='staff'")
      for (const permission of PERMISSIONS) grant.run(permission)
    },
  },
  {
    name: '2026-12-17-staff-access',
    run(db) {
      db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled = 0 OR (disabled = 1 AND role = \'staff\'))')
    },
  },
  {
    name: '2026-12-17-store-settings',
    run(db) {
      db.exec('CREATE TABLE store_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
      seedSettings(db)
    },
  },
  {
    name: '2026-12-17-order-history',
    rebuildsParent: true,
    run(db) {
      db.exec(`CREATE TABLE orders_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('placed','confirmed','packed','dispatched','delivered','delivery_failed','cancelled','returned')),
        total INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, coupon_id INTEGER REFERENCES coupons(id),
        shipping_fee INTEGER NOT NULL DEFAULT 0, address_id INTEGER REFERENCES addresses(id) ON DELETE SET NULL,
        shipping_address TEXT, notes TEXT, created_at TEXT DEFAULT (datetime('now')),
        upi_payment_id TEXT, upi_session_id TEXT, upi_status TEXT,
        payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','paid','refunded')),
        upi_track_id TEXT, upi_result TEXT, upi_refund_order_id TEXT,
        delivery_id TEXT, delivery_status TEXT, delivery_tracking_url TEXT, delivery_branch TEXT,
        delivery_fee REAL, delivery_retry_attempt INTEGER NOT NULL DEFAULT 0, upi_reference TEXT
      );
      INSERT INTO orders_new SELECT id, user_id,
        CASE status WHEN 'pending' THEN 'placed' WHEN 'processing' THEN 'packed' WHEN 'shipped' THEN 'dispatched'
          WHEN 'expired' THEN 'cancelled' ELSE status END,
        total, discount, coupon_id, shipping_fee, address_id, shipping_address, notes, created_at,
        upi_payment_id, upi_session_id, upi_status, CASE WHEN upi_status='paid' THEN 'paid' ELSE 'pending' END,
        upi_track_id, upi_result, upi_refund_order_id, delivery_id, delivery_status, delivery_tracking_url,
        delivery_branch, delivery_fee, delivery_retry_attempt, upi_reference FROM orders;
      UPDATE sqlite_sequence SET seq=max(seq, (SELECT seq FROM sqlite_sequence WHERE name='orders'))
        WHERE name='orders_new' AND EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='orders');
      CREATE TABLE order_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        field TEXT NOT NULL CHECK (field IN ('fulfilment','payment','settlement')),
        old_value TEXT, new_value TEXT NOT NULL, actor TEXT NOT NULL, staff_id INTEGER REFERENCES users(id),
        note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_order_history ON order_history(order_id,id);
      INSERT INTO order_history (order_id,field,old_value,new_value,actor,note)
        SELECT o.id,'fulfilment',o.status,n.status,'system','migration' FROM orders o JOIN orders_new n USING(id);
      INSERT INTO order_history (order_id,field,old_value,new_value,actor,note)
        SELECT o.id,'payment',o.payment_status,n.payment_status,'system','migration' FROM orders o JOIN orders_new n USING(id);
      DROP TABLE orders;
      ALTER TABLE orders_new RENAME TO orders;
      CREATE INDEX idx_orders_user_id ON orders(user_id);`)
    },
  },
  {
    name: '2026-12-17-courier-progress',
    run(db) {
      db.exec('ALTER TABLE orders ADD COLUMN delivery_progress INTEGER NOT NULL DEFAULT -1')
    },
  },
  {
    name: '2026-12-17-staff-booking',
    run(db) {
      db.exec(`ALTER TABLE orders ADD COLUMN booking_staff_id INTEGER REFERENCES users(id);
        ALTER TABLE orders ADD COLUMN booking_reference TEXT`)
    },
  },
  {
    name: '2026-12-17-cash-orders',
    run(db) {
      db.exec(`ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'online'
        CHECK (payment_method IN ('online','cash_on_delivery'))`)
    },
  },
  {
    name: '2026-12-17-delivery-refusals',
    run(db) {
      db.exec(`ALTER TABLE orders ADD COLUMN booking_phone TEXT;
      CREATE TABLE delivery_refusals (
        order_id INTEGER NOT NULL REFERENCES orders(id), failure_id INTEGER NOT NULL,
        phone TEXT NOT NULL, cleared INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(order_id, failure_id)
      );
      CREATE INDEX active_refusals ON delivery_refusals(phone) WHERE cleared=0`)
    },
  },
  {
    name: '2026-12-17-returns',
    run(db) {
      db.exec(`CREATE TABLE return_items (
        history_id INTEGER NOT NULL REFERENCES order_history(id),
        item_id INTEGER NOT NULL REFERENCES order_items(id), quantity INTEGER NOT NULL CHECK(quantity > 0),
        PRIMARY KEY(history_id, item_id)
      );
      CREATE INDEX returns_by_item ON return_items(item_id)`)
    },
  },
  {
    name: '2026-12-17-refund-records',
    run(db) {
      db.exec(`ALTER TABLE refund_audit ADD COLUMN history_id INTEGER REFERENCES order_history(id);
        ALTER TABLE refund_audit ADD COLUMN method TEXT NOT NULL DEFAULT 'original_card'
          CHECK(method IN ('cash','bank_transfer','original_card','other'));
        ALTER TABLE refund_audit ADD COLUMN state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','completed','rejected'));
        ALTER TABLE refund_audit ADD COLUMN provider_reference TEXT;
        CREATE UNIQUE INDEX refund_reference ON refund_audit(order_id,provider_reference);
        CREATE UNIQUE INDEX refund_event ON refund_audit(history_id);
        CREATE INDEX refunds_by_order ON refund_audit(order_id);
        UPDATE orders SET payment_status='paid' WHERE upi_status='refund_pending' AND payment_status='pending';
        UPDATE order_history SET new_value='paid' WHERE field='payment' AND note='migration' AND new_value='pending'
          AND order_id IN (SELECT id FROM orders WHERE upi_status='refund_pending')`)
      const legacy = db.prepare(`SELECT id, order_id, admin_id, created_at, CASE WHEN json_valid(gateway_response) THEN
        coalesce(json_extract(gateway_response,'$.orderId'),json_extract(gateway_response,'$.refundOrderId')) END AS reference
        FROM refund_audit ORDER BY id`).all() as { id: number; order_id: number; admin_id: number; created_at: string; reference: string | null }[]
      const insert = db.prepare(`INSERT INTO order_history(order_id,field,new_value,actor,staff_id,note,created_at)
        VALUES (?,'payment','refund_pending','staff',?,'uPayments',coalesce(?,datetime('now')))`)
      const link = db.prepare('UPDATE refund_audit SET history_id=?, provider_reference=? WHERE id=?')
      for (const row of legacy) {
        const event = insert.run(row.order_id, row.admin_id, row.created_at)
        link.run(event.lastInsertRowid, row.reference, row.id)
      }
    },
  },
  {
    name: '2026-12-17-cash-settlements',
    run(db) {
      db.exec(`ALTER TABLE orders ADD COLUMN settlement_received_on TEXT
        CHECK (settlement_received_on IS NULL OR payment_method='cash_on_delivery');
        ALTER TABLE orders ADD COLUMN settlement_status TEXT GENERATED ALWAYS AS (
          CASE WHEN payment_method='cash_on_delivery' THEN
            CASE WHEN settlement_received_on IS NULL THEN 'pending' ELSE 'received' END
          END) VIRTUAL;
        INSERT INTO order_history(order_id,field,new_value,actor,note)
          SELECT id,'settlement','pending','system','migration' FROM orders WHERE payment_method='cash_on_delivery'`)
    },
  },
  {
    name: '2026-12-17-order-invoices',
    rebuildsParent: true,
    run(db) {
      db.exec(`ALTER TABLE order_items ADD COLUMN list_price REAL;
        ALTER TABLE order_items ADD COLUMN size_ar TEXT;
        ALTER TABLE order_items ADD COLUMN size_en TEXT;
        UPDATE order_items SET (size_ar, size_en)=(SELECT coalesce(v.name_ar,p.volume,''),coalesce(v.name_en,p.volume,'')
          FROM products p LEFT JOIN product_variants v ON v.id=order_items.variant_id WHERE p.id=order_items.product_id);
        ALTER TABLE orders ADD COLUMN discount_code TEXT;
        ALTER TABLE orders ADD COLUMN guest_locale TEXT CHECK (guest_locale IN ('ar','en'));
        UPDATE orders SET guest_locale=(SELECT CASE WHEN locale='ar' THEN 'ar' ELSE 'en' END FROM users WHERE id=user_id)
          WHERE user_id IN (SELECT id FROM users WHERE password_hash='');
        UPDATE orders SET discount_code=(SELECT code FROM coupons WHERE id=coupon_id) WHERE coupon_id IS NOT NULL;
        CREATE TABLE history_with_invoices (
          id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          field TEXT NOT NULL CHECK (field IN ('fulfilment','payment','settlement','invoice')),
          old_value TEXT, new_value TEXT NOT NULL, actor TEXT NOT NULL, staff_id INTEGER REFERENCES users(id),
          note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO history_with_invoices SELECT * FROM order_history;
        DROP TABLE order_history;
        ALTER TABLE history_with_invoices RENAME TO order_history;
        CREATE INDEX idx_order_history ON order_history(order_id,id)`)
    },
  },
  {
    name: '2026-12-18-sales',
    run(db) {
      db.exec(`ALTER TABLE product_variants ADD COLUMN wholesale_price REAL;
        CREATE TABLE sales (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('percentage','fixed')),
        value REAL NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT, active INTEGER NOT NULL DEFAULT 1,
        created_by INTEGER REFERENCES users(id));
        CREATE TABLE sale_targets (
          sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
          product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
          variant_id INTEGER REFERENCES product_variants(id) ON DELETE CASCADE, migrated_value REAL);
        CREATE INDEX idx_sale_targets ON sale_targets(product_id,sale_id);
        ${priceView}`)
      // Sizes with their own price were never discounted, so the sale covers only what sold at the product's price.
      const legacy = db.prepare(`SELECT p.id, p.compare_at_price AS retail, p.price AS offer, count(v.price) AS own
        FROM products p LEFT JOIN product_variants v ON v.product_id=p.id WHERE p.compare_at_price>p.price
        GROUP BY p.id HAVING own=0 OR own<count(v.id)`).all() as { id: number; retail: number; offer: number; own: number }[]
      if (legacy.length) {
        const rate = 100 * (1 - legacy[0].offer / legacy[0].retail)
        const percentage = Number(rate.toFixed(9))
        // SQLite must do this sum as the prices view does, or a price can move by one fil.
        const exact = db.prepare('SELECT round(round(?*1000)*?/100) = round(?*1000)-round(?*1000)').pluck()
        const uniform = legacy.every(p => !p.own && exact.get(p.retail, percentage, p.retail, p.offer))
        const id = db.prepare(`INSERT INTO sales(name,type,value,starts_at) VALUES ('Migrated sale',?,?,?)`)
          .run(uniform ? 'percentage' : 'fixed', uniform ? percentage : legacy[0].retail - legacy[0].offer, new Date().toISOString()).lastInsertRowid
        for (const p of legacy) {
          db.prepare('UPDATE products SET price=? WHERE id=?').run(p.retail, p.id)
          db.prepare(`INSERT INTO sale_targets(sale_id,product_id,variant_id,migrated_value)
            SELECT ?,p.id,CASE WHEN ?=0 THEN v.id END,? FROM products p LEFT JOIN product_variants v ON v.product_id=p.id AND v.price IS NULL AND ?=0 WHERE p.id=?`)
            .run(id, Number(uniform), uniform ? null : p.retail - p.offer, Number(uniform), p.id)
        }
      }
      db.exec('ALTER TABLE products DROP COLUMN compare_at_price')
    },
  },
  {
    name: '2026-12-18-discount-codes',
    run(db) {
      db.exec(`ALTER TABLE coupons ADD COLUMN starts_at TEXT;
        ALTER TABLE coupons ADD COLUMN per_customer_limit INTEGER;
        ALTER TABLE coupons ADD COLUMN applies_to_sale_items INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE redemptions (
          order_id INTEGER PRIMARY KEY REFERENCES orders(id), coupon_id INTEGER NOT NULL REFERENCES coupons(id),
          phone TEXT NOT NULL, subtotal REAL NOT NULL, discount REAL NOT NULL,
          redeemed_at TEXT NOT NULL DEFAULT (datetime('now')), voided_at TEXT);
        CREATE INDEX active_redemptions ON redemptions(coupon_id,phone) WHERE voided_at IS NULL`)
    },
  },
  {
    name: '2026-12-18-partners',
    run(db) {
      db.exec(`CREATE TABLE partners (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
        ALTER TABLE coupons ADD COLUMN partner_id INTEGER REFERENCES partners(id);
        ALTER TABLE redemptions ADD COLUMN partner_id INTEGER REFERENCES partners(id);
        CREATE INDEX partner_sales ON redemptions(redeemed_at,partner_id) WHERE voided_at IS NULL`)
    },
  },
  {
    name: '2026-12-18-order-source',
    run(db) {
      db.exec(`ALTER TABLE orders ADD COLUMN utm_source TEXT;
        ALTER TABLE orders ADD COLUMN utm_medium TEXT;
        ALTER TABLE orders ADD COLUMN utm_campaign TEXT;
        CREATE INDEX order_source_dates ON orders(created_at) WHERE status <> 'cancelled'`)
    },
  },
  {
    name: '2026-12-21-homepage',
    run(db) {
      seedSettings(db)
      db.exec(`CREATE TABLE pages (
        slug TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0,
        published TEXT, published_by INTEGER REFERENCES users(id), published_at TEXT,
        draft TEXT, updated_by INTEGER REFERENCES users(id), updated_at TEXT,
        previous TEXT
      );
      INSERT INTO pages (slug) VALUES ('home');
      CREATE TABLE homepage_media (
        url TEXT PRIMARY KEY, width INTEGER NOT NULL, height INTEGER NOT NULL,
        bytes BLOB NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch())
      )`)
    },
  },
  {
    name: '2026-12-22-review-approval',
    run(db) {
      // Only reviews already public at migration time bypass moderation.
      db.exec(`ALTER TABLE reviews ADD COLUMN approved INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0, 1));
        UPDATE reviews SET approved = 1;
        CREATE VIEW review_totals AS
          SELECT product_id, ROUND(AVG(rating), 1) AS rating_average, COUNT(*) AS review_count
          FROM reviews WHERE approved = 1 GROUP BY product_id`)
    },
  },
  {
    name: '2026-12-22-product-details',
    run(db) {
      db.exec(`ALTER TABLE products ADD COLUMN details TEXT NOT NULL DEFAULT '{}'`)
      seedSettings(db)
    },
  },
  {
    name: '2026-12-22-details-version',
    run(db) {
      if (!db.prepare("SELECT 1 FROM pragma_table_info('products') WHERE name = 'details_version'").get()) {
        db.exec('ALTER TABLE products ADD COLUMN details_version INTEGER NOT NULL DEFAULT 0')
      }
    },
  },
  { name: '2026-12-23-popular-searches', run: seedSettings },
  {
    name: '2026-12-23-buy-now',
    run(db) {
      db.exec(`ALTER TABLE orders ADD COLUMN buy_now INTEGER NOT NULL DEFAULT 0 CHECK (buy_now IN (0,1));
        CREATE TABLE direct_cash_attempts (
          attempt TEXT PRIMARY KEY, request_key TEXT,
          order_id INTEGER UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
          CHECK ((order_id IS NULL) = (request_key IS NULL))
        )`)
    },
  },
  {
    name: '2026-12-24-product-documents',
    run(db) {
      db.exec(`CREATE TABLE product_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT, public_id TEXT NOT NULL UNIQUE,
        title_ar TEXT NOT NULL, title_en TEXT NOT NULL,
        file_key TEXT NOT NULL UNIQUE, size INTEGER NOT NULL,
        published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
        created_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE product_document_links (
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        document_id INTEGER NOT NULL REFERENCES product_documents(id) ON DELETE CASCADE,
        position INTEGER NOT NULL, PRIMARY KEY (product_id, document_id)
      );
      CREATE INDEX products_by_document ON product_document_links(document_id)`)
    },
  },
  {
    name: '2026-12-25-campaign-pages',
    run(db) {
      db.exec(`ALTER TABLE pages ADD COLUMN kind TEXT NOT NULL DEFAULT 'campaign' CHECK (kind IN ('home', 'campaign', 'policy'));
        ALTER TABLE pages ADD COLUMN search TEXT;
        UPDATE pages SET kind='home' WHERE slug='home'`)
    },
  },
  {
    name: '2026-12-25-manual-order-attempts',
    run(db) {
      db.exec(`CREATE TABLE manual_order_attempts (
        attempt TEXT PRIMARY KEY, request_key TEXT NOT NULL,
        order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE
      )`)
    },
  },
  {
    name: '2026-12-25-policy-pages',
    run(db) {
      const add = db.prepare("INSERT INTO pages (slug, kind, draft, published) VALUES (?, 'policy', ?, ?)")
      for (const { key, draft, published } of firstPolicies) add.run(key, draft, published)
    },
  },
  {
    name: '2026-12-28-library-books',
    run(db) {
      db.exec(`CREATE TABLE library_books (
        id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE,
        title_ar TEXT NOT NULL, title_en TEXT NOT NULL,
        description_ar TEXT NOT NULL, description_en TEXT NOT NULL,
        language TEXT NOT NULL CHECK (language IN ('ar', 'en')), cover TEXT,
        file_key TEXT NOT NULL UNIQUE, size INTEGER NOT NULL,
        published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)), position INTEGER NOT NULL,
        created_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      -- Every address a book has had, so the link of a deleted book never opens another one.
      CREATE TABLE library_slugs (slug TEXT PRIMARY KEY) WITHOUT ROWID`)
    },
  },
  {
    name: '2026-12-30-ended-logins',
    run(db) {
      // The signatures of login tokens that were logged out, kept until each token expires by itself.
      db.exec('CREATE TABLE ended_logins (signature TEXT PRIMARY KEY, expires_at INTEGER NOT NULL) WITHOUT ROWID')
    },
  },
  {
    name: '2026-12-30-international-shipping',
    run(db) {
      db.exec(`CREATE TABLE destinations (country TEXT PRIMARY KEY, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE product_shipping (
          product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
          data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
        );
        ALTER TABLE addresses ADD COLUMN country TEXT NOT NULL DEFAULT 'KW';
        ALTER TABLE addresses ADD COLUMN recipient TEXT;
        ALTER TABLE addresses ADD COLUMN region TEXT;
        ALTER TABLE addresses ADD COLUMN postal_code TEXT;
        ALTER TABLE orders ADD COLUMN country TEXT NOT NULL DEFAULT 'KW';
        ALTER TABLE orders ADD COLUMN export_data TEXT;
        ALTER TABLE orders ADD COLUMN customs_status TEXT CHECK (customs_status IN ('waiting','held','cleared'));
        ALTER TABLE orders ADD COLUMN cancel_request INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE orders ADD COLUMN delivery_label_url TEXT;
        ALTER TABLE orders ADD COLUMN delivery_error TEXT;
        ALTER TABLE orders ADD COLUMN delivery_event TEXT;
        ALTER TABLE orders ADD COLUMN delivery_checked_at TEXT`)
      // Every country starts closed. Staff open one after they fill in its rates, estimate and policy.
      const closed: Destination = { enabled: false, estimate: { ar: '', en: '' }, duties: 'DAP', freeOver: null, rates: [],
        allowAlcohol: false, allowAgarwood: false, exchangeRate: null }
      const destination = db.prepare('INSERT INTO destinations (country, data) VALUES (?, ?)')
      for (const country of countryCodes) destination.run(country, JSON.stringify(closed))
      // A new database already has this page from the first policies.
      const policy = db.prepare("INSERT OR IGNORE INTO pages (slug, kind, draft, published) VALUES (?, 'policy', ?, ?)")
      for (const { key, draft, published } of firstPolicies) if (key === policyKey('international')) policy.run(key, draft, published)
    },
  },
  {
    name: '2026-12-31-variants-by-product',
    run(db) {
      db.exec('CREATE INDEX variants_by_product ON product_variants(product_id)')
    },
  },
  {
    name: '2026-12-31-order-history-indexes',
    run(db) {
      // The work queue looks for returned items on every delivered order, and the dashboard adds up the orders confirmed today.
      db.exec(`CREATE INDEX partial_returns ON order_history(order_id) WHERE new_value='partial_return';
        CREATE INDEX confirmed_orders ON order_history(created_at) WHERE new_value='confirmed'`)
    },
  },
  {
    name: '2027-01-02-domestic-line-payments',
    run(db) {
      db.exec('ALTER TABLE order_items ADD COLUMN paid_fils INTEGER')
    },
  },
  {
    name: '2027-01-02-order-product-history',
    run(db) {
      // Leave older lines null because the catalogue may have changed since purchase.
      db.exec(`ALTER TABLE order_items ADD COLUMN product_name_ar TEXT;
        ALTER TABLE order_items ADD COLUMN product_name_en TEXT;
        ALTER TABLE order_items ADD COLUMN product_sku TEXT`)
    },
  },
  {
    name: '2027-01-02-return-stock-held',
    run(db) {
      db.exec('ALTER TABLE return_items ADD COLUMN stock_held INTEGER NOT NULL DEFAULT 0')
    },
  },
  {
    name: '2027-01-02-restore-manual-payments',
    run(db) {
      // The order history migration used only upi_status. Its first payment event
      // kept the staff-recorded value even though it dropped payment_terms.
      const restored = db.prepare(`UPDATE orders SET payment_status='paid'
        WHERE payment_status='pending' AND payment_method='online'
          AND upi_status IS NULL AND upi_payment_id IS NULL AND upi_session_id IS NULL
          AND upi_track_id IS NULL AND upi_result IS NULL AND upi_refund_order_id IS NULL AND upi_reference IS NULL
          AND NOT EXISTS (SELECT 1 FROM refund_audit WHERE order_id=orders.id)
          AND id IN (SELECT h.order_id FROM order_history h
            WHERE h.field='payment' AND h.actor='system' AND h.staff_id IS NULL AND h.note='migration'
              AND h.old_value='paid' AND h.new_value='pending'
              AND NOT EXISTS (SELECT 1 FROM order_history other
                WHERE other.order_id=h.order_id AND other.field='payment' AND other.id<>h.id))
        RETURNING id`).pluck().all()
      const record = db.prepare(`INSERT INTO order_history (order_id,field,old_value,new_value,actor,note)
        VALUES (?,'payment','pending','paid','system','legacy_manual_payment')`)
      for (const id of restored) record.run(id)
    },
  },
]

export function initializeDb(): void {
  const d = getDb()
  const schema = readFileSync(resolve(__dirname, 'schema.sql'), 'utf-8')
  d.exec(schema)

  d.exec(`CREATE TABLE IF NOT EXISTS _migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)

  for (const migration of MIGRATIONS) {
    const already = d.prepare('SELECT 1 FROM _migrations WHERE name = ?').get(migration.name)
    if (already) continue
    // SQLite ignores foreign_keys changes inside a transaction. Disable it
    // before the parent-table rebuild so DROP cannot cascade to order_items.
    const restoreKeys = migration.rebuildsParent && d.pragma('foreign_keys', { simple: true }) === 1
    if (restoreKeys && d.inTransaction) throw new Error('Parent rebuild requires a top-level transaction')
    if (restoreKeys) d.pragma('foreign_keys = OFF')
    try {
      d.transaction(() => {
        migration.run(d)
        if (migration.rebuildsParent && d.prepare('PRAGMA foreign_key_check').get()) {
          throw new Error(`Foreign key check failed after ${migration.name}`)
        }
        d.prepare('INSERT INTO _migrations (name) VALUES (?)').run(migration.name)
      })()
    } finally {
      if (restoreKeys) d.pragma('foreign_keys = ON')
    }
  }
  d.exec(wishlistSchema)
}

export function closeDb(): void {
  if (db) {
    db.close()
    db = undefined
  }
}

export function setTestDb(testDb: Database.Database): void {
  db = testDb
}
