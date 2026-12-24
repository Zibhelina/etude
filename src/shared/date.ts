const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** The local calendar day as `YYYY-MM-DD`. */
export const localDayKey = (d: Date = new Date()): string => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
