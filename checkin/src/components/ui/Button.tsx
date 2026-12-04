import React, { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'success' | 'danger' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      disabled = false,
      leftIcon,
      rightIcon,
      className = '',
      type = 'button',
      ...props
    },
    ref
  ) => {
    // Base styles: Focus ring, smooth 200ms transition, touch-friendly min height
    const baseStyles =
      'inline-flex items-center justify-center font-medium rounded-xl transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 select-none active:scale-[0.985] disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100';

    // Variant mapping adhering to CampusPass Apple-Inspired Light Glassmorphism System
    const variantStyles: Record<NonNullable<ButtonProps['variant']>, string> = {
      primary:
        'liquid-btn-primary focus-visible:ring-[#60A5FA]',
      secondary:
        'liquid-btn-secondary focus-visible:ring-[#60A5FA]',
      success:
        'bg-[#16A36A] text-white hover:bg-[#128A59] active:bg-[#0E744B] focus-visible:ring-[#16A36A] shadow-[0_6px_18px_rgba(22,163,106,0.2)]',
      danger:
        'bg-[#DC4545] text-white hover:bg-[#C33737] active:bg-[#A62D2D] focus-visible:ring-[#DC4545] shadow-[0_6px_18px_rgba(220,69,69,0.2)]',
      outline:
        'liquid-btn-secondary focus-visible:ring-[#60A5FA]',
      ghost:
        'text-[#667085] hover:text-[#17243A] hover:bg-white/60 active:bg-white/80 focus-visible:ring-[#60A5FA]',
    };

    // Size scales ensuring WCAG touch targets (>= 44px min height for interactive surfaces)
    const sizeStyles: Record<NonNullable<ButtonProps['size']>, string> = {
      sm: 'text-xs px-3 py-1.5 min-h-[36px] gap-1.5',
      md: 'text-sm px-4 py-2 min-h-[44px] gap-2',
      lg: 'text-base px-6 py-3 min-h-[48px] gap-2.5 font-semibold',
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-disabled={disabled || isLoading}
        className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-current" />
        ) : (
          leftIcon && <span className="inline-flex shrink-0">{leftIcon}</span>
        )}
        <span>{children}</span>
        {!isLoading && rightIcon && (
          <span className="inline-flex shrink-0">{rightIcon}</span>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';

