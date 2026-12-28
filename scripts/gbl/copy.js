// Only generated strings are saved, never anything read from the clipboard.
const $ = id => document.querySelector('#gbl-' + id);
const historyKey = 'palkiadex.gbl.copies.';
const progress = new Map();

function getCopies(view, key) {
    let state = progress.get(view);
    if (!state) {
        try { state = JSON.parse(sessionStorage.getItem(historyKey + view)); } catch { /* Optional. */ }
    }
    return new Set(state?.key === key && Array.isArray(state.copied) ? state.copied : []);
}

function saveCopies(view, key, copied) {
    const state = {key, copied:[...copied]};
    progress.set(view, state);
    try { sessionStorage.setItem(historyKey + view, JSON.stringify(state)); } catch { /* In-memory only. */ }
}

const icons = {
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/></svg>',
    done: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg>',
};

export function clearCopies() {
    $('searches').replaceChildren();
    $('status').textContent = '';
    $('tracker').hidden = true;
    $('reset').onclick = null;
}

export function displayCopies(settings, texts) {
    clearCopies();
    const view = settings.view;
    const family = view === 'families';
    const kind = view === 'review' ? 'Review' : 'Scan';
    const key = JSON.stringify([settings, texts]);
    const multiple = !family && texts.length > 1;
    const copied = multiple ? getCopies(view, key) : new Set();
    let reset = 0, feedback;
    for (const i of copied) if (!Number.isInteger(i) || i < 0 || i >= texts.length) copied.delete(i);
    const buttons = [];
    const tracker = $('tracker');
    tracker.hidden = !multiple;
    const bars = texts.map(() => document.createElement('i'));
    $('progress').replaceChildren(...bars);

    function update() {
        $('count').textContent = copied.size + ' of ' + texts.length + ' copied';
        $('reset').disabled = copied.size === 0;
        buttons.forEach(({button, label}, i) => {
            const done = copied.has(i);
            bars[i].classList.toggle('filled', done);
            button.classList.toggle('is-copied', done);
            button.innerHTML = done ? icons.done + 'Copied' : icons.copy + 'Copy';
            button.setAttribute('aria-label', (done ? 'Copy again, ' : 'Copy ') + label.toLowerCase());
        });
        if (multiple) saveCopies(view, key, copied);
    }

    $('reset').onclick = () => {
        reset++;
        copied.clear();
        update();
        $('status').textContent = 'Copy progress reset.';
    };

    texts.forEach((text, i) => {
        const label = family ? ['Show families', 'Hide families'][i]
            : kind + ' ' + (i + 1) + ' of ' + texts.length;
        const count = text.split('&', 1)[0].split(',').length;
        const item = document.createElement('div');
        item.className = 'gbl-part';
        item.innerHTML = '<button type="button" class="gbl-preview" aria-expanded="false">' +
            '<span class="gbl-number"></span><span><b></b><small></small></span>' +
            '<svg class="gbl-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg></button>' +
            '<button class="gbl-copy" type="button"></button>' +
            '<div class="gbl-manual" hidden><p>Use Select All and Copy if needed.</p>' +
            '<textarea readonly spellcheck="false" rows="4"></textarea></div>';
        const [toggle, button] = item.querySelectorAll('button');
        const manual = item.querySelector('.gbl-manual');
        const field = item.querySelector('textarea');
        manual.id = 'gbl-manual-' + i;
        toggle.setAttribute('aria-controls', manual.id);
        toggle.setAttribute('aria-label', 'View full search for ' + label);
        item.querySelector('.gbl-number').textContent = family ? ['+', '−'][i] : i + 1;
        item.querySelector('b').textContent = family ? label : (view === 'scan' ? 'IV scan' : 'Review') +
            (texts.length > 1 ? ' ' + (i + 1) : '');
        const detail = item.querySelector('small');
        if (!family) {
            const species = document.createElement('span');
            species.textContent = count + ' species · ';
            detail.append(species);
        }
        detail.append(text.length.toLocaleString('en-US') + ' characters');
        field.setAttribute('aria-label', label + ' search');
        field.value = text;
        field.onfocus = () => field.select();
        function reveal(open) {
            manual.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
        }
        toggle.onclick = () => reveal(manual.hidden);
        button.onclick = async () => {
            if (button.hasAttribute('aria-busy')) return;
            const attempt = reset;
            button.setAttribute('aria-busy', 'true');
            try {
                await navigator.clipboard.writeText(text);
                if (!item.isConnected || attempt !== reset) return;
                if (!multiple) {
                    copied.clear();
                    clearTimeout(feedback);
                    feedback = setTimeout(() => {
                        if (!item.isConnected) return;
                        copied.clear();
                        update();
                    }, 2500);
                }
                copied.add(i);
                update();
                reveal(false);
                $('status').textContent = label + ' copied.';
            } catch {
                if (!item.isConnected || attempt !== reset) return;
                copied.delete(i);
                update();
                reveal(true);
                const message = 'Copy manually using the selected text.';
                manual.querySelector('p').textContent = message;
                $('status').textContent = message;
                field.focus();
                field.select();
                field.setSelectionRange(0, text.length);
            } finally {
                button.removeAttribute('aria-busy');
            }
        };
        buttons.push({button, label});
        $('searches').append(item);
    });
    update();
}
