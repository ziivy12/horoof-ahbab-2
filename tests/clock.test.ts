import test from 'node:test';
import assert from 'node:assert/strict';
import {ServerClock} from '../src/game/clock';

/** A device whose clock is wrong by `skew`, on a network with the given delays each way. */
const device = (skew: number) => {
  let server = 1_000_000;
  const clock = new ServerClock(() => server - skew);
  return {
    clock, pass: (ms: number) => {server += ms;}, error: () => clock.now() - server,
    ping: (up: number, down: number) => {const sent = server - skew; server += up; const answered = server; server += down; clock.measured(answered, sent);},
    message: (delay: number) => {const left = server; server += delay; clock.heard(left);}
  };
};

test('a slow message no longer gives a phone more time than the host', () => {
  const phone = device(0);
  phone.message(800);
  assert.equal(phone.error(), -800, 'before any measurement the delay cannot be known');
  phone.ping(400, 400);
  assert.equal(phone.error(), 0);
  phone.message(900);
  assert.equal(phone.error(), 0, 'a late message cannot spoil a measured clock');
});
test('the shortest round trip wins, so one slow measurement does not move the countdown', () => {
  const phone = device(0);
  phone.ping(30, 30); phone.ping(900, 100);
  assert.equal(phone.error(), 0);
});
test('a phone whose own clock is wrong, or is changed during a game, still agrees with the server', () => {
  const phone = device(95_000);
  phone.ping(100, 100);
  assert.equal(phone.error(), 0);
  let server = 5_000_000, skew = 0;
  const clock = new ServerClock(() => server - skew);
  clock.measured(server + 50, server, server + 100);
  skew = 3_600_000;
  clock.measured(server + 50, server - skew, server - skew + 100);
  assert.equal(clock.now(), server);
  skew = 0;
  clock.measured(server + 50, server, server + 100);
  assert.equal(clock.now(), server);
});
test('the countdown is redrawn exactly when a second completes', () => {
  const clock = new ServerClock(() => 10_000);
  assert.equal(clock.untilNextSecond(12_250), 252);
  assert.equal(clock.untilNextSecond(12_000), 1002);
  assert.equal(clock.untilNextSecond(9_000), 1000);
});
