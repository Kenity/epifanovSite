document.addEventListener('DOMContentLoaded', async () => {
    if (!requireAdmin()) return;

    try {
        const stats = await apiFetch('/api/admin/stats');
        document.getElementById('statUsers').textContent = stats.users;
        document.getElementById('statRoutes').textContent = stats.routes;
        document.getElementById('statReviews').textContent = stats.reviews;
    } catch (err) {
        console.error(err);
    }

    loadAdminReviews();
    loadAdminUsers();
});

async function loadAdminReviews() {
    const container = document.getElementById('adminReviews');
    try {
        const reviews = await apiFetch('/api/admin/reviews');
        if (!reviews.length) {
            container.innerHTML = '<p class="empty-msg">Отзывов пока нет</p>';
            return;
        }
        container.innerHTML = reviews.map(r => `
            <div class="admin-item">
                <div class="admin-item-header">
                    <strong>${r.poi_name || r.poi_id}</strong>
                    <span class="badge">${r.poi_type === 'atm' ? 'Банкомат' : 'Отделение'}</span>
                </div>
                <div class="review-stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</div>
                <p>${escapeHtml(r.comment)}</p>
                <div class="admin-item-footer">
                    <small>${r.user_name || r.user_email} · ${new Date(r.created_at).toLocaleString('ru-RU')}</small>
                    <button class="btn-danger btn-sm" onclick="deleteReview(${r.id})">Удалить</button>
                </div>
            </div>
        `).join('');
    } catch (err) {
        container.innerHTML = `<p class="empty-msg error">${err.message}</p>`;
    }
}

async function loadAdminUsers() {
    const container = document.getElementById('adminUsers');
    try {
        const users = await apiFetch('/api/admin/users');
        container.innerHTML = `
            <table class="admin-table">
                <thead>
                    <tr><th>ID</th><th>Имя</th><th>Email</th><th>Роль</th><th>Дата</th><th></th></tr>
                </thead>
                <tbody>
                    ${users.map(u => `
                        <tr>
                            <td>${u.id}</td>
                            <td>${escapeHtml(u.name || '—')}</td>
                            <td>${escapeHtml(u.email)}</td>
                            <td><span class="badge ${u.role}">${u.role === 'admin' ? 'Админ' : 'Пользователь'}</span></td>
                            <td>${new Date(u.created_at).toLocaleDateString('ru-RU')}</td>
                            <td>${u.role !== 'admin' ? `<button class="btn-danger btn-sm" onclick="deleteUser(${u.id})">Удалить</button>` : ''}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    } catch (err) {
        container.innerHTML = `<p class="empty-msg error">${err.message}</p>`;
    }
}

async function deleteReview(id) {
    if (!confirm('Удалить этот отзыв?')) return;
    try {
        await apiFetch(`/api/reviews/${id}`, { method: 'DELETE' });
        loadAdminReviews();
        const stats = await apiFetch('/api/admin/stats');
        document.getElementById('statReviews').textContent = stats.reviews;
    } catch (err) {
        alert(err.message);
    }
}

async function deleteUser(id) {
    if (!confirm('Удалить пользователя и все его данные?')) return;
    try {
        await apiFetch(`/api/admin/users/${id}`, { method: 'DELETE' });
        loadAdminUsers();
        const stats = await apiFetch('/api/admin/stats');
        document.getElementById('statUsers').textContent = stats.users;
    } catch (err) {
        alert(err.message);
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
