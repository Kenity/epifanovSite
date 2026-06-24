const API_BASE = window.location.origin;

function getToken() {
    return localStorage.getItem('authToken');
}

function setToken(token) {
    if (token) localStorage.setItem('authToken', token);
    else localStorage.removeItem('authToken');
}

function getUser() {
    const raw = localStorage.getItem('authUser');
    return raw ? JSON.parse(raw) : null;
}

function setUser(user) {
    if (user) localStorage.setItem('authUser', JSON.stringify(user));
    else localStorage.removeItem('authUser');
}

function logout() {
    setToken(null);
    setUser(null);
    window.location.href = 'login.html';
}

async function apiFetch(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...options.headers };
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch(`${API_BASE}${url}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.error || `Ошибка ${response.status}`);
    }
    return data;
}

function requireAuth(redirectTo = 'login.html') {
    if (!getToken()) {
        window.location.href = redirectTo;
        return false;
    }
    return true;
}

function requireAdmin() {
    if (!requireAuth()) return false;
    const user = getUser();
    if (!user || user.role !== 'admin') {
        window.location.href = 'index.html';
        return false;
    }
    return true;
}

function updateNavAuth() {
    const nav = document.getElementById('authNav');
    if (!nav) return;

    const user = getUser();
    if (user) {
        nav.innerHTML = `
            <span class="nav-user">${user.name || user.email}</span>
            <a href="profile.html" class="nav-link">Профиль</a>
            ${user.role === 'admin' ? '<a href="admin.html" class="nav-link">Админ</a>' : ''}
            <button id="logoutBtn" class="nav-btn">Выйти</button>
        `;
        document.getElementById('logoutBtn')?.addEventListener('click', logout);
    } else {
        nav.innerHTML = '<a href="login.html" class="nav-link">Войти</a>';
    }
}

document.addEventListener('DOMContentLoaded', updateNavAuth);
