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
async function joinAs(browser: Browser, code: string, name: string, team: 0 | 1) {
  const context = await browser.newContext(phone), page = await context.newPage();
  await page.goto(`/?join=${code}`);
  await page.getByPlaceholder('ما اسمك؟').fill(name);
  await page.locator('.team-picker button').nth(team).click();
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
  await expect(playerA.locator('.player-category-help')).toBeVisible();
  const question = (await host.locator('.public-question h2').textContent())!;
  await expect(display.locator('.public-question h2')).toHaveText(question);
  await expect(playerA.locator('.buzzer.ready')).toBeVisible();
  expect(await playerA.content()).not.toContain(question);

  await playerA.locator('.buzzer').click();
  await expect(host.locator('.answering-box')).toContainText('سارة');
  await expect(display.locator('.buzzer-status')).toContainText('سارة');
  await expect(playerA.locator('.buzzer strong')).toHaveText('أنت الأسرع!');

  await host.getByRole('button', {name: 'خاطئة'}).click();
  await expect(playerB.locator('.buzzer strong')).toHaveText('دور فريقك الآن');
  await host.getByRole('button', {name: 'خاطئة'}).click();
  await expect(display.locator('.revealed-answer')).toContainText('الإجابة');
  await expect(host.locator('.failed-panel')).toBeVisible();
});

test('a browser that sends only a plain click can still press the buzzer', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const player = await joinAs(browser, code, 'سارة', 0);
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  await expect(player.locator('.buzzer.ready')).toBeVisible();
  await player.evaluate(() => document.querySelector('.buzzer')!.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, detail: 1})));
  await expect(host.locator('.answering-box')).toContainText('سارة');
});

test('a correct answer colours the cell and the winning team chooses next', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const playerA = await joinAs(browser, code, 'سارة', 0);
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  await playerA.locator('.buzzer').click();
  await host.getByRole('button', {name: 'صحيحة'}).click();
  await expect(host.locator('.correct-answer-result')).toBeVisible();
  await expect(playerA.locator('.player-board')).toBeVisible();
  await playerA.locator('.player-board .hex-cell:not(.disabled)').first().click();
  await expect(host.locator('.public-question h2')).toBeVisible();
});

test('a player requests category help and the host applies it', async ({page: host, browser}) => {
  const code = await createOnlineRoom(host);
  const playerA = await joinAs(browser, code, 'سارة', 0);
  await host.getByRole('button', {name: /ابدأ الجولة/}).click();
  await chooseLetter(host);
  const first = await host.locator('.public-question h2').textContent();
  await playerA.getByRole('button', {name: 'طلب اختيار فئة'}).click();
  await expect(host.locator('.category-help-pending')).toBeVisible();
  await expect(playerA.locator('.buzzer.ready')).toHaveCount(0);
  await host.locator('.category-help-pending select').selectOption({index: 1});
  await host.getByRole('button', {name: /اختيار الفئة وعرض السؤال/}).click();
  await expect(host.locator('.public-question h2')).not.toHaveText(first!);
  await expect(playerA.locator('.buzzer.ready')).toBeVisible();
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

test('question portal: login, create, publish', async ({page}) => {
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
  await page.locator('.admin-editor select').first().selectOption('م');
  await page.getByPlaceholder('أضف مرجعًا أو ملاحظة تساعد المراجع').fill('فحص آلي');
  await page.getByRole('button', {name: 'حفظ التعديلات'}).click();
  await page.getByRole('button', {name: /نشر النسخة المحفوظة/}).click();
  await expect(page.locator('.admin-editor-meta')).toContainText('منشور');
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
