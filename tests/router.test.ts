import { describe, expect, it } from 'vitest';
import { mapHash, parseHash } from '../src/app/router.svelte';

describe('parseHash', () => {
  it('parses map routes', () => {
    expect(parseHash('')).toEqual({ name: 'map', country: null, region: null });
    expect(parseHash('#/map/THA?r=TH-50')).toEqual({
      name: 'map',
      country: 'THA',
      region: 'TH-50',
    });
    expect(parseHash('#/nonsense')).toEqual({ name: 'map', country: null, region: null });
  });
  it('parses trip routes', () => {
    expect(parseHash('#/trip/new?regions=TH-50,TH-57')).toEqual({
      name: 'trip',
      id: null,
      regions: ['TH-50', 'TH-57'],
    });
    expect(parseHash('#/trip/abc')).toEqual({ name: 'trip', id: 'abc', regions: [] });
  });
  it('parses settings and round-trips map hashes', () => {
    expect(parseHash('#/settings')).toEqual({ name: 'settings' });
    expect(parseHash(mapHash('CHN', 'CN-GD'))).toEqual({
      name: 'map',
      country: 'CHN',
      region: 'CN-GD',
    });
  });
});
