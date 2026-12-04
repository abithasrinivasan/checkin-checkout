import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
  size?: 'sm' | 'md';
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'default',
  size = 'md',
  dot = false,
  className = '',
  ...props
}) => {
  const variantStyles: Record<NonNullable<BadgeProps['variant']>, string> = {
    default: 'bg-white/65 backdrop-blur-md text-[#667085] border-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]',
    primary: 'bg-[#EAF4FF]/80 backdrop-blur-md text-[#1769D2] border-[#DBEAFE] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]',
    success: 'glass-badge-success',
    warning: 'bg-amber-50/85 backdrop-blur-md text-amber-800 border-amber-200/90',
    danger: 'bg-[#DC4545]/10 backdrop-blur-md text-[#DC4545] border-[#DC4545]/25',
    info: 'bg-[#EAF4FF]/80 backdrop-blur-md text-[#1769D2] border-[#DBEAFE] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]',
  };

  const dotColors: Record<NonNullable<BadgeProps['variant']>, string> = {
    default: 'bg-[#98A2B3]',
    primary: 'bg-[#1769D2]',
    success: 'bg-[#16A36A]',
    warning: 'bg-amber-500',
    danger: 'bg-[#DC4545]',
    info: 'bg-[#1769D2]',
  };

  const sizeStyles: Record<NonNullable<BadgeProps['size']>, string> = {
    sm: 'text-[11px] px-2 py-0.5 gap-1 font-medium',
    md: 'text-xs px-2.5 py-1 gap-1.5 font-semibold',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border tracking-wide uppercase ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
      {...props}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColors[variant]}`} />}
      {children}
    </span>
  );
};

