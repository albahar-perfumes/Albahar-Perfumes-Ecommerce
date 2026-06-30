import { z } from 'zod'

export const contactFormSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name too long'),
  email: z.string().email('Invalid email').max(254, 'Email too long'),
  subject: z.string().min(1, 'Subject is required').max(200, 'Subject too long'),
  phone: z.string().optional(),
  message: z.string().min(1, 'Message is required').max(2000, 'Message too long'),
})

export const signupFormSchema = z.object({
  name_ar: z.string().min(1, 'Arabic name is required').max(100),
  name_en: z.string().min(1, 'English name is required').max(100),
  email: z.string().email('Invalid email').max(254),
  phone: z.string().regex(/^\+?\d{7,15}$/, 'Invalid phone number').optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
})

export const loginFormSchema = z.object({
  email: z.string().email('Invalid email').max(254),
  password: z.string().min(1, 'Password is required').max(128),
})

export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email').max(254),
})

export const checkUpdateSchema = z.object({
  payment_status: z.enum(['pending', 'paid', 'failed']).optional(),
  delivery_status: z.enum(['pending', 'created', 'en_route', 'completed', 'failed', 'canceled']).optional(),
  tracking_number: z.string().max(100).optional(),
  notes: z.string().max(1000).optional(),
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
