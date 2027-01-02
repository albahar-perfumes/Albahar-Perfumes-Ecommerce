import { z } from 'zod'
import { passwordErrors, passwordProblem } from '../../lib/password.js'

export const contactFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name too long'),
  email: z.string().trim().email('Invalid email').max(254, 'Email too long'),
  subject: z.string().trim().min(1, 'Subject is required').max(200, 'Subject too long'),
  phone: z.string().transform(value => value.replace(/\s/g, '').replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)))
    .pipe(z.string().regex(/^\+?\d{7,15}$/, 'Invalid phone number')).optional(),
  message: z.string().trim().min(1, 'Message is required').max(2000, 'Message too long'),
})

/** A new password for any account. Login accepts older passwords that break this rule. */
export const newPassword = z.string().superRefine((password, ctx) => {
  const problem = passwordProblem(password)
  if (problem) ctx.addIssue(passwordErrors[problem])
})

export const signupFormSchema = z.object({
  name_ar: z.string().min(1, 'Arabic name is required').max(100),
  name_en: z.string().min(1, 'English name is required').max(100),
  email: z.string().email('Invalid email').max(254),
  phone: z.string().max(30, 'Invalid phone number')
    .overwrite(phone => phone.replace(/[\s-]/g, ''))
    .regex(/^\+?\d{7,15}$/, 'Invalid phone number').optional().or(z.literal('')),
  password: newPassword,
})

export const loginFormSchema = z.object({
  email: z.string().email('Invalid email').max(254),
  // Password reset once had no upper limit, so an account can have a password of any length.
  password: z.string().min(1, 'Password is required'),
})

export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email').max(254),
})

export const complaintFormSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100),
  email: z.string().email('Invalid email').max(254),
  subject: z.string().min(1, 'Subject is required').max(200),
  message: z.string().min(1, 'Message is required').max(2000),
})

export const ndaFormSchema = z.object({
  company: z.string().min(1, 'Company is required').max(200),
  name: z.string().min(1, 'Name is required').max(100),
  email: z.string().email('Invalid email').max(254),
  phone: z.string().optional(),
  details: z.string().min(1, 'Details are required').max(2000),
})
