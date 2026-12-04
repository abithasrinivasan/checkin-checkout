import React from 'react';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  leftIcon,
  rightIcon,
  className = '',
  disabled,
  ...props
}) => {
  const base = 'inline-flex items-center justify-center font-semibold transition-all duration-200 select-none active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100 rounded-xl';

  const variants = {
    primary: 'bg-gradient-to-r from-purple-700 to-indigo-600 text-white shadow-md shadow-purple-900/20 hover:from-purple-800 hover:to-indigo-700 border border-purple-500/20',
    secondary: 'bg-white text-slate-800 border border-slate-200 shadow-sm hover:bg-slate-50 hover:text-slate-900',
    danger: 'bg-gradient-to-r from-rose-600 to-red-600 text-white shadow-md shadow-rose-900/20 hover:from-rose-700 hover:to-red-700 border border-rose-500/20',
    outline: 'bg-transparent text-purple-700 border-2 border-purple-600/60 hover:bg-purple-50/70',
    ghost: 'bg-transparent text-slate-600 hover:bg-purple-50 hover:text-purple-700',
  }[variant];

  const sizes = {
    sm: 'text-xs px-3 py-1.5 gap-1.5',
    md: 'text-sm px-4 py-2.5 gap-2',
    lg: 'text-base px-6 py-3.5 gap-2.5',
  }[size];

  return (
    <button
      className={`${base} ${variants} ${sizes} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <Loader2 className="w-4 h-4 animate-spin text-current" />
      ) : (
        leftIcon
      )}
      <span>{children}</span>
      {!isLoading && rightIcon}
    </button>
  );
};

