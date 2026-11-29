require('dotenv').config();
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const pool = require('./config/database');

const app = express();
const PORT = process.env.PORT || 3000;
const publicDir = path.join(__dirname, 'public');
const schema = fs.readFileSync(path.join(__dirname, 'database/schema.sql'), 'utf8');

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'development-only-change-this-secret',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }
}));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use(express.static(publicDir));

const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });
const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const clean = (v, max=500) => String(v || '').trim().slice(0,max);
const makeRef = prefix => prefix + '-' + crypto.randomBytes(5).toString('hex').toUpperCase();

async function notify(subject, html) {
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM || !process.env.SUPPORT_NOTIFICATION_EMAIL) return;
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method:'POST',
      headers:{'Authorization':`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},
      body:JSON.stringify({from:process.env.RESEND_FROM,to:[process.env.SUPPORT_NOTIFICATION_EMAIL],subject,html})
    });
    if (!resp.ok) console.error('Email notification failed:', await resp.text());
  } catch (e) { console.error('Email notification error:', e.message); }
}
const requireCustomer = (req,res,next) => req.session.customer ? next() : res.status(401).json({error:'Please sign in to continue.'});
const requireAdmin = (req,res,next) => req.session.admin ? next() : res.status(401).json({error:'Administrator sign-in required.'});

async function init() {
  await pool.query(schema);
  if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
    await pool.query(
      `INSERT INTO admins(username,password_hash) VALUES($1,$2)
       ON CONFLICT(username) DO NOTHING`,
      [process.env.ADMIN_USERNAME, hash]
    );
  }
}
app.get('/health', (req,res) => res.json({ok:true}));
app.get('/', (req,res) => res.sendFile(path.join(publicDir,'index.html')));
app.get('/how-it-works', (req,res) => res.sendFile(path.join(publicDir,'how-it-works.html')));
app.get('/customer/register', (req,res) => res.sendFile(path.join(publicDir,'customer/register.html')));
app.get('/customer/login', (req,res) => res.sendFile(path.join(publicDir,'customer/login.html')));
app.get('/customer/dashboard', (req,res) => res.sendFile(path.join(publicDir,'customer/dashboard.html')));
app.get('/admin/login', (req,res) => res.sendFile(path.join(publicDir,'admin/login.html')));
app.get('/admin/dashboard', (req,res) => res.sendFile(path.join(publicDir,'admin/dashboard.html')));
app.get('/support', (req,res) => res.sendFile(path.join(publicDir,'support.html')));

app.post('/api/auth/register', authLimit, async (req,res) => {
  const name=clean(req.body.fullName,120), email=clean(req.body.email,254).toLowerCase(), password=String(req.body.password||'');
  if (!name || !emailOk(email) || password.length < 10 || password.length > 100)
    return res.status(400).json({error:'Enter your name, a valid email, and a password of at least 10 characters.'});
  try {
    const hash=await bcrypt.hash(password,12);
    const result=await pool.query('INSERT INTO users(full_name,email,password_hash) VALUES($1,$2,$3) RETURNING id,full_name,email',[name,email,hash]);
    req.session.customer={id:result.rows[0].id,name:result.rows[0].full_name,email:result.rows[0].email};
    res.status(201).json({ok:true});
  } catch(e) { res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'An account with this email already exists.':'Could not create account.'}); }
});
app.post('/api/auth/login', authLimit, async (req,res) => {
  const email=clean(req.body.email,254).toLowerCase(), password=String(req.body.password||'');
  const q=await pool.query('SELECT id,full_name,email,password_hash FROM users WHERE email=$1',[email]);
  if (!q.rowCount || !(await bcrypt.compare(password,q.rows[0].password_hash))) return res.status(401).json({error:'Email or password is incorrect.'});
  req.session.customer={id:q.rows[0].id,name:q.rows[0].full_name,email:q.rows[0].email};
  res.json({ok:true});
});
app.post('/api/auth/logout',(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/me',requireCustomer,(req,res)=>res.json({customer:req.session.customer}));

app.post('/api/withdrawals',requireCustomer,async(req,res)=>{
  const asset=clean(req.body.asset,20), network=clean(req.body.network,40), address=clean(req.body.address,200);
  const amount=Number(req.body.amount), note=clean(req.body.note,500);
  if (!['USDT','BTC','ETH','USDC'].includes(asset) || !['TRC20','ERC20','BEP20','Bitcoin','Ethereum'].includes(network) || !Number.isFinite(amount) || amount<=0 || amount>1e12 || !address || address.length<8)
    return res.status(400).json({error:'Check the asset, network, amount and destination address.'});
  const reference=makeRef('VWP');
  const result=await pool.query(
    `INSERT INTO withdrawals(reference,user_id,asset,network,amount,destination_address,note)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING reference,status,created_at`,
    [reference,req.session.customer.id,asset,network,amount,address,note]
  );
  await notify('New withdrawal request received',`<p>Reference: ${reference}</p><p>Customer: ${clean(req.session.customer.email,254)}</p><p>Request received for administrative review. This is not a funds-transfer confirmation.</p>`);
  res.status(201).json({ok:true,withdrawal:result.rows[0]});
});
app.get('/api/withdrawals',requireCustomer,async(req,res)=>{
  const q=await pool.query(`SELECT reference,asset,network,amount,destination_address,note,status,admin_note,created_at,updated_at
    FROM withdrawals WHERE user_id=$1 ORDER BY created_at DESC`,[req.session.customer.id]);
  res.json({withdrawals:q.rows});
});

app.post('/api/admin/login',authLimit,async(req,res)=>{
  const username=clean(req.body.username,80), password=String(req.body.password||'');
  const q=await pool.query('SELECT id,username,password_hash FROM admins WHERE username=$1',[username]);
  if(!q.rowCount || !(await bcrypt.compare(password,q.rows[0].password_hash))) return res.status(401).json({error:'Username or password is incorrect.'});
  req.session.admin={id:q.rows[0].id,username:q.rows[0].username};
  res.json({ok:true});
});
app.get('/api/admin/me',requireAdmin,(req,res)=>res.json({admin:req.session.admin}));
app.get('/api/admin/withdrawals',requireAdmin,async(req,res)=>{
  const q=await pool.query(`SELECT w.reference,w.asset,w.network,w.amount,w.destination_address,w.note,w.status,w.admin_note,w.created_at,w.updated_at,u.full_name,u.email
    FROM withdrawals w JOIN users u ON u.id=w.user_id ORDER BY w.created_at DESC`);
  res.json({withdrawals:q.rows});
});
app.patch('/api/admin/withdrawals/:reference',requireAdmin,async(req,res)=>{
  const status=clean(req.body.status,24), note=clean(req.body.adminNote,500);
  if(!['Pending','Under Review','Approved','Rejected'].includes(status)) return res.status(400).json({error:'Invalid status.'});
  const q=await pool.query(`UPDATE withdrawals SET status=$1,admin_note=$2,updated_at=NOW()
    WHERE reference=$3 RETURNING reference,status,admin_note`,[status,note,clean(req.params.reference,32)]);
  if(!q.rowCount) return res.status(404).json({error:'Request not found.'});
  await notify('Withdrawal request status updated',`<p>Reference: ${q.rows[0].reference}</p><p>New status: ${status}</p><p>A portal status update is not proof that cryptocurrency has been transferred.</p>`);
  res.json({ok:true,withdrawal:q.rows[0]});
});
app.get('/api/admin/customers',requireAdmin,async(req,res)=>{
  const q=await pool.query(`SELECT u.id,u.full_name,u.email,u.created_at,COUNT(w.id)::int AS request_count
    FROM users u LEFT JOIN withdrawals w ON w.user_id=u.id GROUP BY u.id ORDER BY u.created_at DESC`);
  res.json({customers:q.rows});
});
app.post('/api/support',async(req,res)=>{
  const name=clean(req.body.fullName,120), email=clean(req.body.email,254).toLowerCase(), subject=clean(req.body.subject,160), message=clean(req.body.message,2000);
  if(!name || !emailOk(email) || !subject || message.length<10) return res.status(400).json({error:'Complete all fields with a valid email and a message of at least 10 characters.'});
  const reference=makeRef('SUP');
  await pool.query('INSERT INTO support_tickets(reference,full_name,email,subject,message) VALUES($1,$2,$3,$4,$5)',[reference,name,email,subject,message]);
  await notify('New support inquiry',`<p>Reference: ${reference}</p><p>${subject}</p><p>${message.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}</p>`);
  res.status(201).json({ok:true,reference});
});

app.use((err,req,res,next)=>{ console.error(err); res.status(500).json({error:'An unexpected server error occurred.'}); });
init().then(()=>app.listen(PORT,()=>console.log(`Virtual Wallet Support Portal listening on ${PORT}`)))
.catch(err=>{console.error('Startup failed:',err);process.exit(1);});
