import assert from 'node:assert/strict';

export async function checkMatchupTitles(panel) {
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
