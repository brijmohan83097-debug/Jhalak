export interface PremiereStatus {
  isUpcoming: boolean;
  label: string;
}

export function formatPremiereCountdown(premiereAt?: number, nowMs: number = Date.now()): PremiereStatus | null {
  if (!premiereAt || !Number.isFinite(premiereAt) || premiereAt <= 0) return null;

  const diffMs = premiereAt - nowMs;
  if (diffMs <= 0) {
    return { isUpcoming: false, label: 'Premiere' };
  }

  const totalMinutes = Math.max(1, Math.floor(diffMs / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return { isUpcoming: true, label: `Premiere in ${days}d ${hours}h` };
  }
  if (hours > 0) {
    return { isUpcoming: true, label: `Premiere in ${hours}h ${minutes}m` };
  }
  return { isUpcoming: true, label: `Premiere in ${minutes}m` };
}
