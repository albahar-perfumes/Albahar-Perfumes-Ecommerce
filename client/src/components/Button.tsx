import { type ButtonHTMLAttributes, type ReactNode, forwardRef } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline'
}

const variants = {
  outline: 'border border-primary text-primary enabled:hover:bg-primary-dim/20',
  primary: 'bg-primary-button text-white enabled:hover:brightness-110',
  secondary: 'border border-border text-ink enabled:hover:bg-primary-dim/20',
  ghost: 'text-ink enabled:hover:text-primary enabled:hover:underline',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ children, variant = 'primary', className = '', ...props }, ref) => (
    <button ref={ref} data-variant={variant}
      className={`shared-button ${variants[variant]} ${variant === 'ghost' ? '' : 'rounded-md px-8 py-[14px]'} enabled:cursor-pointer motion-safe:enabled:active:scale-[0.98] transition-[scale,background-color,color,filter] duration-150 ${className}`}
      {...props}>
      {children}
    </button>
  )
)
Button.displayName = 'Button'
