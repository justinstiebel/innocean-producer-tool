// The areas of a job you can play with on the What if page. To add one:
// name it here, load its data in the page and give it a board.
export const WHAT_IF_AREAS = [
  { key: "bids", label: "Bids", needsCosts: true },
  { key: "timing", label: "Timing", needsCosts: false },
] as const;

export type WhatIfArea = (typeof WHAT_IF_AREAS)[number]["key"];

export function areaOf(asked: string | undefined, seesCosts: boolean): WhatIfArea {
  const open = WHAT_IF_AREAS.filter((a) => seesCosts || !a.needsCosts);
  return (open.find((a) => a.key === asked) ?? open[0]).key;
}

export const whatIfHref = (jobId: string, area: WhatIfArea) => `/jobs/${jobId}/what-if?of=${area}`;
