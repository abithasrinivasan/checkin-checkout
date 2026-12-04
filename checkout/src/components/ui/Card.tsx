import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = ({ children, className = '', onClick }) => {
  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-2xl border border-purple-100/80 shadow-md shadow-purple-950/5 overflow-hidden ${className}`}
    >
      {children}
    </div>
  );
};

