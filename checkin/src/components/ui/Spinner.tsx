import React from 'react';
import { Loader2 } from 'lucide-react';

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}

export const Spinner: React.FC<SpinnerProps> = ({
  size = 'md',
  label = 'Loading...',
  className = '',
}) => {
  const sizeStyles = {
    sm: 'w-4 h-4',
    md: 'w-6 h-6',
    lg: 'w-10 h-10',
  }[size];

  return (
    <div role="status" className={`inline-flex items-center justify-center gap-2 text-slate-600 ${className}`}>
      <Loader2 className={`animate-spin text-blue-600 ${sizeStyles}`} />
      <span className="sr-only">{label}</span>
      {label && size !== 'sm' && (
        <span className="text-xs font-medium text-slate-500">{label}</span>
      )}
    </div>
  );
};

