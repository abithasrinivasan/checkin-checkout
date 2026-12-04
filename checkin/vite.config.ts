import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import os from 'os';

function getLocalLanIp(): string {
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        // Find first non-internal IPv4 address
        if (net.family === 'IPv4' && !net.internal) {
          return net.address;
        }
      }
    }
  } catch (e) {
    console.warn('[ViteConfig] Could not inspect network interfaces:', e);
  }
  return '192.168.0.3';
}

const activeLanIp = getLocalLanIp();

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0', // Bind to 0.0.0.0 so mobile phones on the same Wi-Fi can connect
    port: 5173,
  },
  define: {
    __APP_LAN_IP__: JSON.stringify(activeLanIp),
  },
});

