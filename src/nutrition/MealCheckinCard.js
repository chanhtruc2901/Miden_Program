(function (global) {
    'use strict';

    const PORTION_META = [
        { key: 'protein', icon: '🥩', label: 'Đạm nạc', unit: 'lòng bàn tay' },
        { key: 'carb', icon: '🍚', label: 'Tinh bột', unit: 'vốc tay khum' },
        { key: 'veggie', icon: '🥦', label: 'Rau củ', unit: 'nắm tay' },
        { key: 'fat', icon: '🥑', label: 'Chất béo', unit: 'ngón cái' }
    ];

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function formatPortion(val) {
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) return '0';
        const rounded = Math.round(num * 10) / 10;
        return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
    }

    function render(meal, logEntry) {
        const entry = logEntry || {};
        const done = !!entry.done;
        const swappedMediumFat = !!entry.swapMediumFat;
        const portions = meal && meal.portions ? meal.portions : {};
        const baseFat = Number(portions.fat) || 0;
        const effectiveFat = swappedMediumFat ? Math.max(0, Math.round((baseFat - 0.5) * 10) / 10) : baseFat;
        const hasProtein = (Number(portions.protein) || 0) > 0;

        const mainRows = PORTION_META.map(meta => {
            const rawVal = meta.key === 'fat' ? effectiveFat : (Number(portions[meta.key]) || 0);
            if (rawVal <= 0 && !(meta.key === 'fat' && swappedMediumFat && baseFat > 0)) return '';
            const label = (meta.key === 'protein' && swappedMediumFat) ? 'Đạm béo vừa' : meta.label;
            const fatAdjustedNote = (meta.key === 'fat' && swappedMediumFat && baseFat > 0)
                ? `<span class="nutri-portion-delta mono">-0,5</span>`
                : '';
            return `
                <div class="nutri-portion-row">
                    <span class="nutri-portion-icon" aria-hidden="true">${meta.icon}</span>
                    <span class="nutri-portion-label">${escapeHtml(label)}</span>
                    <span class="nutri-portion-value">
                        <span class="mono nutri-portion-num">${escapeHtml(formatPortion(rawVal))}</span>
                        <span class="nutri-portion-unit">${escapeHtml(meta.unit)}</span>
                        ${fatAdjustedNote}
                    </span>
                </div>
            `;
        }).filter(Boolean).join('');

        const extras = [];
        if ((Number(portions.fruit) || 0) > 0) {
            extras.push(`<span class="nutri-extra-pill"><span aria-hidden="true">🍎</span> <span class="mono">${escapeHtml(formatPortion(portions.fruit))}</span> vốc tay</span>`);
        }
        const dairyUnit = (meal && meal.dairyUnit) ? meal.dairyUnit : 'hộp/muỗng';
        if ((Number(portions.dairy) || 0) > 0) {
            extras.push(`<span class="nutri-extra-pill"><span aria-hidden="true">🥛</span> <span class="mono">${escapeHtml(formatPortion(portions.dairy))}</span> ${escapeHtml(dairyUnit)}</span>`);
        }
        const extrasHtml = extras.length > 0
            ? `<div class="nutri-extras-row">${extras.join('<span class="nutri-extra-dot" aria-hidden="true">•</span>')}</div>`
            : '';

        const swapBtnHtml = hasProtein ? `
            <button type="button"
                class="nutri-swap-toggle ${swappedMediumFat ? 'is-active' : ''}"
                data-action="toggle-swap"
                data-meal-id="${escapeHtml(meal.id)}"
                aria-pressed="${swappedMediumFat ? 'true' : 'false'}">
                ${swappedMediumFat ? 'Đang đổi đạm béo vừa' : 'Đổi đạm béo vừa?'}
            </button>
        ` : '';

        const swapAlertHtml = swappedMediumFat ? `
            <div class="nutri-swap-alert" role="status">
                <span aria-hidden="true">⚠️</span>
                <span>Đã đổi sang đạm béo vừa: nhớ <strong>bớt <span class="mono">0,5</span> ngón cái</strong> dầu/chất béo trong bữa này.</span>
            </div>
        ` : '';

        const mealIconHtml = meal && meal.icon ? `<span class="nutri-meal-icon" aria-hidden="true">${escapeHtml(meal.icon)}</span>` : '';

        return `
            <article class="card nutri-meal-card ${done ? 'is-done' : ''}" data-meal-id="${escapeHtml(meal.id)}">
                <div class="nutri-meal-head">
                    <div class="min-w-0">
                        <div class="nutri-meal-title-row">
                            ${mealIconHtml}
                            <h3 class="nutri-meal-title">${escapeHtml(meal.name || 'Bữa ăn')}</h3>
                            ${done ? `<span class="nutri-done-badge">Đã ăn</span>` : ''}
                        </div>
                        ${meal.subtitle ? `<p class="nutri-meal-sub">${escapeHtml(meal.subtitle)}</p>` : ''}
                    </div>
                    <button type="button"
                        class="nutri-check-btn ${done ? 'is-done' : ''}"
                        data-action="toggle-meal"
                        data-meal-id="${escapeHtml(meal.id)}"
                        aria-pressed="${done ? 'true' : 'false'}"
                        aria-label="${done ? 'Bỏ đánh dấu hoàn thành ' : 'Đánh dấu hoàn thành '}${escapeHtml(meal.name || 'bữa ăn')}">
                        <span class="nutri-check-icon" aria-hidden="true">${done ? '✓' : ''}</span>
                        <span>${done ? 'Xong' : 'Hoàn thành'}</span>
                    </button>
                </div>

                <div class="nutri-portions-list">
                    ${mainRows}
                    ${extrasHtml}
                </div>

                ${swapAlertHtml}

                ${hasProtein ? `<div class="nutri-meal-foot">${swapBtnHtml}</div>` : ''}
            </article>
        `;
    }

    const api = {
        PORTION_META,
        formatPortion,
        render
    };

    global.MealCheckinCard = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
