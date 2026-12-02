require('dotenv').config();
const express = require('express');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL || !process.env.JWT_SECRET) {
  console.error('Заполните DATABASE_URL и JWT_SECRET в .env');
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '30kb' }));
app.use(express.urlencoded({ extended: false }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300 }));
const anonymousLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Слишком много обращений. Попробуйте отправить сообщение позже.' }
});
app.use(express.static(path.join(__dirname, 'public')));

const sign = u => jwt.sign({ id:u.id, role:u.role }, process.env.JWT_SECRET, { expiresIn:'8h' });
async function auth(req,res,next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
    if (!token) return res.status(401).json({error:'Необходима авторизация'});
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const q = await pool.query('SELECT id,name,email,role,is_blocked FROM users WHERE id=$1',[payload.id]);
    if (!q.rowCount || q.rows[0].is_blocked) return res.status(403).json({error:'Доступ запрещён'});
    req.user=q.rows[0]; next();
  } catch { res.status(401).json({error:'Сессия недействительна'}); }
}
const role = r => (req,res,next) => req.user.role===r ? next() : res.status(403).json({error:'Недостаточно прав'});
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);

app.get('/api/health', asyncRoute(async(req,res)=>{
  await pool.query('SELECT 1'); res.json({status:'ok',database:'connected'});
}));
app.post('/api/register', asyncRoute(async(req,res)=>{
  const {name,email,password}=req.body;
  if (!name || String(name).trim().length < 2 || String(name).trim().length > 120 ||
      !email || String(email).length > 180 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !password || String(password).length < 8 || String(password).length > 128)
    return res.status(400).json({error:'Имя должно содержать 2–120 символов, почта — не более 180 символов, пароль — 8–128 символов'});
  const hash=await bcrypt.hash(password,12);
  try {
    const q=await pool.query("INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email,role",[name.trim(),email.toLowerCase().trim(),hash]);
    res.status(201).json({token:sign(q.rows[0]),user:q.rows[0]});
  } catch(e) { if(e.code==='23505') return res.status(409).json({error:'Такая почта уже зарегистрирована'}); throw e; }
}));
app.post('/api/login', asyncRoute(async(req,res)=>{
  const {email,password}=req.body;
  const q=await pool.query('SELECT * FROM users WHERE email=$1',[String(email||'').toLowerCase().trim()]);
  if(!q.rowCount || !(await bcrypt.compare(password||'',q.rows[0].password_hash))) return res.status(401).json({error:'Неверная почта или пароль'});
  const u=q.rows[0]; if(u.is_blocked) return res.status(403).json({error:'Учётная запись заблокирована'});
  res.json({token:sign(u),user:{id:u.id,name:u.name,email:u.email,role:u.role}});
}));
app.get('/api/me',auth,(req,res)=>res.json({user:req.user}));

app.get('/api/psychologists',asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT p.id,u.name,p.specialization,p.experience,p.description,p.price
 FROM psychologists p JOIN users u ON u.id=p.user_id WHERE p.is_active=true AND u.is_blocked=false ORDER BY p.id`);
 res.json({psychologists:q.rows});
}));
app.get('/api/slots/:psychologistId',asyncRoute(async(req,res)=>{
 const psychologistId=Number(req.params.psychologistId);
 if(!Number.isInteger(psychologistId)||psychologistId<1) return res.status(400).json({error:'Некорректно выбран психолог'});
 const q=await pool.query(`SELECT s.id,s.starts_at,s.ends_at FROM slots s
 WHERE s.psychologist_id=$1 AND s.is_available=true AND s.starts_at>NOW()
 AND NOT EXISTS(SELECT 1 FROM appointments a WHERE a.slot_id=s.id AND a.status IN ('pending','confirmed','completed'))
 ORDER BY s.starts_at`,[psychologistId]);
 res.json({slots:q.rows});
}));
app.post('/api/appointments',auth,role('user'),asyncRoute(async(req,res)=>{
 const slotId=Number(req.body.slotId), psychologistId=Number(req.body.psychologistId);
 if (!Number.isInteger(slotId) || slotId < 1 || !Number.isInteger(psychologistId) || psychologistId < 1)
   return res.status(400).json({error:'Сначала выберите психолога и свободное время'});
 const c=await pool.connect();
 try {
  await c.query('BEGIN');
  const s=await c.query('SELECT * FROM slots WHERE id=$1 AND psychologist_id=$2 AND is_available=true AND starts_at>NOW() FOR UPDATE',[slotId,psychologistId]);
  if(!s.rowCount) { await c.query('ROLLBACK'); return res.status(404).json({error:'Выбранное время сессии не найдено или уже недоступно. Обновите список свободного времени.'}); }
  const exists=await c.query("SELECT 1 FROM appointments WHERE slot_id=$1 AND status IN ('pending','confirmed','completed')",[slotId]);
  if(exists.rowCount) { await c.query('ROLLBACK'); return res.status(409).json({error:'Это время уже занято'}); }
  const a=await c.query("INSERT INTO appointments(user_id,psychologist_id,slot_id) VALUES($1,$2,$3) RETURNING id",[req.user.id,psychologistId,slotId]);
  await c.query('COMMIT'); res.status(201).json({message:'Заявка на консультацию создана',id:a.rows[0].id});
 } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));
app.get('/api/my-appointments',auth,asyncRoute(async(req,res)=>{
 let q;
 if(req.user.role==='user') q=await pool.query(`SELECT a.id,a.status,s.starts_at,s.ends_at,u.name AS psychologist_name,p.specialization
 FROM appointments a JOIN slots s ON s.id=a.slot_id JOIN psychologists p ON p.id=a.psychologist_id
 JOIN users u ON u.id=p.user_id WHERE a.user_id=$1 ORDER BY s.starts_at DESC`,[req.user.id]);
 else q=await pool.query(`SELECT a.id,a.status,s.starts_at,s.ends_at,u.name AS client_name
 FROM appointments a JOIN slots s ON s.id=a.slot_id JOIN users u ON u.id=a.user_id
 JOIN psychologists p ON p.id=a.psychologist_id WHERE p.user_id=$1 ORDER BY s.starts_at DESC`,[req.user.id]);
 res.json({appointments:q.rows});
}));
app.post('/api/anonymous',anonymousLimiter,asyncRoute(async(req,res)=>{
 const message=String(req.body.message||'').trim();
 if(message.length<10 || message.length>2000) return res.status(400).json({error:'Сообщение должно содержать от 10 до 2000 символов'});
 const code=crypto.randomBytes(5).toString('hex').toUpperCase();
 const hash=crypto.createHash('sha256').update(code).digest('hex');
 await pool.query('INSERT INTO anonymous_requests(tracking_hash,message) VALUES($1,$2)',[hash,message]);
 res.status(201).json({code,message:'Обращение отправлено. Сохраните код для проверки статуса.'});
}));
app.post('/api/anonymous/status',asyncRoute(async(req,res)=>{
 const code=String(req.body.code||'').trim().toUpperCase();
 const hash=crypto.createHash('sha256').update(code).digest('hex');
 const q=await pool.query('SELECT status,admin_reply,created_at FROM anonymous_requests WHERE tracking_hash=$1',[hash]);
 if(!q.rowCount) return res.status(404).json({error:'Обращение с таким кодом не найдено'});
 res.json(q.rows[0]);
}));

// Conversations are limited to the appointment's client and assigned psychologist.
app.get('/api/conversations',auth,asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT a.id,a.status,s.starts_at,
 CASE WHEN a.user_id=$1 THEN pu.name ELSE cu.name END AS peer_name,
 (SELECT body FROM messages m WHERE m.appointment_id=a.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
 FROM appointments a JOIN slots s ON s.id=a.slot_id
 JOIN psychologists p ON p.id=a.psychologist_id JOIN users pu ON pu.id=p.user_id
 JOIN users cu ON cu.id=a.user_id
 WHERE (a.user_id=$1 OR p.user_id=$1) AND a.status IN ('pending','confirmed','completed')
 ORDER BY s.starts_at DESC`,[req.user.id]);
 res.json({conversations:q.rows});
}));
async function canAccessChat(userId,appointmentId) {
 const q=await pool.query(`SELECT a.id FROM appointments a JOIN psychologists p ON p.id=a.psychologist_id
 WHERE a.id=$1 AND (a.user_id=$2 OR p.user_id=$2) AND a.status IN ('pending','confirmed','completed')`,[appointmentId,userId]);
 return q.rowCount>0;
}
app.get('/api/messages/:appointmentId',auth,asyncRoute(async(req,res)=>{
 if(!await canAccessChat(req.user.id,req.params.appointmentId)) return res.status(403).json({error:'Нет доступа к переписке'});
 const q=await pool.query(`SELECT m.id,m.body,m.created_at,m.sender_id,u.name AS sender_name
 FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.appointment_id=$1 ORDER BY m.created_at`,[req.params.appointmentId]);
 res.json({messages:q.rows});
}));
app.post('/api/messages/:appointmentId',auth,asyncRoute(async(req,res)=>{
 if(!await canAccessChat(req.user.id,req.params.appointmentId)) return res.status(403).json({error:'Нет доступа к переписке'});
 const body=String(req.body.message||'').trim();
 if(!body || body.length>2000) return res.status(400).json({error:'Сообщение должно содержать от 1 до 2000 символов'});
 const q=await pool.query('INSERT INTO messages(appointment_id,sender_id,body) VALUES($1,$2,$3) RETURNING id,body,created_at,sender_id',[req.params.appointmentId,req.user.id,body]);
 res.status(201).json({message:q.rows[0]});
}));

// Psychologist tools
app.get('/api/psychologist/slots',auth,role('psychologist'),asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT s.* FROM slots s JOIN psychologists p ON p.id=s.psychologist_id WHERE p.user_id=$1 AND s.starts_at>NOW() ORDER BY s.starts_at`,[req.user.id]);
 res.json({slots:q.rows});
}));
app.post('/api/psychologist/slots',auth,role('psychologist'),asyncRoute(async(req,res)=>{
 const start=new Date(req.body.startsAt),end=new Date(req.body.endsAt);
 if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start||start<=new Date()||end-start>4*60*60*1000)
   return res.status(400).json({error:'Проверьте дату и время. Интервал должен быть будущим и не превышать 4 часа.'});
 const p=await pool.query('SELECT id FROM psychologists WHERE user_id=$1',[req.user.id]);
 if(!p.rowCount) return res.status(404).json({error:'Профиль психолога не найден'});
 const q=await pool.query('INSERT INTO slots(psychologist_id,starts_at,ends_at) VALUES($1,$2,$3) RETURNING *',[p.rows[0].id,start,end]);
 res.status(201).json({slot:q.rows[0]});
}));
app.patch('/api/psychologist/appointments/:id',auth,role('psychologist'),asyncRoute(async(req,res)=>{
 const status=req.body.status;
 if(!['confirmed','cancelled','completed'].includes(status)) return res.status(400).json({error:'Недопустимый статус'});
 const q=await pool.query(`UPDATE appointments a SET status=$1 FROM psychologists p
 WHERE a.psychologist_id=p.id AND p.user_id=$2 AND a.id=$3 RETURNING a.id,a.status`,[status,req.user.id,req.params.id]);
 if(!q.rowCount) return res.status(404).json({error:'Запись не найдена'});
 res.json({appointment:q.rows[0]});
}));

// Administrator API
app.use('/api/admin',auth,role('admin'));
app.get('/api/admin/stats',asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT (SELECT count(*) FROM users) users,
 (SELECT count(*) FROM appointments) appointments,
 (SELECT count(*) FROM anonymous_requests) requests,
 (SELECT count(*) FROM psychologists WHERE is_active) psychologists`);
 res.json(q.rows[0]);
}));
app.get('/api/admin/users',asyncRoute(async(req,res)=>{
 const q=await pool.query('SELECT id,name,email,role,is_blocked,created_at FROM users ORDER BY created_at DESC');
 res.json({users:q.rows});
}));
app.patch('/api/admin/users/:id/block',asyncRoute(async(req,res)=>{
 const blocked=!!req.body.blocked;
 if(Number(req.params.id)===req.user.id) return res.status(400).json({error:'Нельзя заблокировать собственную учётную запись'});
 const q=await pool.query('UPDATE users SET is_blocked=$1 WHERE id=$2 RETURNING id,is_blocked',[blocked,req.params.id]);
 if(!q.rowCount) return res.status(404).json({error:'Пользователь не найден'});
 res.json(q.rows[0]);
}));
// Создание учётной записи психолога и его профиля из админ-панели.
app.post('/api/admin/psychologists',asyncRoute(async(req,res)=>{
 const name=String(req.body.name||'').trim();
 const email=String(req.body.email||'').trim().toLowerCase();
 const password=String(req.body.password||'');
 const specialization=String(req.body.specialization||'').trim();
 const experience=Number(req.body.experience);
 const description=String(req.body.description||'').trim();
 const price=Number(req.body.price||0);
 if(name.length<2||name.length>120) return res.status(400).json({error:'Имя должно содержать от 2 до 120 символов'});
 if(email.length>180||!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({error:'Укажите корректную почту (до 180 символов)'});
 if(password.length<8||password.length>128) return res.status(400).json({error:'Пароль должен содержать от 8 до 128 символов'});
 if(specialization.length<2||specialization.length>120) return res.status(400).json({error:'Специализация должна содержать от 2 до 120 символов'});
 if(!Number.isInteger(experience)||experience<0||experience>60) return res.status(400).json({error:'Опыт должен быть от 0 до 60 лет'});
 if(description.length>1000) return res.status(400).json({error:'Описание не должно превышать 1000 символов'});
 if(!Number.isInteger(price)||price<0||price>1000000) return res.status(400).json({error:'Стоимость должна быть от 0 до 1 000 000 рублей'});
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const hash=await bcrypt.hash(password,12);
  const u=await client.query(
   "INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'psychologist') RETURNING id,name,email",
   [name,email,hash]
  );
  const profile=await client.query(
   'INSERT INTO psychologists(user_id,specialization,experience,description,price) VALUES($1,$2,$3,$4,$5) RETURNING id',
   [u.rows[0].id,specialization,experience,description,price]
  );
  await client.query('COMMIT');
  res.status(201).json({psychologist:{id:profile.rows[0].id,userId:u.rows[0].id,name,email,specialization}});
 } catch(e) {
  await client.query('ROLLBACK');
  if(e.code==='23505') return res.status(409).json({error:'Пользователь с такой почтой уже существует'});
  throw e;
 } finally { client.release(); }
}));
app.get('/api/admin/appointments',asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT a.id,a.status,s.starts_at,cu.name client_name,pu.name psychologist_name
 FROM appointments a JOIN slots s ON s.id=a.slot_id JOIN users cu ON cu.id=a.user_id
 JOIN psychologists p ON p.id=a.psychologist_id JOIN users pu ON pu.id=p.user_id ORDER BY s.starts_at DESC`);
 res.json({appointments:q.rows});
}));
app.get('/api/admin/requests',asyncRoute(async(req,res)=>{
 const q=await pool.query('SELECT id,message,status,admin_reply,created_at FROM anonymous_requests ORDER BY created_at DESC');
 res.json({requests:q.rows});
}));
app.patch('/api/admin/requests/:id',asyncRoute(async(req,res)=>{
 const allowed=['Получено','В работе','Завершено'];
 if(!allowed.includes(req.body.status)) return res.status(400).json({error:'Недопустимый статус'});
 const q=await pool.query('UPDATE anonymous_requests SET status=$1 WHERE id=$2 RETURNING id,status',[req.body.status,req.params.id]);
 if(!q.rowCount) return res.status(404).json({error:'Обращение не найдено'});
 res.json(q.rows[0]);
}));
app.patch('/api/admin/requests/:id/reply',asyncRoute(async(req,res)=>{
 const reply=String(req.body.reply||'').trim();
 if(reply.length>2000) return res.status(400).json({error:'Ответ не должен превышать 2000 символов'});
 if(!reply) return res.status(400).json({error:'Введите текст ответа'});
 const q=await pool.query('UPDATE anonymous_requests SET admin_reply=$1 WHERE id=$2 RETURNING id,admin_reply',[reply,req.params.id]);
 if(!q.rowCount) return res.status(404).json({error:'Обращение не найдено'});
 res.json(q.rows[0]);
}));

app.use((req,res)=>res.status(404).sendFile(path.join(__dirname,'public','404.html')));
app.use((err,req,res,next)=>{
 console.error(err);
 res.status(500).json({error:'Внутренняя ошибка сервера'});
});
const port=process.env.PORT||3000;
pool.query('SELECT 1')
.then(async()=>{
  // Мягкая миграция для уже созданной базы данных.
  await pool.query("ALTER TABLE anonymous_requests ADD COLUMN IF NOT EXISTS admin_reply VARCHAR(2000)");
  await pool.query("ALTER TABLE anonymous_requests ADD CONSTRAINT anonymous_message_length_limit CHECK (char_length(message) <= 2000) NOT VALID")
    .catch(e=>{ if(e.code!=='42710') throw e; });
  await pool.query("ALTER TABLE messages ADD CONSTRAINT messages_body_length_limit CHECK (char_length(body) <= 2000) NOT VALID")
    .catch(e=>{ if(e.code!=='42710') throw e; });
  app.listen(port,()=>console.log(`Рядом запущен: http://localhost:${port}`));
})
.catch(e=>{console.error('Не удалось подключиться к PostgreSQL:',e.message);process.exit(1);});
