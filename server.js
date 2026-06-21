require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const multer = require('multer');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'gallery.db'));
db.pragma('journal_mode = WAL');

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS artworks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      technique TEXT,
      size TEXT,
      year TEXT,
      image_url TEXT,
      price REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'available',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS auctions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artwork_id INTEGER NOT NULL,
      start_price REAL NOT NULL,
      current_bid REAL NOT NULL,
      min_increment REAL NOT NULL DEFAULT 20,
      ends_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (artwork_id) REFERENCES artworks(id)
    );

    CREATE TABLE IF NOT EXISTS bids (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      auction_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (auction_id) REFERENCES auctions(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      city TEXT,
      artist_type TEXT,
      artwork_title TEXT NOT NULL,
      technique TEXT,
      size TEXT,
      year TEXT,
      estimated_price REAL,
      portfolio_url TEXT,
      statement TEXT,
      image_path TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@galeria.com';
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin12345!';
  const admin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
  if (!admin) {
    const hash = bcrypt.hashSync(adminPassword, 10);
    db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('Administrador', adminEmail, hash, 'admin');
  }

  const count = db.prepare('SELECT COUNT(*) as total FROM artworks').get().total;
  if (count === 0) {
    const artworks = [
      ['Vientos del norte', 'Camila Duarte', 'Óleo sobre lienzo', '100 × 120 cm, 2024', '2024', '/assets/obra-1.svg', 4200, 'auction'],
      ['Metamorfosis urbana', 'Andrés Molina', 'Mixta sobre tela', '80 × 100 cm, 2024', '2024', '/assets/obra-4.svg', 3600, 'auction'],
      ['Silencio profundo', 'Valeria Cruz', 'Acrílico sobre lienzo', '90 × 90 cm, 2024', '2024', '/assets/obra-3.svg', 2950, 'auction'],
      ['Raíces', 'Esteban Reyes', 'Óleo sobre tela', '70 × 90 cm, 2024', '2024', '/assets/obra-5.svg', 3100, 'auction'],
      ['Ecos de la memoria', 'Mariana Soler', 'Acrílico sobre lienzo', '80 × 100 cm, 2024', '2024', '/assets/obra-1.svg', 2800, 'available'],
      ['Figura en equilibrio', 'Julián Herrera', 'Escultura en bronce', '45 × 70 cm, 2024', '2024', '/assets/obra-2.svg', 3450, 'available'],
      ['Aguas del silencio', 'Lucía Benítez', 'Acrílico sobre lienzo', '90 × 120 cm, 2024', '2024', '/assets/obra-3.svg', 2150, 'available'],
      ['Tránsito cromático', 'Diego Salazar', 'Técnica mixta', '80 × 100 cm, 2024', '2024', '/assets/obra-4.svg', 2950, 'available']
    ];
    const insertArt = db.prepare('INSERT INTO artworks (title, artist, technique, size, year, image_url, price, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    artworks.forEach(a => insertArt.run(...a));

    const now = Date.now();
    const auctionInsert = db.prepare('INSERT INTO auctions (artwork_id, start_price, current_bid, min_increment, ends_at, status) VALUES (?, ?, ?, ?, ?, ?)');
    auctionInsert.run(1, 3500, 4200, 50, new Date(now + 1000 * 60 * 60 * 2 + 1000 * 60 * 15).toISOString(), 'active');
    auctionInsert.run(2, 3000, 3600, 50, new Date(now + 1000 * 60 * 60 * 5 + 1000 * 60 * 42).toISOString(), 'active');
    auctionInsert.run(3, 2400, 2950, 50, new Date(now + 1000 * 60 * 60 * 1 + 1000 * 60 * 5).toISOString(), 'active');
    auctionInsert.run(4, 2600, 3100, 50, new Date(now + 1000 * 60 * 60 * 3 + 1000 * 60 * 33).toISOString(), 'active');
  }
}
initDb();

app.use(cors());
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'cambiar_clave_segura',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 }
}));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '-');
    cb(null, Date.now() + '-' + safe);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Debes iniciar sesión.' });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') return res.status(403).json({ error: 'Acceso solo para administrador.' });
  next();
}

function getTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}

app.get('/api/me', (req, res) => res.json({ user: req.session.user || null }));

app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 8) {
    return res.status(400).json({ error: 'Completa nombre, correo y contraseña mínima de 8 caracteres.' });
  }
  try {
    const hash = bcrypt.hashSync(password, 10);
    const info = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(name, email.toLowerCase(), hash);
    req.session.user = { id: info.lastInsertRowid, name, email: email.toLowerCase(), role: 'user' };
    res.json({ ok: true, user: req.session.user });
  } catch (err) {
    res.status(409).json({ error: 'Ese correo ya está registrado.' });
  }
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').toLowerCase());
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }
  req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  res.json({ ok: true, user: req.session.user });
});

app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get('/api/artworks', (_, res) => {
  const rows = db.prepare('SELECT * FROM artworks ORDER BY id DESC').all();
  res.json(rows);
});

app.get('/api/auctions', (_, res) => {
  const rows = db.prepare(`
    SELECT auctions.*, artworks.title, artworks.artist, artworks.technique, artworks.size, artworks.year, artworks.image_url,
      (SELECT COUNT(*) FROM bids WHERE bids.auction_id = auctions.id) as bid_count
    FROM auctions
    JOIN artworks ON artworks.id = auctions.artwork_id
    ORDER BY datetime(auctions.ends_at) ASC
  `).all();
  res.json(rows);
});

app.post('/api/auctions/:id/bid', requireAuth, (req, res) => {
  const auctionId = Number(req.params.id);
  const amount = Number(req.body.amount);
  const auction = db.prepare('SELECT * FROM auctions WHERE id = ?').get(auctionId);
  if (!auction) return res.status(404).json({ error: 'Subasta no encontrada.' });
  if (auction.status !== 'active' || new Date(auction.ends_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'La subasta ya no está activa.' });
  }
  const minimum = auction.current_bid + auction.min_increment;
  if (!amount || amount < minimum) {
    return res.status(400).json({ error: `La puja mínima es S/ ${minimum.toFixed(2)}.` });
  }
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO bids (auction_id, user_id, amount) VALUES (?, ?, ?)').run(auctionId, req.session.user.id, amount);
    db.prepare('UPDATE auctions SET current_bid = ? WHERE id = ?').run(amount, auctionId);
  });
  tx();
  res.json({ ok: true, amount });
});

app.post('/api/applications', upload.single('artwork_image'), async (req, res) => {
  const b = req.body;
  if (!b.full_name || !b.email || !b.artwork_title) {
    return res.status(400).json({ error: 'Nombre, correo y título de obra son obligatorios.' });
  }
  const imagePath = req.file ? `/uploads/${req.file.filename}` : null;
  const info = db.prepare(`
    INSERT INTO applications (full_name, email, phone, city, artist_type, artwork_title, technique, size, year, estimated_price, portfolio_url, statement, image_path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    b.full_name, b.email, b.phone || '', b.city || '', b.artist_type || '', b.artwork_title,
    b.technique || '', b.size || '', b.year || '', Number(b.estimated_price || 0), b.portfolio_url || '', b.statement || '', imagePath
  );

  const transporter = getTransporter();
  if (transporter) {
    try {
      await transporter.sendMail({
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
        to: process.env.OWNER_EMAIL || 'abbadon245@gmail.com',
        subject: `Nueva postulación artística: ${b.artwork_title}`,
        html: `
          <h2>Nueva postulación de artista</h2>
          <p><b>Nombre:</b> ${b.full_name}</p>
          <p><b>Email:</b> ${b.email}</p>
          <p><b>Teléfono:</b> ${b.phone || '-'}</p>
          <p><b>Ciudad:</b> ${b.city || '-'}</p>
          <p><b>Tipo de artista:</b> ${b.artist_type || '-'}</p>
          <p><b>Obra:</b> ${b.artwork_title}</p>
          <p><b>Técnica:</b> ${b.technique || '-'}</p>
          <p><b>Medidas:</b> ${b.size || '-'}</p>
          <p><b>Año:</b> ${b.year || '-'}</p>
          <p><b>Precio estimado:</b> S/ ${b.estimated_price || '-'}</p>
          <p><b>Portafolio:</b> ${b.portfolio_url || '-'}</p>
          <p><b>Propuesta:</b><br>${b.statement || '-'}</p>
          <p><b>Imagen guardada:</b> ${imagePath || 'No adjuntó imagen'}</p>
        `
      });
    } catch (err) {
      console.error('No se pudo enviar correo:', err.message);
    }
  }
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.get('/api/admin/applications', requireAdmin, (_, res) => {
  const rows = db.prepare('SELECT * FROM applications ORDER BY id DESC').all();
  res.json(rows);
});

app.get('/api/admin/bids', requireAdmin, (_, res) => {
  const rows = db.prepare(`
    SELECT bids.*, users.name as user_name, users.email, artworks.title as artwork_title
    FROM bids
    JOIN users ON users.id = bids.user_id
    JOIN auctions ON auctions.id = bids.auction_id
    JOIN artworks ON artworks.id = auctions.artwork_id
    ORDER BY bids.id DESC
  `).all();
  res.json(rows);
});

app.get('/admin', (_, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('*', (_, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`Galería virtual lista en http://localhost:${PORT}`));
