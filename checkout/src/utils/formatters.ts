/**
 * Utility formatters for timestamps, durations, and phone numbers.
 */

export function formatTimestamp(isoString?: string): string {
  if (!isoString) return '--:--';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return isoString;
  }
}

export function formatDateOnly(isoString?: string): string {
  if (!isoString) return '--';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return isoString;
  }
}

export function formatTimeOnly(isoString?: string): string {
  if (!isoString) return '--:--';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return isoString;
  }
}

export function formatElapsedTime(startTimeIso?: string, endTimeIso?: string): string {
  if (!startTimeIso) return '0m';
  try {
    const start = new Date(startTimeIso).getTime();
    const end = endTimeIso ? new Date(endTimeIso).getTime() : Date.now();
    const diffMs = Math.max(0, end - start);

    const totalMinutes = Math.floor(diffMs / (1000 * 60));
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;

    if (hours === 0) {
      return `${mins}m`;
    }
    return `${hours}h ${mins}m`;
  } catch {
    return '0m';
  }
}

/**
 * Masks mobile phone for privacy preservation on public-facing screens:
 * e.g., "+91 98765 43210" -> "+91 98765 •••••"
 *       "9876543210"      -> "98765 •••••"
 */
export function maskPhoneNumber(phone?: string): string {
  if (!phone || typeof phone !== 'string') return '••••••••••';
  const clean = phone.trim();

  if (clean.startsWith('+')) {
    const parts = clean.split(' ');
    if (parts.length >= 2) {
      const prefix = parts[0];
      const digits = parts.slice(1).join('').replace(/\D/g, '');
      const visible = digits.slice(0, 5);
      return `${prefix} ${visible} •••••`;
    }
    const digitsOnly = clean.replace(/[^\d+]/g, '');
    if (digitsOnly.length >= 10) {
      return `${digitsOnly.slice(0, 8)} •••••`;
    }
  }

  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 10) {
    return `${digits.slice(0, 5)} •••••`;
  }

  return '••••••••••';
}

