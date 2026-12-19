// Kanto Diglett evolves into DUGTRIO_NORMAL. The December 2018 update
// changed its Defense to 136 but left the unqualified template at 134.
// Ignore only that precise legacy record, never a new disagreement.
export function legacyDugtrio(records) {
    const id = 'V0051_POKEMON_DUGTRIO';
    const pair = records.filter(({data}) => data?.templateId === id || data?.templateId === id + '_NORMAL');
    if (pair.length !== 2) return;
    const match = (template, form, defense) => pair.find(({data}) => {
        const p = data.pokemonSettings;
        return data.templateId === template && p?.pokemonId === 'DUGTRIO' && p.form === form
            && p.type === 'POKEMON_TYPE_GROUND' && !p.type2 && p.stats?.baseAttack === 167
            && p.stats.baseDefense === defense && p.stats.baseStamina === 111;
    });
    if (match(id + '_NORMAL', 'DUGTRIO_NORMAL', 136)) return match(id, undefined, 134)?.data;
}
