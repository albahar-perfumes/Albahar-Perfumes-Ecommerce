import { it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp } from './helpers.js'

it('returns the same size, sale price and availability in search suggestions and filtered catalogue results', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  app.db.exec(`UPDATE products SET name_ar='زيت خشب الورد', name_en='Rosewood', volume='15ml' WHERE id=1;
    UPDATE product_variants SET name_ar='15 مل', name_en='15 ml', price=6, stock=0 WHERE id=1;
    UPDATE product_variants SET name_ar='٣٠ مل', name_en='30 ml', price=12, wholesale_price=7 WHERE id=2;
    UPDATE products SET volume='12gm' WHERE id=2`)
  async function search(path: string, query: string, filters = '') {
    const res = await app.fetch(`/api/${path}?q=${encodeURIComponent(query)}${filters}`)
    assert.equal(res.status, 200)
    return await res.json() as { data: Record<string, unknown>[]; total?: number }
  }
  const [suggestion] = (await search('search/suggest', 'Rosewood')).data
  assert.deepEqual([suggestion.variant_id, suggestion.volume, suggestion.price, suggestion.in_stock], [null, null, 12, true])
  assert.equal((await search('search/suggest', 'Musk')).data[0].volume, '12gm')

  app.db.exec(`UPDATE product_variants SET stock=5 WHERE id=1;
    INSERT INTO sales(name,type,value,starts_at) VALUES ('Winter','fixed',1,'2020-01-01T00:00:00.000Z');
    INSERT INTO sale_targets(sale_id,product_id,variant_id) VALUES (last_insert_rowid(),1,2)`)
  for (const path of ['products', 'search/suggest']) {
    for (const query of ['خَشَب الورد ٣٠ مل', 'rosewood 30ml', 'Rosewood ۳۰ مل']) {
      const { data } = await search(path, query)
      assert.equal(data.length, 1, `${path}: ${query}`)
      const [p] = data
      assert.deepEqual([p.id, p.variant_id, p.variant_name_en, p.variant_name_ar, p.price, p.list_price, p.in_stock],
        [1, 2, '30 ml', '٣٠ مل', 11, 12, true])
      assert.ok(!('stock' in p || 'wholesale_price' in p || 'matched_stock' in p))
    }
    assert.deepEqual((await search(path, 'Rosewood 0ml')).data, [])
    assert.deepEqual((await search(path, 'Rosewood 30g')).data, [])
    assert.deepEqual((await search(path, 'مسك ١٢ غ')).data.map(p => p.id), [2])
  }
  assert.equal((await search('products', 'rosewood 30ml', '&min_price=10&ids=1')).total, 1)
  assert.equal((await search('products', 'rosewood 30ml', '&max_price=10')).total, 0)
  app.db.exec('UPDATE product_variants SET stock=0 WHERE id=2')
  assert.equal((await search('products', '30ml', '&in_stock=1')).total, 0)
  assert.equal((await search('search/suggest', '30ml')).data[0].in_stock, false)
  app.db.exec(`UPDATE product_variants SET name_en='Sample', name_ar='٣٫٥ مل' WHERE id=1;
    UPDATE product_variants SET name_en='5 × 5 ml', name_ar='٥ × ٥ مل' WHERE id=2;
    UPDATE products SET volume='5x3.50ml' WHERE id=2;
    UPDATE products SET volume='Includes 5x5ml samples' WHERE id=3`)
  for (const path of ['products', 'search/suggest']) {
    for (const query of ['خشب الورد ٣٫٥ مل', 'Rosewood 3.50 ml']) {
      const { data } = await search(path, query)
      assert.deepEqual(data.map(p => [p.variant_id, p.price]), [[1, 6]], `${path}: ${query}`)
    }
    for (const query of ['5x5ml', 'خشب الورد ٥ × ٥ مل']) {
      const { data } = await search(path, query)
      assert.deepEqual(data.map(p => [p.variant_id, p.price, p.in_stock]), [[2, 11, false]], `${path}: ${query}`)
    }
    assert.deepEqual((await search(path, '٥×٣٫٥ مل')).data.map(p => p.id), [2])
    for (const query of ['Musk 3.5 ml', 'Rosewood 2x5ml', 'Rosewood 5x5g']) {
      assert.deepEqual((await search(path, query)).data, [], `${path}: ${query}`)
    }
  }
  const product = async () => (await search('products', 'Rosewood')).data[0]
  assert.equal((await product()).single_variant, undefined)
  app.db.exec('DELETE FROM sale_targets; DELETE FROM product_variants WHERE id=2')
  const single = await product()
  assert.deepEqual(single.single_variant, { id: 1, name_en: 'Sample', name_ar: '٣٫٥ مل' })
  assert.equal(single.price, 6)
  assert.equal(single.volume, '15ml')
})
