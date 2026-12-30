/* Optional per-form +move projections. GPL-3.0. No DOM dependencies. */
let projectedPlusMoveCache = new Map();

function GetProjectedPlusMove(name) { return projectedPlusMoveCache.get(name); }
function GetProjectedPlusMoveById(id) {
    return [...projectedPlusMoveCache.values()].find(move => move.id === id);
}

// The training target is permanent raid power, never a scaled move or a
// calculator result. Center the two predictors before solving least squares.
function FitPlusMoveModel(assignments) {
    const rows = [];
    const seen = new Set();
    for (const r of assignments) {
        if (!r.move?.endsWith('+') || r.hypothesis || !Number.isSafeInteger(r.publishedPower) ||
            r.publishedPower <= 0 || !Number.isSafeInteger(r.referenceAttack) || r.referenceAttack <= 0 ||
            !Number.isSafeInteger(r.referenceDuration) || r.referenceDuration <= 0) continue;
        const keys = [r.id + '/' + r.form, r.move];
        if (r.gameMoveId) keys.push(r.gameMoveId);
        if (keys.some(k => seen.has(k))) continue;
        for (const key of keys) seen.add(key);
        rows.push({attack:r.referenceAttack, seconds:r.referenceDuration / 1000, power:r.publishedPower});
    }
    if (rows.length < 3) return null;
    const mean = field => rows.reduce((sum,r) => sum + r[field],0) / rows.length;
    const attack = mean('attack'), seconds = mean('seconds'), power = mean('power');
    let aa = 0, tt = 0, at = 0, ap = 0, tp = 0;
    for (const row of rows) {
        const a = row.attack - attack, t = row.seconds - seconds, p = row.power - power;
        aa += a*a;
        tt += t*t;
        at += a*t;
        ap += a*p;
        tp += t*p;
    }
    const det = aa*tt - at*at;
    if (!(det > Number.EPSILON * aa*tt * rows.length)) return null;
    const attackCoefficient = (ap*tt - tp*at) / det;
    const durationCoefficient = (tp*aa - ap*at) / det;
    const intercept = power - attackCoefficient*attack - durationCoefficient*seconds;
    if (![intercept, attackCoefficient, durationCoefficient].every(Number.isFinite)) return null;
    return {count:rows.length, model:{intercept, attackCoefficient, durationCoefficient, roundTo:5}};
}

// Rebuild from the reviewed file on each import. Scheduled and waiting
// attacks already have an exact announcement and Game Master power match.
// Nothing here can grant a move, form, Super Max bonus or raid to the roster.
function BuildPlusMovePredictions(saved, origin, roster, announced) {
    const predictions = structuredClone(saved);
    const reviews = origin.kind === 'master' ? origin.releaseReviews || [] : [];
    const accepted = new Map();
    for (const review of reviews) {
        // The evidence for a permanent power can outlast a launch check
        // or an event boost. Other holds and withdrawals invalidate it.
        const waiting = review.status === 'Needs review' && (
            review.awaitingProof === true && review.reason === 'Awaiting post-start confirmation' ||
            review.powerInputs && ['Conflicting permanent Mega power', 'Official news incomplete',
                'Awaiting post-start confirmation', 'Awaiting form learnset',
                'Waiting for matching form, assignment or raid checks'].includes(review.reason));
        const existing = review.powerOnly && review.powerInputs && review.status === 'Announced' && !review.reason;
        if (review.kind !== 'mega' || review.hold || review.fast || !review.baseMove || !review.type ||
            (!existing && !waiting && (review.reason || !['Live','Scheduled'].includes(review.status))) ||
            !/^\d+\/Mega[YZ]?$/.test(review.key) || !review.move?.endsWith('+') ||
            !Number.isSafeInteger(review.power) || review.power <= 0 ||
            ![review.move.slice(0,-1), review.move.slice(0,-1) + ' ' + review.type].includes(review.baseMove)) continue;
        const old = accepted.get(review.key);
        if (old === null || old && ['move','type','baseMove','name','power'].some(k => old[k] !== review[k]))
            accepted.set(review.key, null);
        else accepted.set(review.key, review);
    }
    for (const [key,review] of accepted) {
        if (!review) continue;
        const prior = predictions.assignments.find(r => PokemonDataKey(r) === key);
        if (prior?.publishedPower != null || (prior?.move === review.move && prior.type !== review.type)) continue;
        const owner = roster.find(p => PokemonDataKey(p) === key) || announced.find(p => PokemonDataKey(p) === key);
        if (owner?.name !== review.name) continue;
        const rule = {id:owner.id, form:owner.form, pokemon:review.name, move:review.move, publishedPower:review.power,
            type:review.type, baseMove:review.baseMove, hypothesis:false,
            // A legacy packet may supply a power without the matched inputs.
            // Never substitute the preview owner's stats in a training row.
            referenceAttack:review.powerInputs?.attack,
            referenceDuration:review.powerInputs?.durationMs ?? prior?.referenceDuration,
            assignmentEvidence:review.status === 'Live' ? 'Official — released' : 'Official — announced',
            registryRow:prior?.registryRow ?? 10000 + predictions.assignments.length,
            sources:['https://www.pokemongo.com/en/news/' + review.slug]};
        if (prior) Object.assign(prior,rule);
        else predictions.assignments.push(rule);
    }
    const fit = FitPlusMoveModel(predictions.assignments);
    if (fit) {
        predictions.model = fit.model;
        predictions.calibrationCount = fit.count;
    }
    return predictions;
}

function PredictPlusMovePower(attack, durationMs, model) {
    model ||= typeof jb_plus_predictions !== 'undefined' ? jb_plus_predictions?.model : null;
    if (!model || !Number.isFinite(attack) || !Number.isFinite(durationMs)) return NaN;
    const raw = model.intercept + model.attackCoefficient * attack
        + model.durationCoefficient * durationMs / 1000;
    return Math.round(raw / model.roundTo) * model.roundTo;
}

function GetPlusMoveRule(pokemon) {
    return typeof jb_plus_predictions !== 'undefined' && jb_plus_predictions?.assignments
        ?.find(rule => PokemonAuditRuleMatches(rule, pokemon));
}

function GetPlusMoveProjectionInfo(pokemon, includeUnreleased = false) {
    const rule = GetPlusMoveRule(pokemon);
    if (!rule) return null;
    if (!rule.move) return {rule, status: 'unassigned'};
    const source = jb_cm.find(move => !move._plus_projection && move.mega_temp
        && move.name.replace(/ Plus$/, '+') === rule.move && move.type === rule.type
        && move.power > 0 && move.duration > 0 && move.energy_delta < 0);
    const correction = source?._basePowerReview?.power === source?.power && source?._basePowerReview
        || (source?._powerCorrection && jb_audit_manifest.chargedMoveCorrections
            .find(entry => entry.key === source._powerCorrection && entry.power === source.power));
    const sourceKind = correction ? 'corrected' : 'source';
    const originalTemp = pokemon._plusProjections?.originalTemp || pokemon.temp_cm || [];
    if (source && originalTemp.includes(source.name))
        return {rule, status: 'source', move: source, powerKind: sourceKind, correction};
    const parent = jb_cm.find(move => !move._plus_projection && move.name === rule.baseMove && move.type === rule.type);
    const duration = source?.duration || parent?.duration || rule.referenceDuration;
    const power = source?.power ?? rule.publishedPower ?? PredictPlusMovePower(pokemon.stats?.baseAttack, duration);
    if (!(duration > 0 && power > 0)) return {rule, status: 'incomplete'};
    const name = `${rule.move} [forecast:${PokemonDataKey(pokemon)}]`;
    const definition = {
        ...(source || parent), id: 1000000 + rule.registryRow, name, type: rule.type, power, duration,
        energy_delta: source?.energy_delta ?? -jb_plus_predictions.energy,
        mega_temp: true, _plus_projection: true, projection_label: rule.move,
        projection_base_id: parent?.id, projection_for: PokemonDataKey(pokemon),
        projection_power_kind: source ? sourceKind : rule.publishedPower != null ? 'published' : 'estimated',
        projection_hypothesis: rule.hypothesis,
        projection_inputs: {attack: pokemon.stats?.baseAttack, durationMs: duration}
    };
    const move = projectedPlusMoveCache.get(name) || {};
    Object.assign(move, definition);
    projectedPlusMoveCache.set(name, move);
    // A forecast must not turn placeholder base learnsets into usable data.
    const usable = GetPokemonDataQuality({...pokemon, temp_cm: originalTemp}).usable;
    return {rule, move, powerKind: move.projection_power_kind, correction,
        status: !usable ? 'incomplete' : includeUnreleased ? 'applied' : 'off'};
}

// Preview definitions can be known before a learnset is confirmed. Only a
// reviewed assignment may change a form, and only inside an Unreleased scope.
function ScopedMoveDefinitions(moves, fast, includeUnreleased) {
    const result = moves.filter(move => !move._unreleased && !move._plus_projection);
    if (includeUnreleased && typeof jb_future_moves !== 'undefined') {
        for (const move of jb_future_moves)
            if ((move.energy_delta > 0) === fast) result.push(move);
    }
    return result;
}

function StripPlusMoveProjections(roster) {
    for (const pokemon of roster) {
        if (pokemon._futureOriginal) {
            for (const [field, original] of Object.entries(pokemon._futureOriginal)) {
                if (original === undefined) delete pokemon[field];
                else pokemon[field] = original;
            }
            delete pokemon._futureOriginal;
        }
        const original = pokemon._plusProjections;
        if (!original) continue;
        if (original.hadTemp) pokemon.temp_cm = [...original.originalTemp];
        else delete pokemon.temp_cm;
        delete pokemon._plusProjections;
    }
    return roster;
}

function ApplyPlusMoveProjections(roster, register = false) {
    StripPlusMoveProjections(roster);
    const future = typeof jb_future_moves !== 'undefined' ? [...jb_future_moves] : [];
    // Existing attacks may be new only for one owner. Leave other owners intact.
    if (typeof jb_data_origin !== 'undefined') for (const r of jb_data_origin?.releaseReviews || []) {
        if (r.kind === 'move' && !r.reviewed && (r.status === 'Scheduled' || r.awaitingProof) && r.field)
            future.push({name:r.move, previewFor:r.key, previewField:r.field});
    }
    if (future.length) {
        const byForm = new Map(roster.map(p => [PokemonDataKey(p), p]));
        for (const move of future) {
            const pokemon = byForm.get(move.previewFor);
            const field = move.previewField;
            if (!pokemon || !['cm', 'elite_cm', 'fm', 'elite_fm'].includes(field)
                    || pokemon[field]?.includes(move.name)) continue;
            pokemon._futureOriginal ||= {};
            if (!Object.hasOwn(pokemon._futureOriginal, field)) pokemon._futureOriginal[field] = pokemon[field];
            pokemon[field] = [...(pokemon[field] || []), move.name];
        }
    }
    if (typeof jb_plus_predictions === 'undefined' || !jb_plus_predictions) return roster;
    for (const pokemon of roster) {
        if (!IsMegaPrimalUltraForm(pokemon)) continue;
        const info = GetPlusMoveProjectionInfo(pokemon, true);
        if (info?.status !== 'applied') continue;
        pokemon._plusProjections = {hadTemp: Object.hasOwn(pokemon, 'temp_cm'), originalTemp: [...(pokemon.temp_cm || [])]};
        pokemon.temp_cm = [...new Set([...(pokemon.temp_cm || []), info.move.name])];
        if (register && !jb_cm.some(move => move.name === info.move.name)) jb_cm.push(info.move);
    }
    return roster;
}

function RefreshPlusMoveProjections(includeUnreleased) {
    if (typeof jb_pkm === 'undefined' || !Array.isArray(jb_pkm)
            || typeof jb_cm === 'undefined' || !Array.isArray(jb_cm)) return;
    StripPlusMoveProjections(jb_pkm);
    jb_cm = ScopedMoveDefinitions(jb_cm, false, includeUnreleased);
    if (typeof jb_fm !== 'undefined' && Array.isArray(jb_fm))
        jb_fm = ScopedMoveDefinitions(jb_fm, true, includeUnreleased);
    if (includeUnreleased) ApplyPlusMoveProjections(jb_pkm, true);
}

function PlusMoveProjectionSummary(move) {
    const rule = jb_plus_predictions.assignments.find(rule => PokemonDataKey(rule) === move.projection_for);
    const summary = FormatTranslation('plus-moves.summary', {
        pokemon: rule?.pokemon || move.projection_for,
        kind: GetTranslation('plus-moves.power-' + move.projection_power_kind),
        power: move.power, energy: Math.abs(move.energy_delta), seconds: move.duration / 1000
    });
    const inputs = move.projection_power_kind === 'estimated'
        ? ' ' + FormatTranslation('plus-moves.inputs', {attack: move.projection_inputs.attack, seconds: move.duration / 1000}) : '';
    const calibration = inputs && jb_plus_predictions.calibrationCount
        ? ' ' + FormatTranslation('plus-moves.calibration', {count: jb_plus_predictions.calibrationCount}) : '';
    return summary + inputs + calibration + (move.projection_hypothesis ? ' ' + GetTranslation('plus-moves.hypothesis') : '');
}
