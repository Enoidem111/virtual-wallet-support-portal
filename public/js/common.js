async function api(url, options={}){const res=await fetch(url,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||'Request failed');return data}
function showMessage(el,text){el.textContent=text}
function fmtDate(v){return new Date(v).toLocaleString()}
