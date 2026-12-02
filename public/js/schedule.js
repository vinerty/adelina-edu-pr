document.addEventListener('DOMContentLoaded', async () => {
  const ps=document.getElementById('psychologistSelect');
  const ss=document.getElementById('slotSelect');
  const form=document.getElementById('bookingForm');
  const out=document.getElementById('bookingResult');

  const resetSlots=(message='Сначала выбери психолога')=>{
    ss.replaceChildren();
    const o=document.createElement('option');o.value='';o.textContent=message;ss.append(o);
  };

  async function loadSlots(){
    if(!ps.value){resetSlots();return}
    ss.replaceChildren();
    const loading=document.createElement('option');loading.value='';loading.textContent='Загрузка свободного времени…';ss.append(loading);
    try{
      const d=await api('/slots/'+encodeURIComponent(ps.value));
      resetSlots(d.slots.length?'Выбери свободное время':'Свободного времени пока нет');
      d.slots.forEach(slot=>{
        const o=document.createElement('option');
        o.value=slot.id;
        o.textContent=`${dateTime(slot.starts_at)} — ${new Date(slot.ends_at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}`;
        ss.append(o);
      });
    }catch(e){resetSlots('Не удалось загрузить время');show(out,e.message,'error')}
  }

  try{
    const d=await api('/psychologists');
    ps.replaceChildren();
    const first=document.createElement('option');first.value='';first.textContent='Выбери специалиста';ps.append(first);
    d.psychologists.forEach(p=>{
      const o=document.createElement('option');o.value=p.id;o.textContent=`${p.name} — ${p.specialization}`;ps.append(o);
    });
    if(!d.psychologists.length) resetSlots('Специалисты пока не добавлены');
  }catch(e){show(out,e.message,'error')}

  ps.addEventListener('change',loadSlots);
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(!ps.value||!ss.value){show(out,'Выбери психолога и доступное время сессии.','error');return}
    try{
      const d=await api('/appointments',{method:'POST',body:{psychologistId:Number(ps.value),slotId:Number(ss.value)}});
      show(out,d.message,'success');
      await loadSlots();
    }catch(e){
      show(out,e.message,'error');
      if(e.message.toLowerCase().includes('время')||e.message.toLowerCase().includes('сессии')) await loadSlots();
    }
  });
});
