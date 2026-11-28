const $ = (s) => document.querySelector(s);
$("#year").textContent = new Date().getFullYear();

const form = $("#inquiry-form");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button[type=submit]");
  const message = $("#form-message");
  button.disabled = true;
  button.querySelector("span").textContent = "Sending...";
  message.className = "form-message";
  message.textContent = "";
  const payload = Object.fromEntries(new FormData(form).entries());
  try {
    const response = await fetch("/api/inquiries", {
      method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Submission failed.");
    form.reset();
    message.textContent = `Your inquiry has been received. Reference: ${data.reference}.`;
  } catch (error) {
    message.className = "form-message error";
    message.textContent = error.message;
  } finally {
    button.disabled = false;
    button.querySelector("span").textContent = "Send inquiry";
  }
});

const modal = $("#admin-modal");
$("#admin-open").addEventListener("click", () => { modal.classList.add("show"); modal.setAttribute("aria-hidden","false"); });
$("#modal-close").addEventListener("click", closeModal);
modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });
function closeModal(){modal.classList.remove("show");modal.setAttribute("aria-hidden","true");}

const dashboard = $("#dashboard");
const loginForm = $("#login-form");
loginForm.addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#login-message");
  msg.className = "form-message"; msg.textContent = "";
  const payload = Object.fromEntries(new FormData(loginForm).entries());
  try {
    const r = await fetch("/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const d = await r.json(); if(!r.ok) throw new Error(d.error);
    closeModal(); loginForm.reset(); await showDashboard();
  } catch(err){msg.className="form-message error";msg.textContent=err.message;}
});

async function showDashboard(){
  const r = await fetch("/api/admin/me"); const d = await r.json();
  if(!d.authenticated){dashboard.hidden=true;return;}
  dashboard.hidden=false;
  await loadInquiries();
  dashboard.scrollIntoView({behavior:"smooth"});
}
async function loadInquiries(){
  const params = new URLSearchParams();
  if($("#search-input").value.trim()) params.set("q",$("#search-input").value.trim());
  if($("#status-filter").value) params.set("status",$("#status-filter").value);
  const box=$("#inquiry-list"), msg=$("#dash-message");
  box.innerHTML='<div class="empty">Loading inquiries…</div>';
  try{
    const r=await fetch(`/api/admin/inquiries?${params}`);const d=await r.json();
    if(!r.ok) throw new Error(d.error);
    box.replaceChildren();
    if(!d.inquiries.length){box.innerHTML='<div class="empty">No inquiries found.</div>';return;}
    d.inquiries.forEach(item=>{
      const card=document.createElement("article");card.className="inquiry";
      const head=document.createElement("div");head.className="inquiry-head";
      const title=document.createElement("div");
      const h=document.createElement("h4");h.textContent=`${item.subject} · VW-${String(item.id).padStart(6,"0")}`;
      const meta=document.createElement("div");meta.className="inquiry-meta";
      meta.textContent=`${item.full_name} · ${item.email}${item.phone?" · "+item.phone:""} · ${item.category} · ${new Date(item.created_at).toLocaleString()}`;
      title.append(h,meta);
      const pill=document.createElement("span");pill.className="status-pill";pill.textContent=item.status;
      head.append(title,pill);
      const body=document.createElement("p");body.className="inquiry-message";body.textContent=item.message;
      const controls=document.createElement("div");controls.className="inquiry-controls";
      const select=document.createElement("select");
      ["Pending","In Progress","Resolved"].forEach(s=>{const o=document.createElement("option");o.value=s;o.textContent=s;select.append(o);});
      select.value=item.status;
      select.addEventListener("change",async()=>{
        const r=await fetch(`/api/admin/inquiries/${item.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:select.value})});
        if(!r.ok){$("#dash-message").textContent="Could not update status.";return;}
        pill.textContent=select.value;$("#dash-message").textContent="Status updated.";
      });
      const mail=document.createElement("a");mail.className="outline-btn";mail.href=`mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent("Re: "+item.subject)}`;mail.textContent="Reply by email";
      controls.append(select,mail);card.append(head,body,controls);box.append(card);
    });
  }catch(err){box.innerHTML="";msg.className="form-message error";msg.textContent=err.message;}
}
let searchTimer;
$("#search-input").addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(loadInquiries,300);});
$("#status-filter").addEventListener("change",loadInquiries);
$("#refresh-btn").addEventListener("click",loadInquiries);
$("#export-btn").addEventListener("click",()=>{window.location.href="/api/admin/export.csv";});
$("#logout-btn").addEventListener("click",async()=>{await fetch("/api/admin/logout",{method:"POST"});dashboard.hidden=true;window.scrollTo({top:0,behavior:"smooth"});});
showDashboard();
