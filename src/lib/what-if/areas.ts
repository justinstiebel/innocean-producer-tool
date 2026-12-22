// The areas of a job you can play with on the What if page. To add one:
// name it here, load its data in the page and give it a board.
export const WHAT_IF_AREAS = [
  { key: "bids", label: "Bids", who: "costs" },
  { key: "timing", label: "Timing", who: "job" },
  { key: "usage", label: "Usage", who: "costs" },
  { key: "team", label: "Team", who: "heads" },
  { key: "margin", label: "Margin", who: "heads" },
] as const;

export type WhatIfArea = (typeof WHAT_IF_AREAS)[number]["key"];

// Who may open what: everyone on the job, people who see its costs, or the
// Head of Production and admins.
export type Sees = { costs: boolean; all: boolean };

export function openAreas(sees: Sees) {
  return WHAT_IF_AREAS.filter((a) => a.who === "job" || (a.who === "costs" ? sees.costs : sees.all));
}

export function areaOf(asked: string | undefined, sees: Sees): WhatIfArea {
  const open = openAreas(sees);
  return (open.find((a) => a.key === asked) ?? open[0]).key;
}

export const whatIfHref = (jobId: string, area: WhatIfArea) => `/jobs/${jobId}/what-if?of=${area}`;
