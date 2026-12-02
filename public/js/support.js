document.addEventListener('DOMContentLoaded',()=>{
 const sf=document.getElementById('supportForm'),sr=document.getElementById('supportResult');
 sf.addEventListener('submit',async e=>{
  e.preventDefault();
  try{
   const d=await api('/anonymous',{method:'POST',body:{message:sf.message.value}});
   show(sr,`Обращение отправлено. Твой код: ${d.code}. Сохрани его — он понадобится для проверки статуса и ответа администратора.`,'success');
   sf.reset();
  }catch(err){show(sr,err.message,'error')}
 });
 const tf=document.getElementById('statusForm'),tr=document.getElementById('statusResult');
 tf.addEventListener('submit',async e=>{
  e.preventDefault();
  try{
   const d=await api('/anonymous/status',{method:'POST',body:{code:tf.code.value}});
   tr.replaceChildren();
   const status=document.createElement('p');status.textContent=`Статус: ${d.status}. Создано: ${dateTime(d.created_at)}`;
   tr.append(status);
   if(d.admin_reply){
    const title=document.createElement('strong');title.textContent='Ответ администратора';
    const reply=document.createElement('p');reply.textContent=d.admin_reply;
    tr.append(title,reply);
   } else {
    const pending=document.createElement('p');pending.className='muted';pending.textContent='Ответ администратора пока не добавлен.';
    tr.append(pending);
   }
   tr.className='notice success';
  }catch(err){show(tr,err.message,'error')}
 });
});
