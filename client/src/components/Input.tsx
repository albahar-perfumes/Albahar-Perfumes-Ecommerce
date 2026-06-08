import { type InputHTMLAttributes, forwardRef } from 'react'

const INPUT_CLASSES = 'w-full border border-border rounded-sm px-[14px] py-[10px] bg-bg text-ink focus:outline-none focus:border-primary'

type InputProps = InputHTMLAttributes<HTMLInputElement>

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', ...props }, ref) => (
    <input
      ref={ref}
      className={`${INPUT_CLASSES} ${className}`}
      {...props}
    />
  )
)
Input.displayName = 'Input'

type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className = '', ...props }, ref) => (
    <textarea
      ref={ref}
      className={`${INPUT_CLASSES} ${className}`}
      {...props}
    />
  )
)
Textarea.displayName = 'Textarea'
