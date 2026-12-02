document.addEventListener('DOMContentLoaded', async () => {
  const stats = document.getElementById('stats');
  const table = (headers, rows) => {
    const t = document.createElement('table');
    const thead = document.createElement('tr');
    headers.forEach(x => { const th=document.createElement('th'); th.textContent=x; thead.append(th); });
    t.append(thead); rows.forEach(row=>t.append(row)); return t;
  };
  const cell = value => { const td=document.createElement('td'); td.textContent=value ?? ''; return td; };

  const psychForm=document.getElementById('psychologistForm');
  psychForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const out=document.getElementById('psychologistResult');
    const body=Object.fromEntries(new FormData(psychForm));
    body.experience=Number(body.experience); body.price=Number(body.price);
    try {
      const d=await api('/admin/psychologists',{method:'POST',body});
      show(out,`Психолог ${d.psychologist.name} добавлен. Данные для входа: ${d.psychologist.email}.`,'success');
      psychForm.reset();
    } catch(err) { show(out,err.message,'error'); }
  });

  try {
    const s = await api('/admin/stats');
    stats.replaceChildren();
    [['Пользователи',s.users],['Консультации',s.appointments],['Анонимные обращения',s.requests],['Психологи',s.psychologists]]
      .forEach(([k,v])=>{ const c=document.createElement('div'); c.className='card'; const h=document.createElement('h2'); h.textContent=v; const p=document.createElement('p'); p.textContent=k; c.append(h,p); stats.append(c); });

    const u=await api('/admin/users');
    document.getElementById('users').replaceChildren(table(['Имя','Почта','Роль','Статус','Действие'],u.users.map(x=>{
      const tr=document.createElement('tr');
      [x.name,x.email,x.role,x.is_blocked?'Заблокирован':'Активен'].forEach(v=>tr.append(cell(v)));
      const td=document.createElement('td'),b=document.createElement('button'); b.className='secondary'; b.textContent=x.is_blocked?'Разблокировать':'Заблокировать';
      b.onclick=async()=>{try{await api('/admin/users/'+x.id+'/block',{method:'PATCH',body:{blocked:!x.is_blocked}});location.reload()}catch(e){alert(e.message)}};
      td.append(b);tr.append(td);return tr;
    })));

    const a=await api('/admin/appointments');
    document.getElementById('appointments').replaceChildren(table(['Клиент','Психолог','Дата','Статус'],a.appointments.map(x=>{
      const tr=document.createElement('tr');[x.client_name,x.psychologist_name,dateTime(x.starts_at),x.status].forEach(v=>tr.append(cell(v)));return tr;
    })));

    const r=await api('/admin/requests');
    document.getElementById('requests').replaceChildren(table(['Анонимное обращение','Дата','Статус','Ответ администратора','Действие'],r.requests.map(x=>{
      const tr=document.createElement('tr');
      tr.append(cell(x.message),cell(dateTime(x.created_at)));
      const status=cell(x.status);tr.append(status);
      const replyCell=document.createElement('td'),reply=document.createElement('textarea');
      reply.rows=3;reply.maxLength=2000;reply.placeholder='Напишите ответ пользователю (до 2000 символов)';reply.value=x.admin_reply||'';
      replyCell.append(reply);
      const action=document.createElement('td');
      const save=document.createElement('button');save.textContent='Сохранить ответ';
      save.onclick=async()=>{try{await api('/admin/requests/'+x.id+'/reply',{method:'PATCH',body:{reply:reply.value}});show(replyCell,'Ответ сохранён. Он появится при проверке кода обращения.','success');replyCell.append(reply)}catch(e){alert(e.message)}};
      const sel=document.createElement('select');
      ['Получено','В работе','Завершено'].forEach(v=>{const o=document.createElement('option');o.value=v;o.textContent=v;o.selected=v===x.status;sel.append(o)});
      sel.onchange=async()=>{try{await api('/admin/requests/'+x.id,{method:'PATCH',body:{status:sel.value}});status.textContent=sel.value}catch(e){alert(e.message)}};
      action.append(sel,document.createElement('br'),save);
      tr.append(replyCell,action);return tr;
    })));
  } catch(e) { stats.textContent=e.message+' — войдите под учётной записью администратора.'; }
});
