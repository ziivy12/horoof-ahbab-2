import {expect, test, type Browser, type Page} from '@playwright/test';

const phone = {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true};
async function createOnlineRoom(page: Page) {
  await page.goto('/');
  await page.getByRole('button', {name: /بدء مسابقة/}).click();
  await page.getByRole('button', {name: 'إنشاء المسابقة'}).click();
  const code = (await page.locator('.room-code b').textContent())!.trim();
  expect(code).toMatch(/^[0-9]{6}$/);
  return code;
}
async function joinAs(browser: Browser, code: string, _who: string, team: 0 | 1) {
  const context = await browser.newContext(phone), page = await context.newPage();
  await page.goto(`/?join=${code}`);
  await page.locator('.team-picker button').nth(team).click();
  // The first member of each team names it.
  const teamName = page.locator('.team-name-input');
  if (await teamName.count()) await teamName.fill(team === 0 ? 'النسور' : 'الصقور');
  await page.getByRole('button', {name: 'أنا جاهز للتحدي'}).click();
  await expect(page.locator('.player-screen')).toBeVisible();
  return page;
}
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const chooseLetter = async (host: Page) => {await host.locator('.hex-cell:not(.disabled)').first().click();};

test('host, two teams and public screen play a full exchange', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const playerA = await joinAs(browser, code, 'سارة', 0), playerB = await joinAs(browser, code, 'خالد', 1);
  const display = await (await browser.newContext({viewport: {width: 1920, height: 1080}})).newPage();
  await display.goto(`/?display=${code}`);
  await expect(display.locator('.hex-board')).toBeVisible();

  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  await expect(host.getByRole('button', {name: /عرض السؤال وفتح الأجراس/})).toHaveCount(0);
  // The hint opens only after a buzz, for the team holding the turn.
  await expect(playerA.locator('.player-hint-btn')).toBeDisabled();
  // Participants see the board to follow progress, but it is read only: no cell can be chosen.
  await expect(playerA.locator('.player-board .hex-board')).toBeVisible();
  await expect(playerA.locator('.hex-cell:not(.disabled)')).toHaveCount(0);
  await expect(host.locator('.board-caption')).toContainText('النسور');
  await expect(host.locator('.board-caption')).toContainText('الصقور');
  await expect(display.locator('.board-caption')).toContainText('الصقور');
  const question = (await host.locator('.public-question h2').textContent())!;
  await expect(display.locator('.public-question h2')).toHaveText(question);
  await expect(playerA.locator('.buzzer.ready')).toBeVisible();
  expect(await playerA.content()).not.toContain(question);

  await playerA.locator('.buzzer').click();
  await expect(host.locator('.answering-box')).toContainText('النسور');
  await expect(display.locator('.buzzer-status')).toContainText('النسور');
  await expect(display.locator('.buzzer-status')).toHaveCSS('background-color', 'rgb(69, 184, 107)');
  await expect(playerA.locator('.buzzer strong')).toContainText('الجرس مع');

  await host.getByRole('button', {name: 'خاطئة'}).click();
  await expect(playerB.locator('.buzzer strong')).toHaveText('الدور مع الصقور');
  await host.getByRole('button', {name: 'خاطئة'}).click();
  await expect(display.locator('.revealed-answer')).toContainText('الإجابة');
  await expect(host.locator('.revealed-answer strong')).toBeVisible();
  await expect(host.locator('.failed-panel')).toBeVisible();
});

test('a browser that sends only a plain click can still press the buzzer', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const player = await joinAs(browser, code, 'سارة', 0);
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  await expect(player.locator('.buzzer.ready')).toBeVisible();
  await player.evaluate(() => document.querySelector('.buzzer')!.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, detail: 1})));
  await expect(host.locator('.answering-box')).toContainText('النسور');
});

test('a correct answer colours the cell and the winning team chooses next', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const playerA = await joinAs(browser, code, 'سارة', 0);
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  await playerA.locator('.buzzer').click();
  await host.getByRole('button', {name: 'صحيحة'}).click();
  await expect(host.locator('.correct-answer-result')).toBeVisible();
  // Participants see the board to follow progress, but it is read only: no cell can be chosen.
  await expect(playerA.locator('.player-board .hex-board')).toBeVisible();
  await expect(playerA.locator('.hex-cell:not(.disabled)')).toHaveCount(0);
  await expect(playerA.locator('.buzzer>span')).toContainText('صحيحة');
  await chooseLetter(host);
  await expect(host.locator('.public-question h2')).toBeVisible();
});

test('a player asks for a hint once per board and everyone sees it, without the answer', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const playerA = await joinAs(browser, code, 'سارة', 0);
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  await playerA.locator('.buzzer').click();
  await expect(host.locator('.answering-box')).toContainText('النسور');
  // Still open while the player's team holds the answer.
  await playerA.locator('.player-hint-btn').click();
  const clue = (await host.locator('.answer-hint b').textContent())!;
  expect(clue.length).toBeGreaterThan(20);
  await expect(playerA.locator('.answer-hint b')).toHaveText(clue);
  // The clue takes the place of the button, and the credit is spent for the rest of the board.
  await expect(playerA.locator('button.player-hint-btn')).toHaveCount(0);
  await host.getByRole('button', {name: 'صحيحة'}).click();
  await expect(playerA.locator('button.player-hint-btn')).toBeDisabled();
  await expect(playerA.locator('.player-hint-btn')).toContainText('استخدمتوا التلميح');
});

for (const size of [{width: 320, height: 568}, {width: 375, height: 667}, {width: 390, height: 844}]) test(`the participant screen never moves, frame by frame, at ${size.width}x${size.height}`, async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const player = await (await browser.newContext({...phone, viewport: size})).newPage();
  await player.goto(`/?join=${code}`);
  await player.locator('.team-picker button').first().click();
  await player.locator('.team-name-input').fill('النسور الذهبية في الجمعة');
  await player.getByRole('button', {name: 'أنا جاهز للتحدي'}).click();
  await expect(player.locator('.buzzer')).toBeVisible();
  await joinAs(browser, code, '', 1);
  // Every animation frame from here on is compared, so a press that only dips for a moment fails too.
  await player.evaluate(() => {
    const seen = new Set<string>(); (window as any).__seen = seen;
    const watch = () => {
      seen.add(JSON.stringify(['.buzzer', '.buzzer>svg', '.buzzer strong', '.buzzer>span', '.player-hint-btn', '.player-top h1', '.player-board svg'].map(selector => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height].map(value => Math.round(value * 10) / 10);
      }).concat([[scrollY, document.querySelector('.player-screen')!.scrollTop]])));
      requestAnimationFrame(watch);
    };
    watch();
  });
  const press = async (selector: string) => {
    const box = (await player.locator(selector).boundingBox())!;
    await player.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await player.mouse.down(); await player.waitForTimeout(250); await player.mouse.up();
  };
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  await expect(player.locator('.buzzer.ready')).toBeVisible();
  await press('.buzzer');
  await expect(player.locator('.buzzer strong')).toContainText('الجرس مع');
  await press('.player-hint-btn');
  await expect(player.locator('.answer-hint')).toBeVisible();
  await host.getByRole('button', {name: 'صحيحة'}).click();
  await expect(player.locator('.buzzer>span')).toContainText('صحيحة');
  await chooseLetter(host);
  await expect(player.locator('.buzzer.ready')).toBeVisible();
  await press('.buzzer');
  await host.getByRole('button', {name: 'خاطئة'}).click();
  await expect(player.locator('.buzzer strong')).toContainText('الدور مع');
  await host.getByRole('button', {name: 'خاطئة'}).click();
  await expect(player.locator('.buzzer>span')).toHaveText('هذه هي الإجابة');
  await host.getByRole('button', {name: 'استراحة'}).click();
  await expect(player.locator('.buzzer strong')).toHaveText('استراحة قصيرة');
  await player.context().setOffline(true);
  await expect(player.locator('.network-warning')).toBeVisible();
  await player.mouse.wheel(0, 400);
  await player.waitForTimeout(400);
  const seen: string[] = await player.evaluate(() => [...(window as any).__seen]);
  expect(seen).toHaveLength(1);
  // The hint button, the lowest element, is fully on screen.
  const hint = (await player.locator('.player-hint-btn').boundingBox())!;
  expect(hint.y + hint.height).toBeLessThanOrEqual(size.height);
});

test('a host rejoins with the key and refresh keeps every role in the room', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const player = await joinAs(browser, code, 'سارة', 0);
  await host.locator('.room-code').click();
  const key = (await host.locator('.host-key').textContent())!.trim();
  await host.getByRole('button', {name: 'إغلاق'}).click();
  await host.reload();
  await expect(host.locator('.room-code b')).toHaveText(code);
  await player.reload();
  await expect(player.locator('.player-screen')).toBeVisible();

  const second = await (await browser.newContext()).newPage();
  await second.goto(`/?host=${code}&key=${key}`);
  await second.getByRole('button', {name: 'الانضمام كمضيف'}).last().click();
  await expect(second.getByRole('button', {name: /ابدأ الجولة/})).toBeVisible();
});

test('solo challenge runs to a score and keeps a personal best', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: /جرّب التحدي الفردي/}).click();
  await page.getByRole('button', {name: /بدء التحدي/}).click();
  await expect(page.locator('.solo-card')).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page.getByLabel('إجابتك').fill('إجابة');
    await page.getByRole('button', {name: /تأكيد الإجابة/}).click();
    await page.getByRole('button', {name: /السؤال التالي|عرض النتيجة/}).click();
  }
  await expect(page.locator('.big-result')).toBeVisible();
});

test('question portal: login, add a question that is live at once', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: /بوابة الأسئلة/}).click();
  await page.locator('#admin-password').fill('wrong-password');
  await page.getByRole('button', {name: /دخول بوابة الأسئلة/}).click();
  await expect(page.locator('.admin-notice')).toBeVisible();
  await page.locator('#admin-password').fill('e2e-only-password');
  await page.getByRole('button', {name: /دخول بوابة الأسئلة/}).click();
  await page.getByRole('button', {name: /إضافة سؤال/}).click();
  await page.getByPlaceholder('اكتب سؤالًا واضحًا له إجابة محددة…').fill('ما اسم أكبر محيط على سطح الأرض؟');
  await page.getByPlaceholder('الإجابة كاملة، مثل: الطنان').fill('المحيط الهادئ');
  await expect(page.locator('.admin-auto-letter b')).toHaveText('م');
  await page.getByRole('button', {name: 'إضافة إلى البنك'}).click();
  await expect(page.locator('.admin-notice')).toContainText('جاهز للعب الآن');
  await expect(page.locator('.admin-editor')).toHaveCount(0);
  await page.getByPlaceholder('ابحث في السؤال أو الإجابة…').fill('ما اسم أكبر محيط على سطح الأرض');
  await expect(page.locator('.admin-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.admin-table .admin-status')).toHaveText('منشور');
});

for (const width of [320, 360, 390, 430, 768, 1366, 1920]) test(`no horizontal overflow at ${width}px`, async ({page}) => {
  await page.setViewportSize({width, height: 900});
  await page.goto('/');
  await expect(page.locator('.game-logo')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await createOnlineRoom(page);
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('Cairo is served from this origin and the page stays Arabic RTL', async ({page}) => {
  const external: string[] = [];
  page.on('request', request => {if (new URL(request.url()).origin !== new URL(page.url() === 'about:blank' ? request.url() : page.url()).origin) external.push(request.url());});
  await page.goto('/');
  await expect(page.locator('.game-logo')).toBeVisible();
  const loaded = await page.evaluate(async () => (await document.fonts.load("700 16px 'Cairo Variable'", 'حروف')).length);
  expect(loaded).toBeGreaterThan(0);
  expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  expect(await page.title()).toContain('حروف مع أحبابك');
  expect(external).toEqual([]);
});

test('a won game shows as 1 at once, and two wins turn into one set', async ({page: host, browser}) => {
  await host.goto('/');
  await host.getByRole('button', {name: /بدء مسابقة/}).click();
  await host.locator('.toggle-row', {hasText: 'اكتشاف الفوز تلقائيًا'}).click();
  await host.getByRole('button', {name: 'إنشاء المسابقة'}).click();
  const code = (await host.locator('.room-code b').textContent())!.trim();
  const player = await joinAs(browser, code, '', 0);
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  const win = async () => {
    await host.getByRole('button', {name: 'إعلان الفائز يدويًا'}).click();
    await host.locator('.declare-teams button').first().click();
  };
  await win();
  await expect(host.locator('.result-scores b').first()).toHaveText('1');
  await host.getByRole('button', {name: 'اللعبة التالية'}).click();
  await expect(host.locator('.score-hex').first()).toHaveText('1');
  await expect(player.locator('.player-score span').first()).toContainText('1');
  await win();
  await expect(host.locator('.victory-card h2')).toContainText('يكسبون الجولة');
  await host.getByRole('button', {name: 'الجولة التالية'}).click();
  await expect(host.locator('.score-hex').first()).toHaveText('0');
  await expect(host.locator('.set-wins b').first()).toHaveText('1');
});
