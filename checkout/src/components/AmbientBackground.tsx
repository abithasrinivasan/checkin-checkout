import React from 'react';

/**
 * CampusPass Daylight Campus Ambient Background:
 * - Soft #F4F9FD -> #EAF4FF sky gradient with campus architectural backdrop.
 * - Subtle atmospheric frost ensures crisp legibility behind frosted glass cards.
 */
export const AmbientBackground: React.FC = () => {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden select-none z-0">
      {/* 1. Light Blue Daylight Base */}
      <div
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(180deg, #F4F9FD 0%, #EAF4FF 55%, #F4F9FD 100%)',
        }}
      />

      {/* 2. Daylight Campus Architecture Backdrop */}
      <div className="absolute inset-0 overflow-hidden">
        <img
          src="/assets/campus-daylight-bg.jpg"
          alt="Campus Architecture Daylight Background"
          className="w-full h-full object-cover object-[58%_center] opacity-90 blur-[1px] scale-[1.01]"
          loading="eager"
        />

        {/* Balanced atmospheric haze keeping glass cards high-contrast */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 46% 62% at 22% 40%, rgba(244, 249, 253, 0.56) 0%, rgba(244, 249, 253, 0.22) 52%, rgba(234, 244, 255, 0.08) 100%)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#F4F9FD]/30 via-transparent to-[#F4F9FD]/45" />
      </div>

      {/* 3. Subtle Minimal Curved Glass Contour */}
      <svg
        className="absolute inset-0 w-full h-full object-cover pointer-events-none opacity-80"
        viewBox="0 0 1440 800"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M -60 818 Q 260 755 560 702 T 1180 612 T 1520 552"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeOpacity="0.85"
        />
        <path
          d="M 1180 -20 Q 1120 120 1240 240 T 1480 420"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeOpacity="0.7"
        />
      </svg>
    </div>
  );
};
