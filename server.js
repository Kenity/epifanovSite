const express = require('express');
const cors = require('cors');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'bank-navigator-secret-key-2024';
const DB_PATH = path.join(__dirname, 'bank.db');

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
        console.error('Ошибка открытия базы:', err.message);
        process.exit(1);
    }
    console.log('База данных подключена:', DB_PATH);
    initDatabase();
});

function initDatabase() {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            name TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            role TEXT DEFAULT 'user' CHECK(role IN ('user', 'admin')),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS route_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            user_lat REAL NOT NULL,
            user_lon REAL NOT NULL,
            target_lat REAL NOT NULL,
            target_lon REAL NOT NULL,
            target_name TEXT DEFAULT '',
            target_type TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            poi_id TEXT NOT NULL,
            poi_name TEXT DEFAULT '',
            poi_type TEXT DEFAULT '',
            rating INTEGER DEFAULT 5 CHECK(rating >= 1 AND rating <= 5),
            comment TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`);

        db.get('SELECT COUNT(*) as cnt FROM users WHERE role = ?', ['admin'], (err, row) => {
            if (!err && row.cnt === 0) {
                const hash = bcrypt.hashSync('admin123', 10);
                db.run(
                    'INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)',
                    ['admin@bank.ru', hash, 'Администратор', 'admin'],
                    () => console.log('Создан администратор: admin@bank.ru / admin123')
                );
            }
        });
    });
}

function authMiddleware(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Требуется авторизация' });
    }
    try {
        req.user = jwt.verify(header.slice(7), JWT_SECRET);
        next();
    } catch {
        res.status(401).json({ error: 'Недействительный токен' });
    }
}

function adminMiddleware(req, res, next) {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Доступ только для администратора' });
    }
    next();
}

function dbGet(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
    });
}

function dbAll(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
    });
}

function dbRun(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
            if (err) reject(err);
            else resolve({ id: this.lastID, changes: this.changes });
        });
    });
}

// --- Auth ---

app.post('/api/auth/register', async (req, res) => {
    try {
        const { email, password, name, phone } = req.body;
        if (!email || !password) {
            return res.status(400).json({ error: 'Email и пароль обязательны' });
        }
        if (password.length < 6) {
            return res.status(400).json({ error: 'Пароль должен быть не менее 6 символов' });
        }
        const existing = await dbGet('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
        if (existing) {
            return res.status(409).json({ error: 'Пользователь с таким email уже существует' });
        }
        const hash = bcrypt.hashSync(password, 10);
        const result = await dbRun(
            'INSERT INTO users (email, password_hash, name, phone) VALUES (?, ?, ?, ?)',
            [email.toLowerCase(), hash, name || '', phone || '']
        );
        const user = await dbGet('SELECT id, email, name, phone, role FROM users WHERE id = ?', [result.id]);
        const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
        res.status(201).json({ token, user });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ error: 'Email и пароль обязательны' });
        }
        const user = await dbGet('SELECT * FROM users WHERE email = ?', [email.toLowerCase()]);
        if (!user || !bcrypt.compareSync(password, user.password_hash)) {
            return res.status(401).json({ error: 'Неверный email или пароль' });
        }
        const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
        res.json({
            token,
            user: { id: user.id, email: user.email, name: user.name, phone: user.phone, role: user.role }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/auth/me', authMiddleware, async (req, res) => {
    try {
        const user = await dbGet('SELECT id, email, name, phone, role, created_at FROM users WHERE id = ?', [req.user.id]);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
        res.json(user);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Profile ---

app.put('/api/profile', authMiddleware, async (req, res) => {
    try {
        const { name, phone, email, password, currentPassword } = req.body;
        const user = await dbGet('SELECT * FROM users WHERE id = ?', [req.user.id]);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        let newEmail = user.email;
        if (email && email.toLowerCase() !== user.email) {
            const taken = await dbGet('SELECT id FROM users WHERE email = ? AND id != ?', [email.toLowerCase(), user.id]);
            if (taken) return res.status(409).json({ error: 'Email уже занят' });
            newEmail = email.toLowerCase();
        }

        let newHash = user.password_hash;
        if (password) {
            if (!currentPassword || !bcrypt.compareSync(currentPassword, user.password_hash)) {
                return res.status(400).json({ error: 'Неверный текущий пароль' });
            }
            if (password.length < 6) {
                return res.status(400).json({ error: 'Новый пароль должен быть не менее 6 символов' });
            }
            newHash = bcrypt.hashSync(password, 10);
        }

        await dbRun(
            'UPDATE users SET name = ?, phone = ?, email = ?, password_hash = ? WHERE id = ?',
            [name ?? user.name, phone ?? user.phone, newEmail, newHash, user.id]
        );
        const updated = await dbGet('SELECT id, email, name, phone, role FROM users WHERE id = ?', [user.id]);
        res.json(updated);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Route history ---

app.get('/api/history', authMiddleware, async (req, res) => {
    try {
        const rows = await dbAll(
            'SELECT * FROM route_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/history', authMiddleware, async (req, res) => {
    try {
        const { userCoords, targetCoords, targetName, targetType } = req.body;
        if (!userCoords || !targetCoords) {
            return res.status(400).json({ error: 'Нет координат' });
        }
        await dbRun(
            `INSERT INTO route_history (user_id, user_lat, user_lon, target_lat, target_lon, target_name, target_type)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [req.user.id, userCoords[0], userCoords[1], targetCoords[0], targetCoords[1], targetName || '', targetType || '']
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/history/:id', authMiddleware, async (req, res) => {
    try {
        const result = await dbRun(
            'DELETE FROM route_history WHERE id = ? AND user_id = ?',
            [req.params.id, req.user.id]
        );
        if (result.changes === 0) return res.status(404).json({ error: 'Запись не найдена' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Reviews ---

app.get('/api/reviews/:poiId', async (req, res) => {
    try {
        const rows = await dbAll(
            `SELECT r.id, r.poi_id, r.poi_name, r.poi_type, r.rating, r.comment, r.created_at,
                    u.name as user_name, u.email as user_email
             FROM reviews r JOIN users u ON r.user_id = u.id
             WHERE r.poi_id = ? ORDER BY r.created_at DESC`,
            [req.params.poiId]
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/reviews', authMiddleware, async (req, res) => {
    try {
        const { poiId, poiName, poiType, rating, comment } = req.body;
        if (!poiId || !comment || !comment.trim()) {
            return res.status(400).json({ error: 'Укажите объект и текст отзыва' });
        }
        const result = await dbRun(
            'INSERT INTO reviews (user_id, poi_id, poi_name, poi_type, rating, comment) VALUES (?, ?, ?, ?, ?, ?)',
            [req.user.id, poiId, poiName || '', poiType || '', rating || 5, comment.trim()]
        );
        const review = await dbGet(
            `SELECT r.*, u.name as user_name FROM reviews r JOIN users u ON r.user_id = u.id WHERE r.id = ?`,
            [result.id]
        );
        res.status(201).json(review);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/reviews/:id', authMiddleware, async (req, res) => {
    try {
        const review = await dbGet('SELECT * FROM reviews WHERE id = ?', [req.params.id]);
        if (!review) return res.status(404).json({ error: 'Отзыв не найден' });

        if (req.user.role !== 'admin' && review.user_id !== req.user.id) {
            return res.status(403).json({ error: 'Нет прав на удаление' });
        }
        await dbRun('DELETE FROM reviews WHERE id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Admin ---

app.get('/api/admin/stats', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const users = await dbGet('SELECT COUNT(*) as cnt FROM users');
        const routes = await dbGet('SELECT COUNT(*) as cnt FROM route_history');
        const reviews = await dbGet('SELECT COUNT(*) as cnt FROM reviews');
        res.json({ users: users.cnt, routes: routes.cnt, reviews: reviews.cnt });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/users', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const rows = await dbAll(
            'SELECT id, email, name, phone, role, created_at FROM users ORDER BY created_at DESC'
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/reviews', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const rows = await dbAll(
            `SELECT r.*, u.name as user_name, u.email as user_email
             FROM reviews r JOIN users u ON r.user_id = u.id
             ORDER BY r.created_at DESC`
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/users/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        if (Number(req.params.id) === req.user.id) {
            return res.status(400).json({ error: 'Нельзя удалить себя' });
        }
        const result = await dbRun('DELETE FROM users WHERE id = ? AND role != ?', [req.params.id, 'admin']);
        if (result.changes === 0) return res.status(404).json({ error: 'Пользователь не найден' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(PORT, () => {
    console.log(`Сервер запущен: http://localhost:${PORT}`);
    console.log('Главная страница: http://localhost:3000/index.html');
    console.log('Вход: http://localhost:3000/login.html');
});

process.on('SIGINT', () => {
    db.close(() => process.exit(0));
});
