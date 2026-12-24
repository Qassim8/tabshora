/** «90.5%», or a dash while nobody is recorded. */
export const rateText = (rate: number | null): string =>
  rate === null ? "—" : `${rate}%`;
