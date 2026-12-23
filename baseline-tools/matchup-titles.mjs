import assert from 'node:assert/strict';

export async function checkMatchupTitles(panel) {
    const invalidMoves = await panel.locator('.raid-matchup-moves').evaluateAll(async headings => {
        if (!headings.length) return ['No movesets'];
        await document.fonts.ready;
        if (!document.fonts.check('20px Pokemon')) return ['Pokémon font unavailable'];
        const touch = matchMedia('(pointer:coarse), (max-width:600px)').matches;
        return headings.filter(heading => {
            const buttons = [...heading.querySelectorAll('button')];
            if (buttons.length !== 2) return true;
            const [fast, charged] = buttons.map(button => button.getBoundingClientRect());
            if (fast.right >= charged.left || fast.bottom <= charged.top || charged.bottom <= fast.top) return true;
            return buttons.some((button, index) => {
                const label = button.querySelector('.type-text');
                const role = GetTranslation(index ? 'terms.charged-move' : 'terms.fast-move');
                const style = label && getComputedStyle(label);
                return !label || !button.getAttribute('aria-description')?.startsWith(role)
                    || !style.fontFamily.startsWith('Pokemon')
                    || (label.matches('.bg-Ghost') && style.backgroundColor !== 'rgb(112, 88, 152)')
                    || (label.matches('.bg-Psychic') && style.backgroundColor !== 'rgb(248, 88, 136)')
                    || label.scrollWidth > label.clientWidth + 1
                    || (touch && button.offsetHeight < 44);
            });
        }).map(heading => heading.innerText);
    });
    assert.deepEqual(invalidMoves, [], 'Keep both move labels readable, accessible and side by side.');

    const problems = await panel.locator('.raid-point-group').evaluateAll(groups => {
        if (!groups.length) return ['No point groups'];
        return groups.flatMap(group => {
            const title = group.querySelector('.raid-point-description');
            const points = group.querySelector('.raid-points');
            const grid = group.querySelector('.raid-matchups');
            const style = getComputedStyle(title);
            const bounds = title.getBoundingClientRect();
            const values = points.getBoundingClientRect();
            const row = group.parentElement.getBoundingClientRect();
            const fits = title.checkVisibility() && points.checkVisibility()
                && bounds.height <= parseFloat(style.lineHeight) + 1
                && title.scrollWidth <= title.clientWidth + 1
                && bounds.left >= row.left - 1 && bounds.right <= row.right + 1
                && bounds.bottom <= values.top && values.bottom <= grid.getBoundingClientRect().top
                && parseFloat(style.fontSize) > parseFloat(getComputedStyle(points).fontSize);
            return fits ? [] : [title.innerText + ' ' + points.innerText];
        });
    });
    assert.deepEqual(problems, [], 'Each group needs a single-line title above a smaller point value and the bosses.');
}
