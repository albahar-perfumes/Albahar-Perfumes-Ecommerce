import { Page, Locator, expect } from '@playwright/test'
import { BasePage } from './BasePage'

export class LoginPage extends BasePage {
  readonly emailInput: Locator
  readonly passwordInput: Locator
  readonly submitButton: Locator
  readonly errorMessage: Locator
  readonly signupLink: Locator
  readonly forgotPasswordLink: Locator

  constructor(page: Page) {
    super(page)
    this.emailInput = page.getByLabel(/بريد|Email/)
    this.passwordInput = page.getByLabel(/كلمة المرور|Password/)
    this.submitButton = page.getByRole('button', { name: /دخول|Sign in/ })
    this.errorMessage = page.getByRole('alert')
    this.signupLink = page.getByRole('link', { name: /إنشاء|Sign up/ })
    this.forgotPasswordLink = page.getByRole('link', { name: /نسيت|Forgot/ })
  }

  async goto(): Promise<void> {
    await this.navigate('/login')
  }

  async login(email: string, password: string): Promise<void> {
    await this.emailInput.fill(email)
    await this.passwordInput.fill(password)
    await this.submitButton.click()
  }

  async expectErrorMessage(message?: string): Promise<void> {
    await expect(this.errorMessage).toBeVisible()
  }
}
