import { type ButtonHTMLAttributes, type ReactNode, forwardRef } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline'
}

const styles: Record<'primary' | 'secondary' | 'ghost' | 'outline', string> = {
  outline: 'border border-primary text-primary px-8 py-[14px] rounded-md hover:bg-primary-dim/20 transition-all duration-200',
  primary: 'bg-primary text-white px-8 py-[14px] rounded-md hover:bg-primary-hover transition-all duration-200 ease-out',
  secondary: 'border border-border text-ink px-8 py-[14px] rounded-md hover:bg-primary-dim/20 transition-all duration-200 ease-out',
  ghost: 'text-ink hover:text-primary hover:underline transition-all duration-200',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ children, variant = 'primary', className = '', ...props }, ref) => (
    <button ref={ref} className={`${styles[variant]} ${className}`.trim()} {...props}>
      {children}
    </button>
  )
)
Button.displayName = 'Button'
