// Preview screenshots for copy 2: participant phone with the read-only board, and the simple host phone view.
// Run: npx tsx tests/e2e/server.ts (port 3100) then npx tsx tests/e2e/preview-shots.ts <outDir>
import {chromium} from '@playwright/test';

const out = process.argv[2] || 'preview-shots';
const base = 'http://127.0.0.1:3100';
const phone = {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'ar'};
const browser = await chromium.launch({channel: process.env.PW_CHANNEL || undefined});
const host = await (await browser.newContext(phone)).newPage();
await host.goto(base + '/');
await host.getByRole('button', {name: /بدء مسابقة/}).click();
await host.getByRole('button', {name: 'إنشاء المسابقة'}).click();
await host.locator('.room-code b').waitFor();
const code = (await host.locator('.room-code b').textContent())!.trim();
const join = async (team: 0 | 1, name: string) => {
  const p = await (await browser.newContext(phone)).newPage();
  await p.goto(`${base}/?join=${code}`);
  await p.locator('.team-picker button').nth(team).click();
  const input = p.locator('.team-name-input');
  if (await input.count()) await input.fill(name);
  await p.getByRole('button', {name: 'أنا جاهز للتحدي'}).click();
  await p.locator('.player-screen').waitFor();
  return p;
};
const green = await join(0, 'النسور'), orange = await join(1, 'الصقور');
await host.screenshot({path: `${out}/1-host-waiting.png`});
await host.getByRole('button', {name: /ابدأ الجولة/}).click();
await host.locator('.hex-cell:not(.disabled)').first().click();
await host.waitForTimeout(600);
await host.screenshot({path: `${out}/2-host-question.png`});
await green.locator('.buzzer.ready').waitFor();
await green.screenshot({path: `${out}/3-player-ready.png`});
await green.locator('.buzzer').click();
await host.getByRole('button', {name: 'صحيحة'}).waitFor();
await host.locator('.hm-answer').click();
await host.screenshot({path: `${out}/4-host-judge.png`});
await host.getByRole('button', {name: 'صحيحة'}).click();
await host.waitForTimeout(600);
await orange.screenshot({path: `${out}/5-player-after-correct.png`});
await host.screenshot({path: `${out}/6-host-next-letter.png`});
const small = await (await browser.newContext({...phone, viewport: {width: 320, height: 568}})).newPage();
await small.goto(`${base}/?join=${code}`);
await small.locator('.team-picker button').nth(0).click();
await small.getByRole('button', {name: 'أنا جاهز للتحدي'}).click();
await small.locator('.player-screen').waitFor();
await small.waitForTimeout(500);
await small.screenshot({path: `${out}/7-player-small-phone.png`});
await browser.close();
console.log('shots in', out);
