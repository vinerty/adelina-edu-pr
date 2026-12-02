const API = '/api';
function token(){return localStorage.getItem('ryadom_token')}
async function api(url, options={}) {
 const headers={...(options.headers||{})};
 if(token()) headers.Authorization='Bearer '+token();
 if(options.body && typeof options.body!=='string'){headers['Content-Type']='application/json';options.body=JSON.stringify(options.body)}
 const r=await fetch(API+url,{...options,headers});
 const data=await r.json().catch(()=>({}));
 if(!r.ok) throw new Error(data.error||'Ошибка запроса');
 return data;
}
function show(el,msg,type='notice'){el.className='notice '+(type==='error'?'error':type==='success'?'success':'');el.textContent=msg}
function dateTime(v){return new Date(v).toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'})}
function escapeText(v){return String(v??'')}


// Плавное появление блоков и лёгкий параллакс при прокрутке.
document.addEventListener('DOMContentLoaded', () => {
  const items = document.querySelectorAll('[data-reveal]');
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('revealed');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    items.forEach(item => observer.observe(item));
  } else items.forEach(item => item.classList.add('revealed'));

  const parallax = [...document.querySelectorAll('[data-parallax]')];
  let ticking = false;
  const update = () => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      parallax.forEach(item => {
        const speed = Number(item.dataset.parallax || 0.08);
        const rect = item.getBoundingClientRect();
        const offset = (rect.top + rect.height / 2 - window.innerHeight / 2) * speed;
        item.style.transform = `translate3d(0, ${Math.max(-45, Math.min(45, -offset))}px, 0)`;
      });
    }
    ticking = false;
  };
  window.addEventListener('scroll', () => {
    if (!ticking) { requestAnimationFrame(update); ticking = true; }
  }, { passive: true });
  update();

  const path = location.pathname === '/' ? '/' : location.pathname;
  document.querySelectorAll('.nav a').forEach(a => {
    if (a.getAttribute('href') === path) a.classList.add('active');
  });
});
