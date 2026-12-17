import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceMetres, parseCoordinates, resolveVenue, searchVenues } from '../js/core/venues.js';
import { directionsUrl, estimateWalk } from '../js/core/citymapper.js';
import { toEpoch } from '../js/core/dates.js';

test('exact rooms', () => {
  const room = resolveVenue('COM3-01-25');
  assert.equal(room.status, 'room');
  assert.equal(room.room, 'Seminar Room 15');
  assert.ok(Math.abs(room.lat - 1.2948523) < 1e-5 && Math.abs(room.lng - 103.7749804) < 1e-5);
  for (const venue of ['LT27', 'LT16', 'UT-AUD1', 'AS6-0421', 'S17-0404']) assert.equal(resolveVenue(venue).status, 'room', venue);
});

test('rooms missing from the data use their building', () => {
  const place = resolveVenue('COM3-02-01');
  assert.equal(place.status, 'building');
  assert.equal(place.name, 'Computing 3');
  assert.ok(distanceMetres(place, resolveVenue('COM3-01-25')) < 120);
  assert.equal(resolveVenue('COM3').status, 'building');
  assert.equal(resolveVenue('utown').status, 'building');
});

test('online, empty and unknown venues never get invented coordinates', () => {
  assert.equal(resolveVenue('E-Learn_C').status, 'online');
  assert.equal(resolveVenue('').status, 'none');
  for (const venue of ['DUKE-04-18', 'ZZZ9-01', 'Horizon']) {
    const place = resolveVenue(venue);
    assert.equal(place.status, 'unknown', venue);
    assert.equal(place.lat, undefined);
    assert.equal(directionsUrl({ to: place }), null);
  }
});

test('saved locations win, for a room or a whole building', () => {
  const saved = { 'DUKE': { name: 'Duke-NUS', lat: 1.28, lng: 103.83 } };
  assert.deepEqual([resolveVenue('DUKE-04-18', saved).status, resolveVenue('DUKE-04-18', saved).name], ['saved', 'Duke-NUS']);
});

test('Citymapper links are encoded as documented', () => {
  const url = directionsUrl({
    to: { name: 'Café & Co, #1', lat: 1.2948523, lng: 103.7749804 },
    from: { name: 'Home', lat: 1.3, lng: 103.8 },
    arriveBy: toEpoch('2026-10-01', 600),
  });
  assert.ok(url.startsWith('https://citymapper.com/directions?startcoord=1.3%2C103.8&startname=Home&endcoord=1.294852%2C103.77498&'));
  assert.ok(url.includes('endname=Caf%C3%A9%20%26%20Co%2C%20%231'));
  const params = new URL(url).searchParams;
  assert.equal(params.get('arriveby'), '2026-10-01T10:00:00+08:00');
  assert.equal(params.get('endname'), 'Café & Co, #1');
  assert.equal(directionsUrl({ to: { name: 'LT27', lat: 1.297, lng: 103.781 } }).includes('startcoord'), false);
});

test('walking estimates are sensible', () => {
  const walk = estimateWalk(resolveVenue('LT16'), resolveVenue('UT-AUD2'));
  assert.ok(walk.minutes >= 12 && walk.minutes <= 30, String(walk.minutes));
  assert.equal(estimateWalk(resolveVenue('LT16'), resolveVenue('ZZZ9')), null);
});

test('search and pasted coordinates', () => {
  assert.equal(searchVenues('com3')[0].code, 'COM3');
  assert.ok(searchVenues('lt2').some((v) => v.code === 'LT27'));
  assert.deepEqual(parseCoordinates('1.2948, 103.7749'), { lat: 1.2948, lng: 103.7749 });
  assert.equal(parseCoordinates('51.5, -0.12'), null);
  assert.equal(parseCoordinates('hello'), null);
});
