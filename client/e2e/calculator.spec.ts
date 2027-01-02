import axe from 'axe-core'
import { expect, test, type Page } from '@playwright/test'

const withoutServer = (page: Page, baseURL: string | undefined) => page.context().route('**/*', route => {
  const url = new URL(route.request().url())
  if (url.origin !== baseURL) return route.abort()
  if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, data: [], total: 0 } })
  return route.continue()
})

async function open(page: Page, baseURL: string | undefined, { locale = 'en' } = {}) {
  await page.addInitScript(value => {
    localStorage.setItem('locale', value)
    localStorage.setItem('cookie-consent:v1', 'rejected')
  }, locale)
  await withoutServer(page, baseURL)
  await page.goto('/calculator')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}
/** The open tool. The others stay in the page, hidden. */
const panel = (page: Page) => page.locator('.calc-panel:not([hidden])')
const row = (page: Page, name: string) => panel(page).getByRole('group', { name, exact: true })
const total = (page: Page) => panel(page).locator('.calc-sum .calc-out')

test('a maker edits the example and finds it again after a reload', async ({ page, baseURL }) => {
  test.slow() // The reload fetches the unbundled client again.
  await open(page, baseURL)
  await expect(row(page, 'Patchouli oil').locator('.calc-weight')).toHaveText('4.38 g')
  await expect(row(page, 'Solvent').locator('.calc-weight')).toContainText('27.02 g')
  await expect(total(page)).toContainText('41.62 g')
  await expect(panel(page).locator('.calc-sum p')).toHaveText('Cost per bottle 5.525 KWD')

  // Enter goes down the column and adds a row after the last one.
  await row(page, 'Sandalwood oil').getByRole('textbox', { name: 'Amount' }).press('Enter')
  await expect(panel(page).getByLabel('Material name').last()).toBeFocused()
  await page.keyboard.type('Musk')
  await page.keyboard.press('Enter')
  // 1.5 of 7.2 pure parts, in 8.324 g of pure oil.
  await page.keyboard.type('١+٠٫٥')
  await expect(row(page, 'Musk').locator('.calc-weight')).toHaveText('1.73 g')
  await expect(panel(page).locator('.calc-sum p')).toContainText('The cost is incomplete. Check the price and pack size: \u2068Musk\u2069.')
  await page.getByRole('button', { name: 'Go to the price' }).click()
  await expect(row(page, 'Musk').getByLabel('Pack size')).toBeFocused()

  await page.getByRole('button', { name: /^Remove .*Musk/ }).click()
  await expect(total(page)).toContainText('41.62 g')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Musk')).toBeVisible()
  await page.reload()
  await expect(row(page, 'Musk').locator('.calc-weight')).toHaveText('1.73 g')
})

test('formula edits across tabs survive reload and retire old undo steps', async ({ page, baseURL }) => {
  test.slow()
  await open(page, baseURL)
  const other = await page.context().newPage()
  await other.goto('/calculator')
  const size = panel(other).getByLabel('Bottle size')
  await expect(size).toHaveValue('50')

  await panel(page).getByLabel('Material name').first().fill('Oud A')
  await expect(row(other, 'Oud A')).toBeVisible()
  await size.fill('77')
  await expect(panel(page).getByLabel('Bottle size')).toHaveValue('77')
  await page.reload()
  await expect(row(page, 'Oud A')).toBeVisible()
  await expect(panel(page).getByLabel('Bottle size')).toHaveValue('77')

  // Save and click in one task so the tab cannot receive a storage event first.
  await page.getByRole('button', { name: /^Remove .*Rose/ }).evaluate((button: HTMLButtonElement) => {
    const key = 'perfume-calculator:v1'
    const saved = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(key, JSON.stringify({ ...saved, size: '80' }))
    button.click()
  })
  await expect(row(other, 'Rose oil')).toHaveCount(0)
  await expect(size).toHaveValue('80')

  await page.getByRole('button', { name: 'New formula' }).click()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
  await expect(panel(other).getByLabel('Material name')).toHaveCount(1)
  await panel(other).getByLabel('Material name').fill('Amber')
  await expect(row(page, 'Amber')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})

test('a poured mark belongs to one material, and Back closes the weighing screen', async ({ page, baseURL }) => {
  test.slow() // Firefox can take long to load the unbundled client.
  await open(page, baseURL)
  await page.getByRole('button', { name: 'Start weighing' }).click()
  const screen = page.getByRole('dialog', { name: 'Weighing' })
  const sandalwood = screen.getByRole('button', { name: /Sandalwood/ })
  await sandalwood.click()
  await expect(sandalwood).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Start weighing' }).click()
  await expect(sandalwood).toHaveAttribute('aria-pressed', 'true')
  await screen.getByRole('button', { name: 'Close' }).click()
  await panel(page).getByLabel('Material name').last().fill('Amber')
  await page.getByRole('button', { name: 'Start weighing' }).click()
  await expect(screen.getByRole('button', { name: /Amber/ })).toHaveAttribute('aria-pressed', 'false')
  await screen.getByRole('button', { name: /Patchouli/ }).click()
  await page.keyboard.press('Escape')
  // An empty row changes nothing on the list.
  await page.getByRole('button', { name: 'Add a material' }).click()
  await page.getByRole('button', { name: 'Start weighing' }).click()
  await expect(screen.getByRole('button', { name: /Patchouli/ })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  // A mark that a new weight cleared stays cleared when the old weight comes back.
  await panel(page).getByLabel('Bottle size').fill('51')
  await panel(page).getByLabel('Bottle size').fill('50')
  await page.getByRole('button', { name: 'Start weighing' }).click()
  await expect(screen.getByRole('button', { name: /Patchouli/ })).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')

  // Back closes the weighing screen when it opens another tool.
  await page.getByRole('link', { name: 'IFRA limits' }).click()
  await expect(page.getByRole('heading', { name: 'IFRA limits' })).toBeVisible()
  await page.getByRole('link', { name: 'Formula and cost' }).click()
  await page.getByRole('button', { name: 'Start weighing' }).click()
  await page.goBack()
  await panel(page).getByLabel('Perfume strength you plan').fill('5')
  await expect(page.locator('dialog.calc-weigh')).toHaveCount(0)
})

test('a formula that cannot be made shows why and never a weight', async ({ page, baseURL }) => {
  await open(page, baseURL)
  await panel(page).getByLabel('Perfume strength').first().fill('60')
  await expect(panel(page).locator('[role=alert]')).toContainText('cannot reach')
  await expect(total(page)).toHaveText('')
  await expect(page.getByRole('button', { name: 'Start weighing' })).toBeDisabled()
  await page.getByRole('button', { name: /^Use/ }).click()
  await expect(total(page)).toContainText('g')
  await panel(page).getByLabel('Amounts in').selectOption('percent')
  await row(page, 'Rose oil').getByLabel('Percentage').fill('99')
  await expect(panel(page).locator('[role=alert]')).toContainText('107%')
  await row(page, 'Rose oil').getByLabel('Percentage').fill('-1')
  await expect(row(page, 'Rose oil')).toContainText('Type a plain number')
  await expect(total(page)).toHaveText('')
  // A material without an amount is not left out in silence.
  await row(page, 'Rose oil').getByLabel('Percentage').fill('')
  await expect(page.getByRole('button', { name: 'Start weighing' })).toBeDisabled()
  await page.getByRole('button', { name: 'Go to the amount' }).click()
  await expect(row(page, 'Rose oil').getByLabel('Percentage')).toBeFocused()
  await page.keyboard.type('0')
  await expect(page.getByRole('button', { name: 'Start weighing' })).toBeEnabled()
})

test('a new formula can be undone both ways, and a price that cannot be read gets a message', async ({ page, baseURL }) => {
  await open(page, baseURL)
  await page.getByRole('button', { name: 'New formula' }).click()
  await page.keyboard.type('Oud')
  await page.keyboard.press('Enter')
  await page.keyboard.type('2')
  await expect(total(page)).toContainText('41.62 g')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Rose oil')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Oud').getByRole('textbox', { name: 'Amount' })).toHaveValue('2')
  await row(page, 'Oud').getByLabel('Pack price').fill('1,250')
  await expect(row(page, 'Oud').getByLabel('Pack price')).toHaveAttribute('aria-invalid', 'true')
  await expect(panel(page).locator('.calc-sum p')).toContainText('The cost is incomplete')
  // Materials typed after the last one was removed stay when it comes back.
  await page.getByRole('button', { name: /^Remove .*Oud/ }).click()
  await panel(page).getByLabel('Material name').fill('Amber')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(panel(page).getByLabel('Material name')).toHaveCount(2)
  await page.getByRole('button', { name: /^Remove .*Amber/ }).click()
  // Enter on an empty last row leaves the table instead of adding another one.
  await row(page, 'Oud').getByRole('textbox', { name: 'Amount' }).press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(panel(page).getByLabel('Material name')).toHaveCount(2)
})

test('a double press loses nothing', async ({ page, baseURL }) => {
  await open(page, baseURL)
  const undo = page.getByRole('button', { name: 'Undo' })
  await page.getByRole('button', { name: /^Remove/ }).first().dblclick()
  await expect(panel(page).getByLabel('Material name')).toHaveCount(1)
  await undo.click()
  await undo.click()
  await expect(total(page)).toContainText('41.62 g')
  await expect(row(page, 'Patchouli oil').locator('.calc-weight')).toHaveText('4.38 g')
  await page.getByRole('button', { name: 'New formula' }).dblclick()
  await expect(panel(page).getByLabel('Material name')).toHaveCount(1)
  await undo.click()
  await expect(panel(page).locator('.calc-sum p')).toHaveText('Cost per bottle 5.525 KWD')
})

test('undoing a dilution leaves later work alone', async ({ page, baseURL }) => {
  await open(page, baseURL)
  await row(page, 'Rose oil').getByRole('textbox', { name: 'Amount' }).fill('0.01')
  await page.getByRole('button', { name: /^Use a/ }).click()
  await expect(row(page, 'Rose oil').getByLabel('Strength', { exact: true })).toBeFocused()
  await expect(row(page, 'Rose oil').getByLabel('Strength', { exact: true })).toHaveValue('1')
  await expect(row(page, 'Rose oil')).toContainText('The price is for your \u206610%\u2069 pack')
  await panel(page).getByLabel('Bottle size').fill('60')
  await row(page, 'Patchouli oil').getByRole('textbox', { name: 'Amount' }).fill('4')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Rose oil').getByLabel('Strength', { exact: true })).toHaveValue('10')
  await expect(row(page, 'Rose oil').getByRole('textbox', { name: 'Amount' })).toHaveValue('0.01')
  await expect(panel(page).getByLabel('Bottle size')).toHaveValue('60')
  await expect(row(page, 'Patchouli oil').getByRole('textbox', { name: 'Amount' })).toHaveValue('4')
  // A new amount for the same material replaces the dilution, so there is nothing left to undo.
  await page.getByRole('button', { name: /^Use a/ }).click()
  await row(page, 'Rose oil').getByRole('textbox', { name: 'Amount' }).fill('4.5')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await row(page, 'Rose oil').getByRole('textbox', { name: 'Amount' }).fill('0.1')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})

test('a dilution hidden by a setting can still be undone after an earlier step', async ({ page, baseURL }) => {
  await open(page, baseURL)
  await row(page, 'Rose oil').getByRole('textbox', { name: 'Amount' }).fill('0.005')
  await page.getByText('More settings').click()
  await page.getByRole('checkbox', { name: /I test with diluted/ }).check()
  await page.getByRole('button', { name: /^Remove .*Sandalwood/ }).click()
  await page.getByRole('button', { name: /^Use a/ }).first().click()
  await panel(page).getByLabel('Amounts in').selectOption('percent')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Sandalwood oil')).toBeVisible()
  await panel(page).getByLabel('Amounts in').selectOption('parts')
  await expect(row(page, 'Rose oil').getByLabel('Batch strength')).toHaveValue('1')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Rose oil').getByLabel('Batch strength')).toHaveValue('10')
})

test('a price stays with the strength it was typed for', async ({ page, baseURL }) => {
  await open(page, baseURL)
  const cost = panel(page).locator('.calc-sum p')
  const rose = row(page, 'Rose oil')
  await page.getByText('More settings').click()
  const two = page.getByRole('checkbox', { name: /I test with diluted/ })
  await two.check()
  await rose.getByLabel('Batch strength').fill('100')
  await expect(rose).toContainText('Which strength is the pack you priced?')
  await page.getByRole('button', { name: 'Go to the pack strength' }).click()
  await expect(rose.getByRole('button', { name: /My pack is .10%/ })).toBeFocused()
  // A 10% dilution cannot price pure oil.
  await page.keyboard.press('Enter')
  await expect(rose).toContainText('The price is for a \u206610%\u2069 pack')
  await expect(cost).toContainText('The cost is incomplete')
  await two.uncheck()
  await expect(cost).toHaveText('Cost per bottle 5.525 KWD')

  // A removed material comes back with its price, whatever changed meanwhile.
  await two.check()
  await rose.getByLabel('Trial strength').fill('100')
  await rose.getByLabel('Batch strength').fill('10')
  await expect(rose).not.toContainText('pack you priced')
  await page.getByRole('button', { name: /^Remove .*Rose/ }).click()
  await two.uncheck()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rose).toContainText('The price is for a \u206610%\u2069 pack')
  await expect(cost).toContainText('The cost is incomplete')
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('a long name never covers the weight to pour', async ({ page, baseURL }) => {
    await open(page, baseURL)
    await panel(page).getByLabel('Bottles').fill('20')
    await panel(page).getByLabel('Material name').first().fill('Methyldihydrojasmonate')
    await page.getByRole('button', { name: 'Start weighing' }).click()
    const pour = page.getByRole('dialog').getByRole('button', { name: /Methyldihydrojasmonate/ })
    const gap = await pour.evaluate(button => {
      const edges = (selector: string) => {
        const range = document.createRange()
        range.selectNodeContents(button.querySelector(selector)!)
        return range.getBoundingClientRect()
      }
      return edges('.calc-big').left - edges('strong').right
    })
    expect(gap).toBeGreaterThanOrEqual(0)
  })
  test('the plus button continues a sum', async ({ page, baseURL }) => {
    await open(page, baseURL)
    const amount = row(page, 'Rose oil').getByRole('textbox', { name: 'Amount' })
    await amount.tap()
    const plus = row(page, 'Rose oil').getByRole('button', { name: 'Add another amount' })
    await plus.tap()
    await page.keyboard.type('0.5')
    await expect(amount).toHaveValue('2+0.5')
  })
})

test('the other tools answer the worked examples', async ({ page, baseURL }) => {
  await open(page, baseURL)
  await page.getByRole('link', { name: 'Dilute a material' }).click()
  const answer = panel(page).locator('.calc-answer')
  await panel(page).getByLabel('Strength now').fill('20')
  await panel(page).getByLabel('Strength you want').fill('5')
  await expect(answer).toContainText('25.00 g')
  await expect(answer).toContainText('75.00 g')

  await page.getByRole('link', { name: 'Alcohol and water' }).click()
  await panel(page).getByLabel('Alcohol strength you want').fill('70')
  await expect(answer).toContainText('407.8 ml')
  await expect(answer).toContainText('1371.4 ml')

  await page.getByRole('link', { name: 'Accord ratios' }).click()
  await panel(page).getByLabel('Accord weight').fill('80')
  await expect(row(page, 'Base note').locator('.calc-weight')).toHaveText('43.64 g')
  await row(page, 'Heart note').getByLabel('Parts').fill('')
  await expect(panel(page).locator('[role=alert]')).toContainText('Heart note')
  await expect(row(page, 'Base note').locator('.calc-weight')).toHaveText('')
  await page.getByRole('radio', { name: 'Step by step' }).check()
  await expect(row(page, 'Top note').locator('.calc-weight')).toHaveText('36.00 g')

  await page.getByRole('link', { name: 'IFRA limits' }).click()
  // No limit is suggested. The maker types the supplier's.
  await expect(answer).toContainText('Fill in the boxes')
  await panel(page).getByLabel('Share of the oils').fill('6')
  await panel(page).getByLabel('Substance in it').fill('100')
  await expect(answer).toContainText('6%')
  await panel(page).getByLabel('Limit from the supplier').fill('0.5')
  await expect(answer).toContainText('8.33%')
  await panel(page).getByLabel('Perfume strength you plan').fill('9')
  await expect(answer).toContainText('above this limit')
  await page.getByRole('radio', { name: 'Furocoumarins' }).check()
  await panel(page).getByLabel('Limit from the supplier').fill('5')
  await row(page, 'Material 1').getByLabel('Share of the oils').fill('10')
  await row(page, 'Material 1').getByLabel('Furocoumarins in it').fill('3050')
  await expect(answer).toContainText('1.63%')
  // A named material without numbers would raise the limit if it were left out.
  await row(page, 'Material 2').getByLabel('Material name').fill('Bergamot')
  await expect(answer).toContainText('Fill in the boxes')
  // The numbers typed in another tool are still there.
  await page.goBack()
  await expect(panel(page).getByLabel('Accord weight')).toHaveValue('80')
})

test('the printed page holds only the weighing sheet', async ({ page, baseURL }) => {
  await open(page, baseURL)
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('heading', { name: 'Weighing sheet' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toBeHidden()
  await expect(page.locator('.store-footer')).toBeHidden()
  // Three materials, the solvent and the total.
  await expect(page.locator('.calc-print tbody tr')).toHaveCount(5)
})

test('the calculator works when the browser blocks storage', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError') } })
  })
  await withoutServer(page, baseURL)
  await page.goto('/calculator')
  await page.locator('#calc-size').fill('100')
  await expect(total(page)).toContainText('83.24')
})

for (const locale of ['ar', 'en']) test(`the ${locale} phone page fits, and has no accessibility errors`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await open(page, baseURL, { locale })
  await page.evaluate(axe.source)
  for (const [i, tool] of ['formula', 'dilute', 'alcohol', 'accord', 'ifra'].entries()) {
    const link = page.locator('.calc-tools a').nth(i)
    await link.click()
    await expect(link).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const violations = await page.evaluate(async () => {
      const { violations } = await window.axe.run('main')
      return violations.map(({ id, nodes }) => `${id}: ${nodes.map(node => node.target).join(', ')}`)
    })
    expect(violations, tool).toEqual([])
  }
})
