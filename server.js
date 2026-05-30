const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const cors = require('cors');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const http = require('http');
const socketIO = require('socket.io');
const fs = require('fs');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

console.log('📋 Проверка конфигурации:');
console.log('  DB_HOST:', process.env.DB_HOST || 'НЕ УКАЗАН');
console.log('  DB_PORT:', process.env.DB_PORT || 'НЕ УКАЗАН');
console.log('  DB_USER:', process.env.DB_USER || 'НЕ УКАЗАН');
console.log('  DB_NAME:', process.env.DB_NAME || 'НЕ УКАЗАН');
console.log('  PORT:', process.env.PORT || 'НЕ УКАЗАН');

// ===== НАСТРОЙКИ ПОДКЛЮЧЕНИЯ К MYSQL =====
const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'I29n01N20a08!!',
  database: process.env.DB_NAME || 'conspress',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4'
};

// Глобальный пул соединений
let pool;

// ===== СОЗДАНИЕ ВСЕХ ТАБЛИЦ =====
async function createAllTables() {
  // Таблица users
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      email VARCHAR(255) NOT NULL UNIQUE,
      password VARCHAR(255) NOT NULL,
      fullName VARCHAR(255) NOT NULL,
      role ENUM('student', 'teacher', 'admin') DEFAULT 'student',
      phone VARCHAR(50),
      group_name VARCHAR(100),
      specialization VARCHAR(255),
      rating VARCHAR(100),
      userId VARCHAR(50) UNIQUE,
      photoData LONGTEXT,
      status ENUM('active', 'blocked') DEFAULT 'active',
      block_until DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Таблица courses
  await pool.query(`
    CREATE TABLE IF NOT EXISTS courses (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      description TEXT,
      teacher_id INT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Таблица lessons
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lessons (
      id INT AUTO_INCREMENT PRIMARY KEY,
      course_id INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      content TEXT,
      video_url VARCHAR(500),
      sort_order INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    )
  `);

  // Таблица lesson_progress
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lesson_progress (
      id INT AUTO_INCREMENT PRIMARY KEY,
      student_id INT NOT NULL,
      lesson_id INT NOT NULL,
      completed BOOLEAN DEFAULT FALSE,
      completed_at TIMESTAMP NULL,
      UNIQUE KEY unique_progress (student_id, lesson_id),
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
    )
  `);

  // Таблица course_enrollments
  await pool.query(`
    CREATE TABLE IF NOT EXISTS course_enrollments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      student_id INT NOT NULL,
      course_id INT NOT NULL,
      enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unique_enrollment (student_id, course_id),
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    )
  `);

  // Таблица groups
  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`groups\` (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      course_id INT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL
    )
  `);

  // Таблица submissions
  await pool.query(`
    CREATE TABLE IF NOT EXISTS submissions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      student_id INT NOT NULL,
      student_name VARCHAR(255) NOT NULL,
      course_id INT NOT NULL,
      group_name VARCHAR(100),
      title VARCHAR(255) NOT NULL,
      file_name VARCHAR(255),
      file_type VARCHAR(100),
      file_data TEXT,
      grade INT,
      comment TEXT,
      status ENUM('pending', 'checked') DEFAULT 'pending',
      submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    )
  `);

  // Таблица grades
  await pool.query(`
    CREATE TABLE IF NOT EXISTS grades (
      id INT AUTO_INCREMENT PRIMARY KEY,
      student_id INT NOT NULL,
      course_id INT NOT NULL,
      submission_id INT,
      value INT CHECK (value >= 0 AND value <= 100),
      comment TEXT,
      teacher_id INT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Таблица notifications
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT,
      type VARCHAR(50),
      link VARCHAR(500),
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Таблица lecture_recordings
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lecture_recordings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      course_id INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      file_path VARCHAR(500) NOT NULL,
      teacher_id INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Таблица calendar_events
  await pool.query(`
    CREATE TABLE IF NOT EXISTS calendar_events (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      course_id INT,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      date DATETIME NOT NULL,
      type ENUM('deadline', 'exam', 'lecture', 'event') DEFAULT 'event',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL
    )
  `);

  // Таблица chat_messages
  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      sender_email VARCHAR(255) NOT NULL,
      receiver_email VARCHAR(255) NOT NULL,
      message_text TEXT NOT NULL,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Таблица streams
  await pool.query(`
    CREATE TABLE IF NOT EXISTS streams (
      id INT AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      teacher_id INT,
      status ENUM('active', 'planned', 'ended') DEFAULT 'planned',
      viewers INT DEFAULT 0,
      overlay_text TEXT,
      scheduled_for DATETIME,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Таблица site_content
  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_content (
      id INT AUTO_INCREMENT PRIMARY KEY,
      \`key\` VARCHAR(100) NOT NULL UNIQUE,
      value TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  // Таблица slider_courses
  await pool.query(`
    CREATE TABLE IF NOT EXISTS slider_courses (
      id INT AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      img VARCHAR(500),
      link VARCHAR(500),
      sort_order INT DEFAULT 0
    )
  `);

  // Таблица partners
  await pool.query(`
    CREATE TABLE IF NOT EXISTS partners (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      img VARCHAR(500),
      link VARCHAR(500),
      sort_order INT DEFAULT 0
    )
  `);

  // Таблица applications
  await pool.query(`
    CREATE TABLE IF NOT EXISTS applications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      sender VARCHAR(255) NOT NULL,
      type VARCHAR(100),
      content TEXT,
      status ENUM('pending', 'accepted', 'rejected') DEFAULT 'pending',
      admin_comment TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Таблица game_configs
  await pool.query(`
    CREATE TABLE IF NOT EXISTS game_configs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      \`key\` VARCHAR(100) NOT NULL UNIQUE,
      value TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  // Таблица game_questions
  await pool.query(`
    CREATE TABLE IF NOT EXISTS game_questions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      game VARCHAR(50) NOT NULL,
      difficulty ENUM('easy', 'normal', 'hard') DEFAULT 'normal',
      question_text TEXT NOT NULL,
      options JSON NOT NULL,
      correct_index INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Таблица game_progress
  await pool.query(`
    CREATE TABLE IF NOT EXISTS game_progress (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      game VARCHAR(50) NOT NULL,
      high_score INT DEFAULT 0,
      questions_answered INT DEFAULT 0,
      last_played TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unique_user_game (user_id, game),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Таблица online_sessions
  await pool.query(`
    CREATE TABLE IF NOT EXISTS online_sessions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      socket_id VARCHAR(255),
      last_activity TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY unique_user (user_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Таблица activity_log
  await pool.query(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id INT AUTO_INCREMENT PRIMARY KEY,
      admin_id INT,
      action TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Таблица schedule
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schedule (
      id INT AUTO_INCREMENT PRIMARY KEY,
      course_id INT NOT NULL,
      group_name VARCHAR(100) NOT NULL,
      day_of_week INT NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      room VARCHAR(50),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    )
  `);

  console.log('✅ Все таблицы созданы');

  // Добавляем тестовых пользователей
  const [admins] = await pool.query("SELECT * FROM users WHERE role = 'admin' LIMIT 1");
  if (admins.length === 0) {
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    await pool.query(
      "INSERT INTO users (email, password, fullName, role, userId) VALUES (?, ?, ?, ?, ?)",
      ['admin@cons.ru', hashedPassword, 'Администратор', 'admin', 'ADM-001']
    );
    console.log('✅ Создан тестовый администратор: admin@cons.ru / admin123');
  }

  const [students] = await pool.query("SELECT * FROM users WHERE role = 'student' LIMIT 1");
  if (students.length === 0) {
    const hashedPassword = bcrypt.hashSync('123456', 10);
    await pool.query(
      "INSERT INTO users (email, password, fullName, role, userId, group_name, rating) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ['student@cons.ru', hashedPassword, 'Тестовый Студент', 'student', 'ST-001', 'ИВТ-21', 'Эл. дневник: 4.8']
    );
    console.log('✅ Создан тестовый студент: student@cons.ru / 123456');
  }

  const [teachers] = await pool.query("SELECT * FROM users WHERE role = 'teacher' LIMIT 1");
  if (teachers.length === 0) {
    const hashedPassword = bcrypt.hashSync('123456', 10);
    await pool.query(
      "INSERT INTO users (email, password, fullName, role, userId, specialization, rating) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ['teacher@cons.ru', hashedPassword, 'Алексей Владимирович', 'teacher', 'TCH-001', 'Программирование', 'Стаж: 8 лет']
    );
    console.log('✅ Создан тестовый преподаватель: teacher@cons.ru / 123456');
  }
}

async function initDB() {
  pool = mysql.createPool(dbConfig);
  
  const connection = await pool.getConnection();
  console.log('✅ Подключено к MySQL');
  connection.release();
  
  await createAllTables();
  
  return { pool };
}

// ===== MIDDLEWARE =====
app.use(cors({
  origin: ['http://localhost:3000', 'http://127.0.0.1:3000'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// РАЗДАЧА СТАТИКИ
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/recordings', express.static(path.join(__dirname, 'recordings')));
app.use('/фото', express.static(path.join(__dirname, 'public', 'фото')));
app.use('/foto', express.static(path.join(__dirname, 'public', 'фото')));

// Маршруты для HTML страниц
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'glavnay.html'));
});

app.get('/glavnay.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'glavnay.html'));
});

app.get('/lickab.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'lickab.html'));
});

app.get('/kurs.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'kurs.html'));
});

app.get('/spesial.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'spesial.html'));
});

app.get('/igra.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'igra.html'));
});

app.get('/teacher.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'teacher.html'));
});

app.get('/admin.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// PWA
app.get('/manifest.json', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'manifest.json'));
});

app.get('/sw.js', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'sw.js'));
});

// ===== MULTER =====
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + '-' + Buffer.from(file.originalname, 'latin1').toString('utf8'));
  }
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

// ===== ФУНКЦИИ-ПОМОЩНИКИ =====
function escapeId(id) {
  return parseInt(id) || 0;
}

// ===== ИНИЦИАЛИЗАЦИЯ И ЗАПУСК =====
async function start() {
  const { pool: dbPool } = await initDB();
  
  // Настройка сессий с хранением в БД
  const sessionStore = new MySQLStore({}, dbPool);
  app.use(session({
    secret: process.env.SESSION_SECRET || 'cons-press-secret-key-2025',
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    cookie: {
      secure: false,
      maxAge: 24 * 60 * 60 * 1000,
      httpOnly: true,
      sameSite: 'lax'
    }
  }));
  
  app.use((req, res, next) => {
    req.db = dbPool;
    next();
  });

  // ==================== AUTH ROUTES ====================
  
  app.post('/api/register', async (req, res) => {
    const { email, password, fullName, role, phone, group_name } = req.body;
    
    if (!email || !password || !fullName) {
      return res.status(400).json({ success: false, error: 'Заполните обязательные поля' });
    }

    try {
      const [existing] = await req.db.query('SELECT id FROM users WHERE email = ?', [email]);
      if (existing.length > 0) {
        return res.status(400).json({ success: false, error: 'Пользователь уже существует' });
      }

      const hashedPassword = bcrypt.hashSync(password, 10);
      const userId = (role === 'teacher' ? 'TCH-' : 'ST-') + Date.now();
      const rating = role === 'teacher' ? 'Стаж: 1 год' : 'Эл. дневник: 4.8';
      const userGroup = group_name || (role === 'teacher' ? 'Кафедра ИТ' : 'Группа ИВТ-21');

      const [result] = await req.db.query(
        `INSERT INTO users (email, password, fullName, role, phone, group_name, rating, userId, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        [email, hashedPassword, fullName, role, phone || '', userGroup, rating, userId]
      );

      req.session.userId = result.insertId;
      req.session.userRole = role;

      res.json({
        success: true,
        user: {
          id: result.insertId,
          email, fullName, role, userId,
          group_name: userGroup, rating,
          status: 'active'
        }
      });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ success: false, error: 'Ошибка регистрации' });
    }
  });

  app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;

    try {
      const [users] = await req.db.query('SELECT * FROM users WHERE email = ?', [email]);
      
      if (users.length === 0) {
        return res.status(401).json({ success: false, error: 'Неверный email или пароль' });
      }

      const user = users[0];

      if (user.status === 'blocked' && user.block_until && new Date(user.block_until) > new Date()) {
        return res.status(403).json({
          success: false,
          error: `Аккаунт заблокирован до ${new Date(user.block_until).toLocaleString('ru-RU')}`
        });
      }

      const isValid = bcrypt.compareSync(password, user.password);
      if (!isValid) {
        return res.status(401).json({ success: false, error: 'Неверный email или пароль' });
      }

      if (user.status === 'blocked') {
        await req.db.query(
          "UPDATE users SET status = 'active', block_until = NULL WHERE id = ?",
          [user.id]
        );
        user.status = 'active';
      }

      req.session.userId = user.id;
      req.session.userRole = user.role;

      const { password: _, ...userWithoutPassword } = user;
      res.json({ success: true, user: userWithoutPassword });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ success: false, error: 'Ошибка входа' });
    }
  });

  app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
  });

  app.get('/api/me', async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ success: false, error: 'Не авторизован' });
    }

    try {
      const [users] = await req.db.query(
        'SELECT id, email, fullName, role, phone, group_name, rating, userId, photoData, specialization, status, block_until FROM users WHERE id = ?',
        [req.session.userId]
      );

      if (users.length === 0) {
        return res.status(401).json({ success: false, error: 'Пользователь не найден' });
      }

      res.json({ success: true, user: users[0] });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/users/:id', async (req, res) => {
    const { id } = req.params;
    const { phone, email, group_name, photoData, fullName } = req.body;

    try {
      const updates = [];
      const values = [];

      if (phone !== undefined) { updates.push('phone = ?'); values.push(phone); }
      if (email !== undefined) { updates.push('email = ?'); values.push(email); }
      if (group_name !== undefined) { updates.push('group_name = ?'); values.push(group_name); }
      if (photoData !== undefined) { updates.push('photoData = ?'); values.push(photoData); }
      if (fullName !== undefined) { updates.push('fullName = ?'); values.push(fullName); }

      if (updates.length === 0) {
        return res.status(400).json({ success: false, error: 'Нет данных для обновления' });
      }

      values.push(escapeId(id));
      await req.db.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
      
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== USERS MANAGEMENT (ADMIN) ====================

  app.get('/api/users', async (req, res) => {
    try {
      const [users] = await req.db.query(
        'SELECT id, email, fullName, role, phone, group_name, specialization, rating, userId, status, block_until, created_at FROM users ORDER BY created_at DESC'
      );
      res.json({ success: true, users });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/users', async (req, res) => {
    const { email, password, fullName, role, phone, group_name, specialization, status, block_until } = req.body;
    
    try {
      const hashedPassword = bcrypt.hashSync(password || '123456', 10);
      const userId = (role === 'teacher' ? 'TCH-' : 'ST-') + Date.now();
      const rating = role === 'teacher' ? 'Стаж: 1 год' : 'Эл. дневник: 4.8';

      const [result] = await req.db.query(
        `INSERT INTO users (email, password, fullName, role, phone, group_name, specialization, rating, userId, status, block_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [email, hashedPassword, fullName, role, phone || '', group_name || '', specialization || '', rating, userId, status || 'active', block_until || null]
      );

      res.json({ success: true, id: result.insertId });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/admin/users', async (req, res) => {
    const { users } = req.body;
    
    try {
      for (const user of users) {
        await req.db.query(
          `UPDATE users SET fullName = ?, email = ?, role = ?, group_name = ?, specialization = ?, status = ?, block_until = ?
           WHERE id = ?`,
          [user.fullName || user.fullname, user.email, user.role, user.group_name, user.specialization, user.status || 'active', user.block_until || user.blockUntil || null, user.id]
        );
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/users/:id', async (req, res) => {
    try {
      await req.db.query('DELETE FROM users WHERE id = ?', [escapeId(req.params.id)]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== COURSES ====================

  app.get('/api/courses', async (req, res) => {
    try {
      const [courses] = await req.db.query(
        `SELECT c.*, u.fullName as teacher_name 
         FROM courses c 
         LEFT JOIN users u ON c.teacher_id = u.id 
         ORDER BY c.created_at DESC`
      );
      res.json({ success: true, courses });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/courses', async (req, res) => {
    const { name, description, teacher_id } = req.body;
    try {
      const [result] = await req.db.query(
        'INSERT INTO courses (name, description, teacher_id) VALUES (?, ?, ?)',
        [name, description, teacher_id || req.session.userId]
      );
      res.json({ success: true, id: result.insertId });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/courses/:id', async (req, res) => {
    const { name, description } = req.body;
    try {
      await req.db.query('UPDATE courses SET name = ?, description = ? WHERE id = ?',
        [name, description, escapeId(req.params.id)]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/courses/:id', async (req, res) => {
    try {
      await req.db.query('DELETE FROM courses WHERE id = ?', [escapeId(req.params.id)]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== COURSE ENROLLMENT ====================

  app.post('/api/courses/enroll', async (req, res) => {
    const { courseId } = req.body;
    const studentId = req.session.userId;
    
    if (!studentId) {
      return res.status(401).json({ success: false, error: 'Не авторизован' });
    }
    
    try {
      await req.db.query(
        'INSERT IGNORE INTO course_enrollments (student_id, course_id) VALUES (?, ?)',
        [studentId, courseId]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/courses/progress/:studentId', async (req, res) => {
    try {
      const [progress] = await req.db.query(`
        SELECT 
          c.id as courseId,
          c.name as courseName,
          COUNT(DISTINCT l.id) as totalLessons,
          COUNT(DISTINCT CASE WHEN lp.completed = 1 THEN lp.lesson_id END) as completedLessons,
          ROUND(AVG(g.value)) as averageGrade,
          MAX(lp.completed_at) as lastActivity
        FROM courses c
        LEFT JOIN lessons l ON l.course_id = c.id
        LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.student_id = ?
        LEFT JOIN grades g ON g.student_id = ? AND g.course_id = c.id
        WHERE c.id IN (SELECT course_id FROM course_enrollments WHERE student_id = ?)
        GROUP BY c.id
      `, [req.params.studentId, req.params.studentId, req.params.studentId]);
      
      const progressWithPercent = progress.map(p => ({
        ...p,
        percent: p.totalLessons > 0 ? Math.round((p.completedLessons / p.totalLessons) * 100) : 0
      }));
      
      res.json({ success: true, progress: progressWithPercent });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/courses/progress', async (req, res) => {
    const { courseId, lessonId } = req.body;
    const studentId = req.session.userId;
    
    if (!studentId) return res.status(401).json({ success: false, error: 'Не авторизован' });
    
    try {
      await req.db.query(
        `INSERT INTO lesson_progress (student_id, lesson_id, completed, completed_at)
         VALUES (?, ?, 1, NOW())
         ON DUPLICATE KEY UPDATE completed = 1, completed_at = NOW()`,
        [studentId, lessonId]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== GROUPS ====================

  app.get('/api/groups', async (req, res) => {
    try {
      const [groups] = await req.db.query(
        `SELECT g.*, c.name as course_name 
         FROM \`groups\` g 
         LEFT JOIN courses c ON g.course_id = c.id`
      );
      res.json({ success: true, groups });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/groups', async (req, res) => {
    const { name, course_id } = req.body;
    try {
      const [result] = await req.db.query(
        'INSERT INTO `groups` (name, course_id) VALUES (?, ?)',
        [name, course_id]
      );
      res.json({ success: true, id: result.insertId });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/groups/:id', async (req, res) => {
    try {
      await req.db.query('DELETE FROM `groups` WHERE id = ?', [escapeId(req.params.id)]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== SUBMISSIONS ====================

  app.post('/api/submissions/upload', upload.single('file'), async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ success: false, error: 'Не авторизован' });
    }

    const { title, course_id, group_name, student_name } = req.body;
    const file = req.file;

    try {
      const [users] = await req.db.query('SELECT fullName, group_name FROM users WHERE id = ?', [req.session.userId]);
      const user = users[0] || {};
      const studentName = student_name || user.fullName || 'Студент';
      const studentGroup = group_name || user.group_name || '';

      const [result] = await req.db.query(
        `INSERT INTO submissions (student_id, student_name, course_id, group_name, title, file_name, file_type, file_data, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [req.session.userId, studentName, course_id, studentGroup, title,
         file ? file.filename : null, file ? file.mimetype : null,
         file ? `/uploads/${file.filename}` : null]
      );

      res.json({ success: true, id: result.insertId });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/submissions', async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ success: false, error: 'Не авторизован' });
    }

    try {
      let query = `SELECT s.*, u.fullName as student_fullname FROM submissions s LEFT JOIN users u ON s.student_id = u.id`;
      let params = [];

      if (req.session.userRole === 'student') {
        query += ' WHERE s.student_id = ?';
        params.push(req.session.userId);
      }

      query += ' ORDER BY s.submitted_at DESC';

      const [submissions] = await req.db.query(query, params);
      res.json({ success: true, submissions });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/submissions/:id/grade', async (req, res) => {
    const { grade, comment } = req.body;
    const submissionId = escapeId(req.params.id);

    try {
      await req.db.query(
        "UPDATE submissions SET grade = ?, comment = ?, status = 'checked' WHERE id = ?",
        [grade, comment, submissionId]
      );

      await req.db.query(
        'INSERT INTO grades (submission_id, teacher_id, value, comment) VALUES (?, ?, ?, ?)',
        [submissionId, req.session.userId, grade, comment]
      );

      // Отправляем уведомление через Socket.IO
      const [submission] = await req.db.query('SELECT student_id, title FROM submissions WHERE id = ?', [submissionId]);
      if (submission.length > 0) {
        io.emit('grade-updated', {
          studentId: submission[0].student_id,
          workTitle: submission[0].title,
          grade: grade
        });
      }

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== SITE CONTENT ====================

  app.get('/api/site-content', async (req, res) => {
    try {
      const [rows] = await req.db.query('SELECT `key`, value FROM site_content');
      const content = {};
      rows.forEach(row => { content[row.key] = row.value; });
      res.json({ success: true, content });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/site-content', async (req, res) => {
    const content = req.body;

    try {
      for (const [key, value] of Object.entries(content)) {
        await req.db.query(
          'INSERT INTO site_content (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
          [key, value]
        );
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== SLIDER COURSES ====================

  app.get('/api/slider-courses', async (req, res) => {
    try {
      const [courses] = await req.db.query('SELECT * FROM slider_courses ORDER BY sort_order');
      res.json({ success: true, courses });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/slider-courses', async (req, res) => {
    const courses = Array.isArray(req.body) ? req.body : req.body.courses || [];

    try {
      await req.db.query('DELETE FROM slider_courses');
      
      for (let i = 0; i < courses.length; i++) {
        const c = courses[i];
        await req.db.query(
          'INSERT INTO slider_courses (title, img, link, sort_order) VALUES (?, ?, ?, ?)',
          [c.title, c.img, c.link, i]
        );
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== PARTNERS ====================

  app.get('/api/partners', async (req, res) => {
    try {
      const [partners] = await req.db.query('SELECT * FROM partners ORDER BY sort_order');
      res.json({ success: true, partners });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/partners', async (req, res) => {
    const partners = Array.isArray(req.body) ? req.body : req.body.partners || [];

    try {
      await req.db.query('DELETE FROM partners');
      
      for (let i = 0; i < partners.length; i++) {
        const p = partners[i];
        await req.db.query(
          'INSERT INTO partners (name, img, link, sort_order) VALUES (?, ?, ?, ?)',
          [p.name, p.img, p.link, i]
        );
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== APPLICATIONS ====================

  app.get('/api/applications', async (req, res) => {
    try {
      const [apps] = await req.db.query('SELECT * FROM applications ORDER BY created_at DESC');
      res.json({ success: true, applications: apps });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/applications/:id', async (req, res) => {
    const { status, admin_comment } = req.body;
    try {
      await req.db.query(
        'UPDATE applications SET status = ?, admin_comment = ? WHERE id = ?',
        [status, admin_comment || null, escapeId(req.params.id)]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== STREAMS ====================

  app.get('/api/streams', async (req, res) => {
    try {
      const [streams] = await req.db.query('SELECT * FROM streams ORDER BY created_at DESC');
      res.json({ success: true, streams });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/streams', async (req, res) => {
    const { title, scheduled_for } = req.body;
    try {
      const [result] = await req.db.query(
        'INSERT INTO streams (title, teacher_id, status, scheduled_for) VALUES (?, ?, "planned", ?)',
        [title, req.session.userId, scheduled_for || null]
      );
      res.json({ success: true, id: result.insertId });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/streams/:id', async (req, res) => {
    const { status, overlay_text, viewers } = req.body;
    try {
      const updates = [];
      const values = [];
      if (status) { updates.push('status = ?'); values.push(status); }
      if (overlay_text !== undefined) { updates.push('overlay_text = ?'); values.push(overlay_text); }
      if (viewers !== undefined) { updates.push('viewers = ?'); values.push(viewers); }
      
      values.push(escapeId(req.params.id));
      await req.db.query(`UPDATE streams SET ${updates.join(', ')} WHERE id = ?`, values);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/streams/:id', async (req, res) => {
    try {
      await req.db.query('DELETE FROM streams WHERE id = ?', [escapeId(req.params.id)]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== CHAT ====================

  app.get('/api/chat/:teacherEmail', async (req, res) => {
    try {
      const [messages] = await req.db.query(
        `SELECT * FROM chat_messages 
         WHERE (sender_email = 'admin@cons.ru' AND receiver_email = ?)
            OR (sender_email = ? AND receiver_email = 'admin@cons.ru')
         ORDER BY created_at ASC LIMIT 100`,
        [req.params.teacherEmail, req.params.teacherEmail]
      );
      res.json({ success: true, messages });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/chat', async (req, res) => {
    const { receiver_email, message_text } = req.body;
    try {
      await req.db.query(
        'INSERT INTO chat_messages (sender_email, receiver_email, message_text) VALUES (?, ?, ?)',
        ['admin@cons.ru', receiver_email, message_text]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== GAMES ====================

  app.get('/api/game-config', async (req, res) => {
    try {
      const [rows] = await req.db.query("SELECT `key`, value FROM game_configs");
      const config = {};
      rows.forEach(row => { try { config[row.key] = JSON.parse(row.value); } catch(e) { config[row.key] = row.value; } });
      res.json({ success: true, config });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/game-config', async (req, res) => {
    const config = req.body;
    try {
      for (const [key, value] of Object.entries(config)) {
        await req.db.query(
          "INSERT INTO game_configs (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)",
          [key, typeof value === 'string' ? value : JSON.stringify(value)]
        );
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/game-questions', async (req, res) => {
    try {
      const [questions] = await req.db.query('SELECT * FROM game_questions ORDER BY game, FIELD(difficulty, "easy", "normal", "hard")');
      const result = {};
      questions.forEach(q => {
        if (!result[q.game]) result[q.game] = { easy: [], normal: [], hard: [] };
        result[q.game][q.difficulty].push({
          q: q.question_text,
          options: typeof q.options === 'string' ? JSON.parse(q.options) : q.options,
          correct: q.correct_index
        });
      });
      res.json({ success: true, questions: result });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/game-questions', async (req, res) => {
    const { game, difficulty, question_text, options, correct_index } = req.body;
    try {
      await req.db.query(
        'INSERT INTO game_questions (game, difficulty, question_text, options, correct_index) VALUES (?, ?, ?, ?, ?)',
        [game, difficulty, question_text, JSON.stringify(options), correct_index]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/game-progress', async (req, res) => {
    try {
      const [progress] = await req.db.query(
        `SELECT gp.*, u.fullName as player_name 
         FROM game_progress gp 
         JOIN users u ON gp.user_id = u.id 
         ORDER BY gp.high_score DESC`
      );
      res.json({ success: true, progress });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/game-progress', async (req, res) => {
    const { game, high_score, questions_answered } = req.body;
    const userId = req.session.userId;
    
    if (!userId) return res.status(401).json({ success: false });
    
    try {
      await req.db.query(
        `INSERT INTO game_progress (user_id, game, high_score, questions_answered, last_played)
         VALUES (?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE 
         high_score = GREATEST(high_score, VALUES(high_score)),
         questions_answered = questions_answered + VALUES(questions_answered),
         last_played = NOW()`,
        [userId, game, high_score, questions_answered]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== STATISTICS ====================

  app.get('/api/statistics', async (req, res) => {
    try {
      const [[{ students }], [{ teachers }], [{ courses }], [{ groups }], [{ submissions }], [{ activeStreams }]] = await Promise.all([
        req.db.query("SELECT COUNT(*) as students FROM users WHERE role = 'student'"),
        req.db.query("SELECT COUNT(*) as teachers FROM users WHERE role = 'teacher'"),
        req.db.query('SELECT COUNT(*) as courses FROM courses'),
        req.db.query('SELECT COUNT(*) as groups FROM `groups`'),
        req.db.query('SELECT COUNT(*) as submissions FROM submissions'),
        req.db.query("SELECT COUNT(*) as activeStreams FROM streams WHERE status = 'active'")
      ]);

      res.json({
        success: true,
        stats: { students, teachers, courses, groups, submissions, activeStreams }
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== ACTIVITY LOG ====================

  app.post('/api/activity-log', async (req, res) => {
    const { action } = req.body;
    try {
      await req.db.query('INSERT INTO activity_log (admin_id, action) VALUES (?, ?)',
        [req.session.userId || null, action]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/activity-log', async (req, res) => {
    try {
      const [logs] = await req.db.query(
        'SELECT l.*, u.fullName as admin_name FROM activity_log l LEFT JOIN users u ON l.admin_id = u.id ORDER BY l.created_at DESC LIMIT 100'
      );
      res.json({ success: true, logs });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== NOTIFICATIONS ====================

  app.get('/api/notifications', async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ success: false, error: 'Не авторизован' });
    }
    
    try {
      const [notifications] = await req.db.query(
        'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
        [req.session.userId]
      );
      res.json({ success: true, notifications });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/notifications/:id/read', async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ success: false });
    }
    
    try {
      await req.db.query(
        'UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?',
        [req.params.id, req.session.userId]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  // ==================== SCHEDULE ====================

  app.get('/api/schedule', async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ success: false, error: 'Не авторизован' });
    }
    
    try {
      const [schedule] = await req.db.query(`
        SELECT s.*, c.name as course_name, u.fullName as teacher_name
        FROM schedule s
        JOIN courses c ON s.course_id = c.id
        JOIN users u ON c.teacher_id = u.id
        WHERE s.group_name = (SELECT group_name FROM users WHERE id = ?)
        ORDER BY s.day_of_week, s.start_time
      `, [req.session.userId]);
      
      res.json({ success: true, schedule });
    } catch (err) {
      res.json({ success: true, schedule: [] });
    }
  });

  // ==================== GRADES ====================

  app.get('/api/grades', async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ success: false, error: 'Не авторизован' });
    }
    
    try {
      const [grades] = await req.db.query(`
        SELECT g.*, c.name as course_name, s.title as submission_title
        FROM grades g
        JOIN courses c ON g.course_id = c.id
        LEFT JOIN submissions s ON g.submission_id = s.id
        WHERE g.student_id = ?
        ORDER BY g.created_at DESC
      `, [req.session.userId]);
      
      res.json({ success: true, grades });
    } catch (err) {
      res.json({ success: true, grades: [] });
    }
  });

  // ==================== RECORDINGS ====================

  const recordingStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'recordings/'),
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
      cb(null, uniqueSuffix + '-' + file.originalname);
    }
  });
  const recordingUpload = multer({ storage: recordingStorage, limits: { fileSize: 500 * 1024 * 1024 } });

  app.post('/api/recordings/upload', recordingUpload.single('recording'), async (req, res) => {
    const { courseId, title } = req.body;
    const file = req.file;
    
    try {
      await req.db.query(
        'INSERT INTO lecture_recordings (course_id, title, file_path, teacher_id, created_at) VALUES (?, ?, ?, ?, NOW())',
        [courseId, title, `/recordings/${file.filename}`, req.session.userId]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/recordings/:courseId', async (req, res) => {
    try {
      const [recordings] = await req.db.query(
        'SELECT * FROM lecture_recordings WHERE course_id = ? ORDER BY created_at DESC',
        [escapeId(req.params.courseId)]
      );
      res.json({ success: true, recordings });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== CALENDAR ====================

  app.get('/api/calendar/events', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ success: false });
    
    try {
      const [events] = await req.db.query(`
        SELECT * FROM calendar_events 
        WHERE user_id = ? OR (course_id IN (SELECT course_id FROM course_enrollments WHERE student_id = ?))
        ORDER BY date ASC
      `, [req.session.userId, req.session.userId]);
      
      res.json({ success: true, events });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/calendar/events', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ success: false });
    
    const { title, description, date, type, course_id } = req.body;
    try {
      const [result] = await req.db.query(
        'INSERT INTO calendar_events (user_id, course_id, title, description, date, type) VALUES (?, ?, ?, ?, ?, ?)',
        [req.session.userId, course_id || null, title, description, date, type || 'event']
      );
      res.json({ success: true, id: result.insertId });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== SOCKET.IO ====================

  const onlineUsers = new Map();

  io.on('connection', (socket) => {
    console.log('🔌 Client connected:', socket.id);

    socket.on('user-online', async (userId) => {
      if (userId) {
        onlineUsers.set(userId, socket.id);
        io.emit('online-count', onlineUsers.size);

        try {
          await pool.query(
            'INSERT INTO online_sessions (user_id, socket_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE socket_id = VALUES(socket_id), last_activity = CURRENT_TIMESTAMP',
            [userId, socket.id]
          );
        } catch(e) {}
      }
    });

    socket.on('chat-message', async (data) => {
      const { from, to, text } = data;
      try {
        await pool.query(
          'INSERT INTO chat_messages (sender_email, receiver_email, message_text) VALUES (?, ?, ?)',
          [from, to, text]
        );
      } catch(e) {}
      
      io.emit('chat-message', { from, to, text, time: new Date().toLocaleTimeString() });
    });

    socket.on('disconnect', async () => {
      for (let [userId, socketId] of onlineUsers.entries()) {
        if (socketId === socket.id) {
          onlineUsers.delete(userId);
          try {
            await pool.query('DELETE FROM online_sessions WHERE socket_id = ?', [socket.id]);
          } catch(e) {}
          break;
        }
      }
      io.emit('online-count', onlineUsers.size);
    });
  });

  // ==================== ЗАПУСК ====================

  const PORT = process.env.PORT || 3000;

  server.listen(PORT, () => {
    console.log(`🚀 Сервер запущен: http://127.0.0.1:3000`);
    console.log(`📊 MySQL подключена: ${dbConfig.host}:${dbConfig.port}/${dbConfig.database}`);
  });
}

// Создаём папки
['uploads', 'recordings', 'public'].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

start().catch(err => {
  console.error('❌ Ошибка запуска:', err);
  process.exit(1);
});