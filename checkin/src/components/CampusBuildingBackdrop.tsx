import React from 'react';

/**
 * Clean daylight campus building backdrop for cards.
 */
export const CampusBuildingBackdrop: React.FC<{ className?: string }> = ({ className = '' }) => {
  return (
    <div className={`absolute inset-0 pointer-events-none overflow-hidden select-none ${className}`}>
      <div
        className="absolute inset-0 overflow-hidden"
        style={{
          maskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.2) 30%, black 70%)',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.2) 30%, black 70%)',
        }}
      >
        <img
          src="/assets/campus-daylight-bg.jpg"
          alt="Campus Architecture"
          className="w-full h-full object-cover object-[72%_center] opacity-90"
          loading="eager"
        />
      </div>
      <div className="absolute inset-0 bg-gradient-to-r from-[#F5F8FC]/95 via-[#F5F8FC]/65 to-transparent pointer-events-none" />
    </div>
  );
};
