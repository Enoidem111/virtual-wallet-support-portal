require("dotenv").config?.();

const express = require("express");
const helmet = require("helmet");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const { rateLimit } = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes("localhost")
    ? false : { rejectUnauthorized: false }
});

const required = ["DATABASE_URL", "SESSION_SECRET", "ADMIN_USERNAME", "ADMIN_PASSWORD", "ADMIN_EMAIL"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}
if (process.env.ADMIN_PASSWORD.length < 12) {
  console.error("ADMIN_PASSWORD must be at least 12 characters.");
  process.exit(1);
}

app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

const sessionStore = new PgSession({
  pool,
  createTableIfMissing: true,
  tableName: "user_sessions"
});
app.use(session({
  store: sessionStore,
  name: "vwportal.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 1000 * 60 * 60 * 8
  }
}));

const inquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many submissions. Please try again later." }
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please wait and try again." }
});

const clean = (v, max) => String(v || "").trim().slice(0, max);
const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const adminOnly = (req, res, next) => {
  if (!req.session.admin) return res.status(401).json({ error: "Please sign in." });
  next();
};
const sameOrigin = (req, res, next) => {
  const origin = req.get("origin");
  if (origin && new URL(origin).host !== req.get("host")) {
    return res.status(403).json({ error: "Request origin rejected." });
  }
  next();
};

async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inquiries (
      id BIGSERIAL PRIMARY KEY,
      full_name VARCHAR(120) NOT NULL,
      email VARCHAR(254) NOT NULL,
      phone VARCHAR(40),
      category VARCHAR(80) NOT NULL,
      subject VARCHAR(160) NOT NULL,
      message TEXT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending','In Progress','Resolved')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS inquiries_created_at_idx ON inquiries(created_at DESC);
  `);
}

async function sendNotification(inquiry) {
  if (!process.env.RESEND_API_KEY) {
    console.warn("RESEND_API_KEY is not set; inquiry saved, but email notification was skipped.");
    return;
  }
  const from = process.env.EMAIL_FROM || "Support Portal <onboarding@resend.dev>";
  const text = [
    "A new customer inquiry was submitted.",
    "",
    `Name: ${inquiry.full_name}`,
    `Email: ${inquiry.email}`,
    `Phone: ${inquiry.phone || "Not provided"}`,
    `Category: ${inquiry.category}`,
    `Subject: ${inquiry.subject}`,
    "",
    inquiry.message,
    "",
    `Inquiry ID: ${inquiry.id}`
  ].join("\n");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: [process.env.ADMIN_EMAIL],
      subject: `New inquiry #${inquiry.id}: ${inquiry.subject}`,
      text,
      reply_to: inquiry.email
    })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Email provider error: ${response.status} ${detail}`);
  }
}

app.get("/api/health", (req, res) => res.json({ ok: true }));

app.post("/api/inquiries", inquiryLimiter, sameOrigin, async (req, res) => {
  try {
    // Honeypot field catches basic automated spam.
    if (clean(req.body.website, 200)) return res.json({ ok: true });
    const full_name = clean(req.body.full_name, 120);
    const email = clean(req.body.email, 254).toLowerCase();
    const phone = clean(req.body.phone, 40);
    const category = clean(req.body.category, 80);
    const subject = clean(req.body.subject, 160);
    const message = clean(req.body.message, 5000);

    if (!full_name || !validEmail(email) || !category || !subject || message.length < 10) {
      return res.status(400).json({ error: "Please complete all required fields with valid information." });
    }
    const result = await pool.query(
      `INSERT INTO inquiries (full_name,email,phone,category,subject,message)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, full_name, email, phone, category, subject, message, status, created_at`,
      [full_name, email, phone, category, subject, message]
    );
    const inquiry = result.rows[0];
    try {
      await sendNotification(inquiry);
    } catch (emailError) {
      console.error("Notification failed:", emailError.message);
    }
    res.status(201).json({ ok: true, reference: `VW-${String(inquiry.id).padStart(6, "0")}` });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We could not submit your inquiry. Please try again." });
  }
});

app.post("/api/admin/login", loginLimiter, sameOrigin, async (req, res) => {
  const username = clean(req.body.username, 80);
  const password = String(req.body.password || "");
  const validUser = crypto.timingSafeEqual(
    Buffer.from(username.padEnd(80, "\0").slice(0, 80)),
    Buffer.from(String(process.env.ADMIN_USERNAME).padEnd(80, "\0").slice(0, 80))
  );
  const validPassword = await bcrypt.compare(password, await bcrypt.hash(process.env.ADMIN_PASSWORD, 10));
  if (!validUser || !validPassword) return res.status(401).json({ error: "Invalid username or password." });
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: "Could not start session." });
    req.session.admin = true;
    res.json({ ok: true });
  });
});

app.post("/api/admin/logout", adminOnly, sameOrigin, (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("vwportal.sid");
    res.json({ ok: true });
  });
});
app.get("/api/admin/me", (req, res) => res.json({ authenticated: !!req.session.admin }));

app.get("/api/admin/inquiries", adminOnly, async (req, res) => {
  try {
    const status = clean(req.query.status, 20);
    const q = clean(req.query.q, 120);
    const params = [];
    let where = [];
    if (["Pending", "In Progress", "Resolved"].includes(status)) {
      params.push(status); where.push(`status = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      where.push(`(full_name ILIKE $${params.length} OR email ILIKE $${params.length} OR subject ILIKE $${params.length} OR CAST(id AS TEXT) ILIKE $${params.length})`);
    }
    const sql = `SELECT id,full_name,email,phone,category,subject,message,status,created_at
      FROM inquiries ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY created_at DESC LIMIT 300`;
    const result = await pool.query(sql, params);
    res.json({ inquiries: result.rows });
  } catch (error) {
    console.error(error); res.status(500).json({ error: "Could not load inquiries." });
  }
});

app.patch("/api/admin/inquiries/:id", adminOnly, sameOrigin, async (req, res) => {
  const id = Number(req.params.id);
  const status = clean(req.body.status, 20);
  if (!Number.isSafeInteger(id) || id < 1 || !["Pending", "In Progress", "Resolved"].includes(status)) {
    return res.status(400).json({ error: "Invalid inquiry or status." });
  }
  const result = await pool.query(
    "UPDATE inquiries SET status=$1 WHERE id=$2 RETURNING id,status",
    [status, id]
  );
  if (!result.rowCount) return res.status(404).json({ error: "Inquiry not found." });
  res.json({ ok: true, inquiry: result.rows[0] });
});

app.get("/api/admin/export.csv", adminOnly, async (req, res) => {
  const result = await pool.query("SELECT id,full_name,email,phone,category,subject,message,status,created_at FROM inquiries ORDER BY created_at DESC");
  const headers = ["id","full_name","email","phone","category","subject","message","status","created_at"];
  const safe = value => {
    let s = String(value ?? "").replace(/[\r\n]+/g, " ");
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.join(","), ...result.rows.map(row => headers.map(h => safe(row[h])).join(","))].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="customer-inquiries.csv"');
  res.send(csv);
});

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

init().then(() => {
  app.listen(PORT, () => console.log(`Portal listening on ${PORT}`));
}).catch(error => {
  console.error("Database initialization failed:", error);
  process.exit(1);
});
