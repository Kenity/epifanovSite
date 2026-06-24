document.addEventListener('DOMContentLoaded', async () => {
    if (!requireAuth()) return;

    const msgEl = document.getElementById('profileMsg');
    const form = document.getElementById('profileForm');

    try {
        const user = await apiFetch('/api/auth/me');
        setUser(user);
        updateNavAuth();
        document.getElementById('profileName').value = user.name || '';
        document.getElementById('profileEmail').value = user.email || '';
        document.getElementById('profilePhone').value = user.phone || '';
    } catch {
        logout();
        return;
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        msgEl.textContent = '';
        msgEl.className = 'form-msg';
        try {
            const updated = await apiFetch('/api/profile', {
                method: 'PUT',
                body: JSON.stringify({
                    name: document.getElementById('profileName').value,
                    email: document.getElementById('profileEmail').value,
                    phone: document.getElementById('profilePhone').value,
                    password: document.getElementById('profilePassword').value || undefined,
                    currentPassword: document.getElementById('profileCurrentPassword').value || undefined
                })
            });
            setUser(updated);
            updateNavAuth();
            document.getElementById('profilePassword').value = '';
            document.getElementById('profileCurrentPassword').value = '';
            msgEl.textContent = 'Данные сохранены';
            msgEl.className = 'form-msg success';
        } catch (err) {
            msgEl.textContent = err.message;
            msgEl.className = 'form-msg error';
        }
    });

    loadProfileHistory();
});

async function loadProfileHistory() {
    const list = document.getElementById('profileHistory');
    try {
        const data = await apiFetch('/api/history');
        if (!data.length) {
            list.innerHTML = '<li class="empty-msg">Маршрутов пока нет. Постройте маршрут на карте.</li>';
            return;
        }
        list.innerHTML = data.map(item => `
            <li class="history-item">
                <div class="history-item-main">
                    <strong>${item.target_name || 'Без названия'}</strong>
                    <span class="history-type">${item.target_type === 'atm' ? 'Банкомат' : item.target_type === 'office' ? 'Отделение' : ''}</span>
                </div>
                <div class="history-coords">
                    От: ${item.user_lat.toFixed(5)}, ${item.user_lon.toFixed(5)} →
                    До: ${item.target_lat.toFixed(5)}, ${item.target_lon.toFixed(5)}
                </div>
                <div class="history-footer">
                    <small>${new Date(item.created_at).toLocaleString('ru-RU')}</small>
                    <button class="btn-danger btn-sm" onclick="deleteHistoryItem(${item.id})">Удалить</button>
                </div>
            </li>
        `).join('');
    } catch (err) {
        list.innerHTML = `<li class="empty-msg error">${err.message}</li>`;
    }
}

async function deleteHistoryItem(id) {
    if (!confirm('Удалить запись из истории?')) return;
    try {
        await apiFetch(`/api/history/${id}`, { method: 'DELETE' });
        loadProfileHistory();
    } catch (err) {
        alert(err.message);
    }
}
