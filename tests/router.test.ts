import { describe, expect, it } from 'vitest';
import { mapHash, parseHash } from '../src/app/router.svelte';

describe('parseHash', () => {
  it('parses stats routes; an unknown tab is the overview', () => {
    expect(parseHash('#/stats')).toEqual({ name: 'stats', tab: 'overview' });
    expect(parseHash('#/stats?tab=timeline')).toEqual({ name: 'stats', tab: 'timeline' });
    expect(parseHash('#/stats?tab=<script>')).toEqual({ name: 'stats', tab: 'overview' });
  });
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
  it('parses album routes; a bad id is the map, never a new trip', () => {
    const world = { name: 'map', country: null, region: null };
    expect(parseHash('#/trip/abc/album')).toEqual({ name: 'album', id: 'abc' });
    expect(parseHash('#/trip/new/album')).toEqual(world);
    expect(parseHash('#/trip/%3Cb%3E/album')).toEqual(world);
    expect(parseHash('#/trip/abc/other')).toEqual({ name: 'trip', id: 'abc', regions: [] });
  });
  it('parses settings and round-trips map hashes', () => {
    expect(parseHash('#/settings')).toEqual({ name: 'settings' });
    expect(parseHash(mapHash('CHN', 'CN-GD'))).toEqual({
      name: 'map',
      country: 'CHN',
      region: 'CN-GD',
    });
  });
  it('rejects hostile or malformed input', () => {
    const world = { name: 'map', country: null, region: null };
    expect(parseHash('#/map/__proto__')).toEqual(world);
    expect(parseHash('#/map/%3Cimg%3E')).toEqual(world);
    expect(parseHash('#/map/THA#r')).toEqual(world);
    expect(parseHash('#/map/KOR')).toEqual(world); // no province data: world level
    expect(parseHash('#/map/%E0%A4%A')).toEqual(world); // bad escape
    expect(parseHash('#/map/THA?r=')).toEqual({ name: 'map', country: 'THA', region: null });
    expect(parseHash('#/map?r=<b>')).toEqual(world);
    expect(parseHash('#/trip/a%20b')).toEqual({ name: 'trip', id: null, regions: [] });
    expect(parseHash('#/trip/new?regions=TH-50,TH-50,,x')).toEqual({
      name: 'trip',
      id: null,
      regions: ['TH-50'],
    });
  });
});
