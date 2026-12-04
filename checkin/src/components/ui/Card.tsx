import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'flat' | 'raised' | 'bordered' | 'interactive';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = 'default',
  padding = 'md',
  className = '',
  ...props
}) => {
  const variantStyles: Record<NonNullable<CardProps['variant']>, string> = {
    default: 'glass-panel rounded-[28px]',
    flat: 'glass-surface-inner rounded-[20px]',
    raised: 'glass-panel-elevated rounded-[28px]',
    bordered: 'glass-surface-inner rounded-[22px]',
    interactive:
      'glass-card-mini cursor-pointer rounded-[22px] hover:border-[#60A5FA]/70',
  };

  const paddingStyles: Record<NonNullable<CardProps['padding']>, string> = {
    none: 'p-0',
    sm: 'p-4',
    md: 'p-6',
    lg: 'p-8',
  };

  return (
    <div
      className={`${variantStyles[variant]} ${paddingStyles[padding]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};

