import React from 'react';
import { Shield, Lock, MapPin, EyeOff, Radio } from 'lucide-react';

export const Footer: React.FC = () => {
  return (
    <footer className="relative z-10 glass-nav border-x-0 border-b-0 text-[#667085] text-sm py-10 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
          {/* Brand */}
          <div className="md:col-span-1">
            <div className="flex items-center space-x-2 text-[#17243A] font-bold text-lg mb-2">
              <Shield className="w-5 h-5 text-[#1769D2]" />
              <span>CampusPass</span>
            </div>
            <p className="text-xs text-[#667085] leading-relaxed">
              Institutional visitor check-in, verification, OTP authentication, and campus access control designed for modern campuses.
            </p>
            <div className="mt-4 flex items-center space-x-2 text-xs text-[#16A36A] font-medium">
              <span className="w-2 h-2 rounded-full bg-[#16A36A]" />
              <span>Campus Gate Security Online</span>
            </div>
          </div>

          {/* Privacy & Minor Consent */}
          <div>
            <h4 className="text-[#17243A] font-semibold text-xs uppercase tracking-wider mb-3 flex items-center space-x-1.5">
              <EyeOff className="w-4 h-4 text-[#1769D2]" />
              <span>Privacy &amp; Minor Policy</span>
            </h4>
            <ul className="space-y-2 text-xs text-[#667085]">
              <li>Visitor data is handled privately and never exposed in QR payloads.</li>
              <li>Minors require verified institutional/parental consent before photo capture.</li>
              <li>Automated data purge aligned with campus privacy regulations.</li>
            </ul>
          </div>

          {/* GPS Architecture */}
          <div>
            <h4 className="text-[#17243A] font-semibold text-xs uppercase tracking-wider mb-3 flex items-center space-x-1.5">
              <MapPin className="w-4 h-4 text-[#1769D2]" />
              <span>Location Architecture</span>
            </h4>
            <p className="text-xs text-[#667085] leading-relaxed">
              Web browsers grant session-scoped location access. Continuous campus boundary assistance uses standard companion permissions.
            </p>
          </div>

          {/* Security Hotline */}
          <div>
            <h4 className="text-[#17243A] font-semibold text-xs uppercase tracking-wider mb-3 flex items-center space-x-1.5">
              <Radio className="w-4 h-4 text-[#1769D2]" />
              <span>Security Station</span>
            </h4>
            <div className="text-xs text-[#667085] space-y-1">
              <p>Main Gate Security Desk: Ext. 401</p>
              <p>Emergency Control Room: +91 (80) 2899-7000</p>
              <p className="pt-2 text-[#98A2B3]">CampusPass &bull; Security Protocol VMS-7A</p>
            </div>
          </div>
        </div>

        <div className="pt-6 border-t border-[#E5EAF2] flex flex-col sm:flex-row items-center justify-between text-xs text-[#667085]">
          <p>&copy; {new Date().getFullYear()} CampusPass Institutional Visitor Management. All rights reserved.</p>
          <div className="flex items-center space-x-4 mt-3 sm:mt-0">
            <span className="flex items-center space-x-1">
              <Lock className="w-3.5 h-3.5 text-[#1769D2]" />
              <span>Zero credentials in frontend bundle</span>
            </span>
            <span>&bull;</span>
            <span>Manual Security Override Enabled</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
