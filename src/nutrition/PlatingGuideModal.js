(function (global) {
    'use strict';

    const SWAP_GROUPS = [
        {
            key: 'carb',
            icon: '🍚',
            label: 'Tinh bột (1 vốc tay khum)',
            items: ['Cơm trắng / cơm gạo lứt', 'Khoai lang / khoai tây luộc', 'Yến mạch / bánh mì nguyên cám', 'Bún / phở / mì nui chín']
        },
        {
            key: 'protein',
            icon: '🥩',
            label: 'Đạm nạc (1 lòng bàn tay)',
            items: ['Ức gà / thịt nạc heo / thăn bò', 'Cá trắng (diêu hồng, basa phi lê)', 'Tôm / mực / đậu hũ trắng', '4–5 lòng trắng trứng hoặc 1 muỗng Whey']
        },
        {
            key: 'fat',
            icon: '🥑',
            label: 'Chất béo (1 ngón cái)',
            items: ['Dầu ô liu / dầu ăn (1 muỗng cà phê)', 'Bơ đậu phộng / bơ hạt', 'Hạnh nhân / óc chó / hạt điều', '1/4 trái bơ chín']
        },
        {
            key: 'veggie',
            icon: '🥦',
            label: 'Rau củ (1 nắm tay)',
            items: ['Bông cải xanh / cải ngọt / rau muống', 'Cà chua / dưa leo / xà lách', 'Bí đỏ / đậu que / măng tây', 'Nấm các loại (bào ngư, kim châm)']
        },
        {
            key: 'fruit',
            icon: '🍎',
            label: 'Trái cây (1 vốc tay)',
            items: ['1 trái táo / lê / cam vừa', '1 trái chuối nhỏ', '1 chén nhỏ dâu tây / việt quất', '1 lát dưa hấu / thanh long / ổi']
        }
    ];

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function ensureContainer() {
        let el = document.getElementById('nutriPlatingModal');
        if (!el) {
            el = document.createElement('div');
            el.id = 'nutriPlatingModal';
            el.className = 'hidden modal-backdrop';
            el.setAttribute('role', 'dialog');
            el.setAttribute('aria-modal', 'true');
            el.setAttribute('aria-labelledby', 'nutriPlatingTitle');
            el.addEventListener('click', function (e) {
                if (e.target === el) close();
            });
            document.body.appendChild(el);
        }
        return el;
    }

    function renderHtml() {
        const groupsHtml = SWAP_GROUPS.map(g => `
            <div class="nutri-swap-group">
                <div class="nutri-swap-title">
                    <span aria-hidden="true">${g.icon}</span>
                    <span>${escapeHtml(g.label)}</span>
                </div>
                <div class="nutri-swap-chips">
                    ${g.items.map(item => `<span class="nutri-swap-chip">${escapeHtml(item)}</span>`).join('')}
                </div>
            </div>
        `).join('');

        return `
            <div class="modal-sheet stack-md nutri-modal-sheet">
                <div class="nutri-modal-header">
                    <div class="min-w-0">
                        <p class="nutri-eyebrow">TRA CỨU NHANH</p>
                        <h3 id="nutriPlatingTitle" class="nutri-modal-title">Mẹo đo &amp; Đổi món</h3>
                    </div>
                    <button type="button" class="modal-close nutri-touch-target" aria-label="Đóng hướng dẫn" data-nutri-close="1">✕</button>
                </div>

                <div class="nutri-rule-card">
                    <div class="nutri-rule-badge">1</div>
                    <div class="min-w-0">
                        <p class="nutri-rule-heading">Plating Rule — Đo sau khi nấu chín</p>
                        <p class="nutri-rule-text">Luôn đo khẩu phần bằng bàn tay <strong>sau khi đồ ăn đã chín và bày lên đĩa</strong>, không ước lượng theo trọng lượng sống để hạn chế sai số.</p>
                    </div>
                </div>

                <div class="nutri-rule-card nutri-rule-amber">
                    <div class="nutri-rule-badge nutri-rule-badge-amber">2</div>
                    <div class="min-w-0">
                        <p class="nutri-rule-heading">Đổi Đạm béo vừa → Bớt béo</p>
                        <p class="nutri-rule-text">Khi đổi <span class="mono">1</span> phần <strong>Đạm nạc</strong> (ức gà / cá trắng) sang <strong>Đạm béo vừa</strong> (cá hồi, thịt bò, đùi gà, 2 trứng) → <strong>bớt <span class="mono">0.5</span> ngón cái</strong> dầu hoặc chất béo trong bữa đó.</p>
                    </div>
                </div>

                <div class="stack-sm">
                    <div class="nutri-rule-inline-title">
                        <span class="nutri-rule-badge nutri-rule-badge-sage">3</span>
                        <span class="nutri-rule-heading" style="margin:0;">Đổi món nhanh (5 nhóm chất)</span>
                    </div>
                    <div class="stack-sm">
                        ${groupsHtml}
                    </div>
                </div>

                <button type="button" class="btn btn-primary nutri-touch-target nutri-full-btn" data-nutri-close="1">Đã hiểu</button>
            </div>
        `;
    }

    function open() {
        const el = ensureContainer();
        el.innerHTML = renderHtml();
        el.querySelectorAll('[data-nutri-close]').forEach(btn => {
            btn.addEventListener('click', close);
        });
        el.classList.remove('hidden');
    }

    function close() {
        const el = document.getElementById('nutriPlatingModal');
        if (el) el.classList.add('hidden');
    }

    const api = {
        SWAP_GROUPS,
        renderHtml,
        open,
        close
    };

    global.PlatingGuideModal = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
