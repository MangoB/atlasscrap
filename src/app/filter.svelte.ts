import { NO_FILTER, type TripFilter } from '../lib/stats/filter';

/** Year / companion filter shared by the map and the stats page; kept for this visit only. */
export const filter = $state<{ years: TripFilter['years']; with: TripFilter['with'] }>({
  ...NO_FILTER,
});

export function setYears(years: TripFilter['years']) {
  filter.years = years;
}
export function setWith(name: string | null) {
  filter.with = name;
}
export function clearFilter() {
  filter.years = null;
  filter.with = null;
}
