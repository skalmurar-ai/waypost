import test from 'node:test'; import assert from 'node:assert/strict';
import { fitStay, namesToTry, readBooking, sameHotel } from '../src/core/bookinglink.js';
const trip = { startDate: '2027-05-03', stops: { a: { name: 'Alphaville', nights: 3, order: 0 }, b: { name: 'Bad Beta', nights: 2, order: 1 } } };
test('reads the shared message, a full link and an app link', () => {
  assert.deepEqual(readBooking('Check out Test Inn Alphaville on Booking.com! https://www.booking.com/Share-AbC123'), { name: 'Test Inn Alphaville', cc: undefined, url: 'https://www.booking.com/Share-AbC123' });
  assert.deepEqual(readBooking('https://www.booking.com/hotel/at/the-test-house-bad-am-see.en-gb.html?aid=1&label=x&checkin=2027-05-06&checkout=2027-05-08&group_adults=4'), { name: 'The Test House Bad am See', cc: 'at', url: 'https://www.booking.com/hotel/at/the-test-house-bad-am-see.html', in: '2027-05-06', out: '2027-05-08' });
  assert.equal(readBooking('https://www.booking.com/app_link/hotel/de/x-y.html?checkin=2027-05-08&checkout=2027-05-06').in, undefined);
  assert.equal(readBooking('https://www.booking.com/Share-AbC123').name, '');
});
test('never keeps a confirmation page, and ignores other sites', () => {
  assert.equal(readBooking('https://secure.booking.com/confirmation.html?bn=1234567890&pincode=1234').url, undefined);
  for (const s of ['', 'hello', 'https://example.com/hotel/at/x.html', 'https://booking.com.example.com/hotel/at/x.html', 'https://notbooking.com/hotel/at/x.html']) assert.equal(readBooking(s), null, s);
});
test('puts the stay in the right city and nights', () => {
  assert.deepEqual(fitStay(trip, { name: 'X', in: '2027-05-06', out: '2027-05-08' }, 'a'), { stopId: 'b', known: true, from: 0, nights: null });
  assert.deepEqual(fitStay(trip, { name: 'X', in: '2027-05-04', out: '2027-05-05' }, 'b'), { stopId: 'a', known: true, from: 1, nights: 1 });
  assert.deepEqual(fitStay(trip, { name: 'X', in: '2027-05-07', out: '2027-05-10' }, 'a'), { stopId: 'b', known: true, clash: true });
  assert.deepEqual(fitStay(trip, { name: 'X', in: '2027-06-07', out: '2027-06-10' }, 'a'), { stopId: 'a', known: false, clash: true });
  assert.deepEqual(fitStay(trip, { name: 'Hotel Bad Beta' }, 'a'), { stopId: 'b', known: true }); assert.deepEqual(fitStay(trip, { name: 'Hotel' }, 'a'), { stopId: 'a', known: false });
});
test('long listing names still find the short map name, not another hotel', () => {
  assert.ok(namesToTry('ANNA BELL - Premium Apartments City Centre - Contactless Check-In', 'Alphaville').includes('ANNA BELL')); assert.ok(namesToTry('Luma Alphaville Dora', 'Alphaville').includes('luma dora'));
  assert.ok(sameHotel('Luma Alphaville Dora', 'Luma Dora', 'Alphaville')); assert.ok(!sameHotel('Luma Alphaville Dora', 'Luma Mira', 'Alphaville')); assert.ok(!sameHotel('Luma Dora', 'Luma', 'Alphaville')); assert.ok(sameHotel('Anna Alphaville', 'Hotel Anna', 'Alphaville')); assert.ok(!sameHotel('Haus Bell', 'Haus Berg', 'Alphaville')); assert.ok(!sameHotel('Luma Dora', 'Hotel Alphaville', 'Alphaville'));
});
