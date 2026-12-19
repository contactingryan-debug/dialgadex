import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const url = new URL(process.env.FORK_URL);
const options = {headless: true};
if (process.env.PLAYWRIGHT_PROXY) {
    const proxy = new URL(process.env.PLAYWRIGHT_PROXY);
    options.proxy = {server: proxy.origin, bypass: '<-loopback>,127.0.0.1,localhost'};
}
const browser = await chromium.launch(options);
try {
    for (const locale of ['en', 'es', 'fr']) {
        const page = await browser.newPage({
            locale, permissions: [], viewport: {width: 320, height: 568},
            ignoreHTTPSErrors: process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === '1'
        });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        url.search = '?strongest&t=Dragon&lang=' + locale;
        await page.goto(url.href, {waitUntil: 'domcontentloaded'});
        await page.waitForFunction(() => typeof str_pokemons !== 'undefined' &&
            str_pokemons[0]?.tier && translationMap?.pokedata, null, {timeout: 120000});
        const labels = await page.evaluate(() => translationMap['search-string']);
        const open = page.getByRole('button', {name: labels.title, exact: true});
        const dialog = page.getByRole('dialog', {name: labels.title});
        const close = dialog.getByRole('button', {name: labels.close});
        const copy = dialog.getByRole('button', {name: labels.copy, exact: true});
        const result = dialog.getByRole('textbox', {name: labels['result-title']});
        const status = dialog.getByRole('status');
        const press = key => page.keyboard.press(key);
        const focused = locator => locator.evaluate(e => e === document.activeElement);
        const setClipboard = mode => page.evaluate(mode => {
            // Never read or write the system clipboard.
            const writeText = text => {
                window.written = text;
                if (mode === 'blocked') return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
                if (mode === 'pending') return new Promise((resolve, reject) => {
                    window.finishCopy = success => success ? resolve() : reject(new Error('Denied'));
                });
                return Promise.resolve();
            };
            Object.defineProperty(navigator, 'clipboard', {configurable: true,
                value: mode === 'missing' ? undefined : {writeText}});
        }, mode);
        const checkFit = async () => {
            const overflow = await dialog.evaluate(el => {
                const box = el.getBoundingClientRect();
                const nodes = [el, ...el.querySelectorAll('.card-body, .settings-list, .card-header, #search-copy-status')];
                const clipped = [...el.querySelectorAll('.card-header, #search-string-copy, #search-copy-status')]
                    .map(node => node.getBoundingClientRect())
                    .some(rect => rect.top < box.top || rect.bottom > box.bottom);
                return clipped || box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight ||
                    nodes.some(n => n.scrollWidth > n.clientWidth + 1);
            });
            assert.equal(overflow, false, 'Search controls overflowed in ' + locale);
        };

        await open.press('Enter');
        assert.ok(await dialog.evaluate(el => el.matches(':modal')));
        assert.ok(await focused(copy));
        assert.ok((await result.inputValue()).length > 0);
        await checkFit();
        await close.focus();
        await press('Tab');
        const moves = dialog.getByRole('checkbox', {name: labels['incl-moves'], exact: true});
        const elite = dialog.getByRole('checkbox', {name: labels['elite-only']});
        assert.ok(await focused(moves));
        assert.ok(await elite.isDisabled());
        assert.ok(await moves.evaluate(el => getComputedStyle(el.nextElementSibling).outlineStyle !== 'none'));
        await press('Space');
        await press('Tab');
        assert.ok(await focused(elite));
        await press('Space');
        assert.ok(!await elite.isChecked());
        await press('Tab');
        const group = dialog.getByRole('radiogroup', {name: labels['min-tier']});
        assert.ok(await focused(group.getByRole('radio', {name: 'A'})));
        await press('ArrowLeft');
        const tier = group.getByRole('radio', {name: 'B'});
        assert.ok(await tier.isChecked());
        assert.ok(await tier.evaluate(el => getComputedStyle(el.parentElement).outlineStyle !== 'none'));
        await press('Tab');
        assert.ok(await focused(result));
        for (const mode of ['blocked', 'missing']) {
            await setClipboard(mode);
            await copy.press('Enter');
            assert.equal(await status.textContent(), labels['manual-copy']);
            assert.ok(await result.evaluate(el => el.readOnly && el === document.activeElement &&
                el.value.length && el.selectionStart === 0 && el.selectionEnd === el.value.length));
            await checkFit();
        }
        await setClipboard('pending');
        await copy.click();
        await tier.press('ArrowRight');
        await page.evaluate(() => window.finishCopy(true));
        assert.equal(await status.textContent(), '');
        await copy.click();
        await setClipboard('ok');
        await copy.click();
        await page.evaluate(() => window.finishCopy(false));
        assert.equal(await page.evaluate(() => window.written), await result.inputValue());
        assert.equal(await status.textContent(), labels.copied);
        assert.ok(await focused(copy));

        await setClipboard('pending');
        await copy.click();
        await press('Escape');
        await dialog.waitFor({state: 'hidden'});
        assert.ok(await focused(open));
        await open.press('Space');
        await page.evaluate(() => window.finishCopy(false));
        assert.ok(await focused(copy));
        assert.equal(await status.textContent(), '');
        await close.press('Enter');
        assert.ok(await focused(open));

        await page.setViewportSize({width: 1280, height: 800});
        await open.click();
        await checkFit();
        const box = await result.boundingBox();
        await page.mouse.move(box.x + 10, box.y + 10);
        await page.mouse.down();
        await page.mouse.move(5, 5, {steps: 4});
        await page.mouse.up();
        assert.ok(await dialog.isVisible(), 'Dragging a selection closed the dialog');
        await page.mouse.click(5, 5);
        await dialog.waitFor({state: 'hidden'});
        assert.ok(await focused(open));
        assert.deepEqual(errors, []);
        await page.close();
        console.log(locale, 'search controls, layout, copy recovery and focus passed');
    }
} finally {
    await browser.close();
}
