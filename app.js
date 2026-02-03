const LS_KEY = "cleanflow_explorer_v1";
const LANG_KEY = "cleanflow_lang";
const FORCE_DE_VIEWS = new Set(["time", "offer"]);

const state = {
  session: null,
  offerLines: [],
  lang: "pl",
  activeView: "dashboard"
};

/* Utils */
function $(s){ return document.querySelector(s); }
function $$(s){ return Array.from(document.querySelectorAll(s)); }
function uid(){ return Math.random().toString(16).slice(2) + Date.now().toString(16); }
function fmtMoney(x){ return Number(x||0).toFixed(2); }
function escapeHtml(s){
  return String(s ?? "")
    .replaceAll("&","&amp;").replaceAll("<","&lt;")
    .replaceAll(">","&gt;").replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}
function nowISODate(){
  const d=new Date(); const mm=String(d.getMonth()+1).padStart(2,"0");
  const dd=String(d.getDate()).padStart(2,"0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}
function nowISOMonth(){
  const d=new Date(); const mm=String(d.getMonth()+1).padStart(2,"0");
  return `${d.getFullYear()}-${mm}`;
}
function hoursFromTime(start,end){
  if(!start||!end) return null;
  const [sh,sm]=start.split(":").map(Number);
  const [eh,em]=end.split(":").map(Number);
  return Math.round((((eh*60+em)-(sh*60+sm))/60)*100)/100;
}

/* DB */
function loadDB(){
  const raw = localStorage.getItem(LS_KEY);
  if(!raw){
    return {
      company:{ name:"", address:"", logoDataUrl:"" },
      users:[],
      objects:[],
      time:[]
    };
  }
  try { return JSON.parse(raw); } catch { return null; }
}
function saveDB(db){ localStorage.setItem(LS_KEY, JSON.stringify(db)); }
function getUser(db,id){ return db.users.find(u=>u.id===id)||null; }
function currentUser(db){ return state.session ? getUser(db, state.session.userId) : null; }
function requireRole(db, roles){
  const u=currentUser(db); if(!u) return false;
  return roles.includes(u.role);
}

/* Hours settle */
function settleHoursForEntry(db, entry){
  const emp = db.users.find(u=>u.id===entry.empId);
  if(!emp) return 0;
  const planned = Number(entry.plannedHours||0);
  const actual = Number(entry.actualHours||0);
  return emp.conditionEnabled ? planned : actual;
}

/* Splash */
function runSplash(){
  const splash=$("#splash"); const bar=$("#splashBar");
  if(!splash||!bar) return;
  const total=3000; const start=Date.now();
  const tick=()=>{
    const t=Date.now()-start;
    bar.style.width = Math.min(100, Math.round((t/total)*100))+"%";
    if(t>=total){ splash.style.display="none"; return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* Views */
function showView(name){
  state.activeView = name;

  $$(".view").forEach(v=>v.classList.remove("active"));
  $(`#view-${name}`)?.classList.add("active");

  // Right panel buttons
  $$(".rightPanel .navbtn").forEach(b=>{
    b.classList.toggle("active", b.dataset.view===name);
  });

  // Bottom bar buttons
  $$("#bottomBar .bbtn").forEach(b=>{
    b.classList.toggle("active", b.dataset.view===name);
  });

  // Po wejściu na dashboard odśwież
  if(name==="dashboard") refreshDashboard();
}

/* Top */
function refreshTopbar(db){
  const u=currentUser(db);
  $("#logoutBtn").disabled = !u;
  $("#sessionPill").textContent = u ? `${u.name} • ${u.role}` : "Nie zalogowano";

  const cname = db.company?.name?.trim();
  $("#companySubtitle").textContent = cname ? cname : "Manager firmy sprzątającej";
}

/* Boss only employees */
function setNavVisibility(db){
  const u=currentUser(db);
  const blocks = [
    ...$$('.rightPanel .navbtn[data-view="employees"]'),
  ];
  blocks.forEach(btn=>{
    if(!u || u.role!=="admin"){
      btn.disabled = true;
      btn.classList.remove("active");
    }else{
      btn.disabled = false;
    }
  });
}

/* Selectors */
function refreshSelectors(db){
  const empSel=$("#timeEmp");
  const objSel=$("#timeObj");
  const payEmp=$("#payEmp");

  [empSel, payEmp].forEach(sel=>{
    if(!sel) return;
    sel.innerHTML="";
    db.users.forEach(u=>{
      const opt=document.createElement("option");
      opt.value=u.id;
      opt.textContent=`${u.name} (${u.role})`;
      sel.appendChild(opt);
    });
  });

  if(objSel){
    objSel.innerHTML="";
    db.objects.forEach(o=>{
      const opt=document.createElement("option");
      opt.value=o.id;
      opt.textContent=o.name;
      objSel.appendChild(opt);
    });
  }
}

/* Dashboard logic */
function refreshDashboard(){
  const db=loadDB();
  if(!db) return;

  const date = $("#dashDate").value || nowISODate();
  $("#dashDate").value = date;

  const entriesDay = db.time.filter(t => (t.date||"")===date);

  const settledHours = entriesDay.reduce((s,t)=> s + settleHoursForEntry(db,t), 0);
  const openEntries = entriesDay.filter(t => t.start && !t.end).length;

  // obiekty bez wpisu w danym dniu
  const objWithEntry = new Set(entriesDay.map(e=>e.objId));
  const objectsMissing = db.objects.filter(o => !objWithEntry.has(o.id));

  // KPI
  const kpis=$("#dashKpis");
  kpis.innerHTML = `
    <div class="kpi"><div class="k">Datum</div><div class="v">${escapeHtml(date)}</div></div>
    <div class="kpi"><div class="k">Stunden (Abrechnung)</div><div class="v">${fmtMoney(settledHours)}</div></div>
    <div class="kpi"><div class="k">Offene Einträge</div><div class="v">${openEntries}</div></div>
  `;

  // Incomplete list
  const list=$("#dashIncomplete");
  list.innerHTML = "";

  const openEntryItems = entriesDay.filter(t=>t.start && !t.end).map(t=>{
    const emp=db.users.find(u=>u.id===t.empId);
    const obj=db.objects.find(o=>o.id===t.objId);
    return {
      title: `${obj?.name || "?"} (otwarty wpis)`,
      desc: `Mitarbeiter: ${emp?.name || "?"}, Start: ${t.start}, Ort: ${t.location || "-"}`
    };
  });

  const missingObjItems = objectsMissing.map(o=>({
    title: `${o.name} (brak wpisu w dniu)`,
    desc: `${o.address || ""}`.trim() || "Brak adresu"
  }));

  const all = [...openEntryItems, ...missingObjItems];
  if(all.length===0){
    list.innerHTML = `<div class="item"><div class="t">Brak braków</div><div class="d">Wszystko wygląda kompletne dla tego dnia.</div></div>`;
  }else{
    all.slice(0, 50).forEach(x=>{
      const el=document.createElement("div");
      el.className="item";
      el.innerHTML = `<div class="t">${escapeHtml(x.title)}</div><div class="d">${escapeHtml(x.desc)}</div>`;
      list.appendChild(el);
    });
  }

  // Table day (DE columns)
  const tbody = $("#dashTimeTable tbody");
  tbody.innerHTML = "";
  entriesDay.slice().sort((a,b)=> (a.start||"").localeCompare(b.start||"")).forEach(t=>{
    const emp=db.users.find(u=>u.id===t.empId);
    const obj=db.objects.find(o=>o.id===t.objId);
    const settle=settleHoursForEntry(db,t);
    const tr=document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(t.date||"")}</td>
      <td>${escapeHtml(emp?.name||"?")}</td>
      <td>${escapeHtml(obj?.name||"?")}</td>
      <td>${escapeHtml(t.start||"")}</td>
      <td>${escapeHtml(t.end||"")}</td>
      <td>${fmtMoney(t.plannedHours)}</td>
      <td>${fmtMoney(t.actualHours)}</td>
      <td><b>${fmtMoney(settle)}</b></td>
      <td>${escapeHtml(t.location||"")}</td>
    `;
    tbody.appendChild(tr);
  });

  $("#dashInfo").textContent = `Wpisy dnia: ${entriesDay.length} | Obiekty bez wpisu: ${objectsMissing.length}`;
}

/* Seed admin */
function seedAdmin(){
  const db=loadDB();
  if(db.users.some(u=>u.login==="admin")){
    $("#loginInfo").textContent="Admin już istnieje (admin/admin).";
    return;
  }
  db.users.push({
    id: uid(),
    name:"Administrator",
    login:"admin",
    pass:"admin",
    role:"admin",
    rate:0,
    conditionEnabled:true
  });
  saveDB(db);
  $("#loginInfo").textContent="Utworzono admin (admin/admin).";
}

/* Auth */
function login(){
  const db=loadDB();
  const login=$("#loginUser").value.trim();
  const pass=$("#loginPass").value;
  const user=db.users.find(u=>u.login===login && u.pass===pass);
  if(!user){
    $("#loginInfo").textContent="Błędny login lub hasło.";
    return;
  }
  state.session = { userId: user.id };
  refreshAll();
  showView("dashboard");
}
function logout(){
  state.session=null;
  refreshAll();
  showView("login");
}

/* Company */
function loadCompanyToUI(db){
  $("#companyName").value = db.company?.name || "";
  $("#companyAddress").value = db.company?.address || "";

  $("#companyNamePreview").textContent = db.company?.name?.trim() || "Brak nazwy";
  $("#companyAddrPreview").textContent = db.company?.address?.trim() || "Brak adresu";

  const preview=$("#companyLogoPreview");
  preview.innerHTML="";
  if(db.company?.logoDataUrl){
    const img=document.createElement("img");
    img.src=db.company.logoDataUrl;
    img.style.width="100%";
    img.style.height="100%";
    img.style.objectFit="contain";
    preview.appendChild(img);
  }else preview.textContent="LOGO";
}
function saveCompany(){
  const db=loadDB();
  if(!requireRole(db, ["admin","manager"])){
    $("#companyInfo").textContent="Brak uprawnień.";
    return;
  }
  db.company.name = $("#companyName").value.trim();
  db.company.address = $("#companyAddress").value.trim();

  const file=$("#companyLogo").files?.[0];
  if(file){
    const r=new FileReader();
    r.onload=()=>{
      db.company.logoDataUrl=r.result;
      saveDB(db);
      loadCompanyToUI(db);
      refreshTopbar(db);
      $("#companyInfo").textContent="Zapisano (z logo).";
    };
    r.readAsDataURL(file);
  }else{
    saveDB(db);
    loadCompanyToUI(db);
    refreshTopbar(db);
    $("#companyInfo").textContent="Zapisano.";
  }
}
function clearCompany(){
  const db=loadDB();
  if(!requireRole(db, ["admin","manager"])){
    $("#companyInfo").textContent="Brak uprawnień.";
    return;
  }
  db.company={ name:"", address:"", logoDataUrl:"" };
  saveDB(db);
  loadCompanyToUI(db);
  refreshTopbar(db);
  $("#companyInfo").textContent="Wyczyszczono.";
}

/* Employees (only admin create/delete/wipe) */
function addEmployee(){
  const db=loadDB();
  if(!requireRole(db, ["admin"])){
    $("#empInfo").textContent="Tylko szef (admin) może tworzyć konta.";
    return;
  }
  const name=$("#empName").value.trim();
  const rate=Number($("#empRate").value||0);
  const login=$("#empLogin").value.trim();
  const pass=$("#empPass").value;
  const role=$("#empRole").value;
  const conditionEnabled=$("#empCondition").value==="true";
  if(!name||!login||!pass){ $("#empInfo").textContent="Uzupełnij: imię, login, hasło."; return; }
  if(db.users.some(u=>u.login===login)){ $("#empInfo").textContent="Taki login już istnieje."; return; }

  db.users.push({ id:uid(), name, login, pass, role, rate, conditionEnabled });
  saveDB(db);

  $("#empName").value=""; $("#empRate").value=""; $("#empLogin").value=""; $("#empPass").value="";
  $("#empRole").value="worker"; $("#empCondition").value="true";

  $("#empInfo").textContent="Dodano pracownika.";
  renderEmployees(db);
  refreshSelectors(db);
  refreshDashboard();
}
function deleteEmployee(id){
  const db=loadDB();
  if(!requireRole(db, ["admin"])) return;
  db.users=db.users.filter(u=>u.id!==id);
  db.time=db.time.filter(t=>t.empId!==id);
  saveDB(db);
  renderEmployees(db);
  refreshSelectors(db);
  refreshDashboard();
}
function wipeEmployees(){
  const db=loadDB();
  if(!requireRole(db, ["admin"])) return;
  db.users=[]; db.time=[];
  saveDB(db);
  state.session=null;
  refreshAll();
  showView("login");
}
function renderEmployees(db){
  const tbody=$("#empTable tbody");
  tbody.innerHTML="";
  db.users.forEach(u=>{
    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td>${escapeHtml(u.name)}</td>
      <td>${escapeHtml(u.login)}</td>
      <td>${escapeHtml(u.role)}</td>
      <td>${fmtMoney(u.rate)}</td>
      <td>${u.conditionEnabled ? "ON (plan)" : "OFF (real)"}</td>
      <td><button class="btn" data-del-emp="${u.id}">Usuń</button></td>
    `;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll("[data-del-emp]").forEach(b=>{
    b.addEventListener("click", ()=>{ if(confirm("Usunąć pracownika?")) deleteEmployee(b.dataset.delEmp); });
  });
}

/* Objects */
function addObject(){
  const db=loadDB();
  if(!requireRole(db, ["admin","manager"])){ $("#objInfo").textContent="Brak uprawnień."; return; }
  const name=$("#objName").value.trim();
  const address=$("#objAddr").value.trim();
  const desc=$("#objDesc").value.trim();
  if(!name){ $("#objInfo").textContent="Podaj nazwę obiektu."; return; }
  db.objects.push({ id:uid(), name, address, desc });
  saveDB(db);
  $("#objName").value=""; $("#objAddr").value=""; $("#objDesc").value="";
  $("#objInfo").textContent="Dodano obiekt.";
  renderObjects(db);
  refreshSelectors(db);
  refreshDashboard();
}
function deleteObject(id){
  const db=loadDB();
  if(!requireRole(db, ["admin","manager"])) return;
  db.objects=db.objects.filter(o=>o.id!==id);
  db.time=db.time.filter(t=>t.objId!==id);
  saveDB(db);
  renderObjects(db);
  refreshSelectors(db);
  renderTime(db);
  refreshDashboard();
}
function wipeObjects(){
  const db=loadDB();
  if(!requireRole(db, ["admin"])) return;
  db.objects=[]; db.time=[];
  saveDB(db);
  renderObjects(db);
  renderTime(db);
  refreshSelectors(db);
  refreshDashboard();
}
function renderObjects(db){
  const tbody=$("#objTable tbody");
  tbody.innerHTML="";
  db.objects.forEach(o=>{
    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td>${escapeHtml(o.name)}</td>
      <td>${escapeHtml(o.address)}</td>
      <td>${escapeHtml(o.desc)}</td>
      <td><button class="btn" data-del-obj="${o.id}">Usuń</button></td>
    `;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll("[data-del-obj]").forEach(b=>{
    b.addEventListener("click", ()=>{ if(confirm("Usunąć obiekt?")) deleteObject(b.dataset.delObj); });
  });
}

/* Time (always DE labels in HTML) */
function addTimeEntry(){
  const db=loadDB();
  const u=currentUser(db);
  if(!u){ $("#timeInfo").textContent="Bitte einloggen."; return; }

  const empId=$("#timeEmp").value;
  if(u.role==="worker" && empId!==u.id){
    $("#timeInfo").textContent="Mitarbeiter darf nur eigene Einträge.";
    return;
  }

  const objId=$("#timeObj").value;
  const date=$("#timeDate").value || nowISODate();
  const start=$("#timeStart").value;
  const end=$("#timeEnd").value;
  const plannedHours=Number($("#timePlanned").value||0);
  const actualHours=Number($("#timeActual").value||0);
  const location=$("#timeLoc").value.trim();
  const note=$("#timeNote").value.trim();

  let computed=actualHours;
  if((!actualHours || actualHours===0) && start && end){
    const h=hoursFromTime(start,end);
    if(h!=null) computed=h;
  }

  db.time.push({ id:uid(), empId, objId, date, start, end, plannedHours, actualHours:computed, location, note });
  saveDB(db);

  $("#timeStart").value=""; $("#timeEnd").value=""; $("#timePlanned").value="";
  $("#timeActual").value=""; $("#timeLoc").value=""; $("#timeNote").value="";
  $("#timeInfo").textContent="Eintrag hinzugefügt.";

  renderTime(db);
  renderPayrollQuick(db);
  refreshDashboard();
}
function renderTime(db){
  const tbody=$("#timeTable tbody");
  if(!tbody) return;
  tbody.innerHTML="";
  const u=currentUser(db);

  let rows=db.time.slice().sort((a,b)=> (a.date>b.date?-1:1));
  if(u && u.role==="worker") rows=rows.filter(r=>r.empId===u.id);

  rows.forEach(t=>{
    const emp=db.users.find(x=>x.id===t.empId);
    const obj=db.objects.find(x=>x.id===t.objId);
    const settle=settleHoursForEntry(db,t);
    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td>${escapeHtml(t.date||"")}</td>
      <td>${escapeHtml(emp?.name||"?")}</td>
      <td>${escapeHtml(obj?.name||"?")}</td>
      <td>${escapeHtml(t.start||"")}</td>
      <td>${escapeHtml(t.end||"")}</td>
      <td>${fmtMoney(t.plannedHours)}</td>
      <td>${fmtMoney(t.actualHours)}</td>
      <td><b>${fmtMoney(settle)}</b></td>
      <td>${escapeHtml(t.location||"")}</td>
      <td><button class="btn" data-del-time="${t.id}">Löschen</button></td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll("[data-del-time]").forEach(b=>{
    b.addEventListener("click", ()=>{
      const u=currentUser(loadDB());
      const db2=loadDB();
      const entry=db2.time.find(x=>x.id===b.dataset.delTime);
      if(!u || !entry) return;
      if(u.role==="worker" && entry.empId!==u.id) return;
      if(confirm("Eintrag löschen?")){
        db2.time=db2.time.filter(x=>x.id!==b.dataset.delTime);
        saveDB(db2);
        renderTime(db2);
        renderPayrollQuick(db2);
        refreshDashboard();
      }
    });
  });
}

/* Payroll */
function calcPayroll(){
  const db=loadDB();
  if(!requireRole(db, ["admin","manager"])){
    $("#payDetails").textContent="Brak uprawnień.";
    return;
  }
  const month=$("#payMonth").value || nowISOMonth();
  const empId=$("#payEmp").value;
  const emp=db.users.find(u=>u.id===empId);
  if(!emp){ $("#payDetails").textContent="Brak pracownika."; return; }

  const entries=db.time.filter(t=>t.empId===empId && (t.date||"").startsWith(month));
  const hours=entries.reduce((s,t)=> s + settleHoursForEntry(db,t), 0);
  const amount=hours*Number(emp.rate||0);

  $("#payTitle").textContent=`${emp.name} • ${month}`;
  $("#payDetails").innerHTML =
    `Godziny: <b>${fmtMoney(hours)}</b><br>`+
    `Stawka: <b>${fmtMoney(emp.rate)} €</b><br>`+
    `Kwota: <b>${fmtMoney(amount)} €</b>`;
}
function renderPayrollQuick(db){
  const tbody=$("#payTable tbody");
  if(!tbody) return;
  tbody.innerHTML="";
  const month=$("#payMonth").value || nowISOMonth();

  db.users.forEach(emp=>{
    const entries=db.time.filter(t=>t.empId===emp.id && (t.date||"").startsWith(month));
    const hours=entries.reduce((s,t)=> s + settleHoursForEntry(db,t), 0);
    const amount=hours*Number(emp.rate||0);

    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td>${escapeHtml(emp.name)}</td>
      <td>${escapeHtml(month)}</td>
      <td>${fmtMoney(hours)}</td>
      <td>${fmtMoney(emp.rate)}</td>
      <td><b>${fmtMoney(amount)}</b></td>
    `;
    tbody.appendChild(tr);
  });
}

/* Offer: zostawiam minimalnie, bo UI już jest */
function addOfferLine(){
  const desc=$("#lineDesc").value.trim();
  const qty=Number($("#lineQty").value||0);
  const price=Number($("#linePrice").value||0);
  if(!desc || qty<=0){ $("#offerInfo").textContent="Bitte Beschreibung und Menge > 0."; return; }
  state.offerLines.push({ id:uid(), desc, qty, price });
  $("#lineDesc").value=""; $("#lineQty").value=""; $("#linePrice").value="";
  renderOfferLines();
}
function renderOfferLines(){
  const tbody=$("#offerLinesTable tbody");
  tbody.innerHTML="";
  state.offerLines.forEach(l=>{
    const sum=Number(l.qty)*Number(l.price||0);
    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td>${escapeHtml(l.desc)}</td>
      <td>${fmtMoney(l.qty)}</td>
      <td>${fmtMoney(l.price)}</td>
      <td><b>${fmtMoney(sum)}</b></td>
      <td><button class="btn" data-del-line="${l.id}">Löschen</button></td>
    `;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll("[data-del-line]").forEach(b=>{
    b.addEventListener("click", ()=>{
      state.offerLines=state.offerLines.filter(x=>x.id!==b.dataset.delLine);
      renderOfferLines();
    });
  });
}
function offerTotals(){
  const net=state.offerLines.reduce((s,l)=> s + (Number(l.qty)*Number(l.price||0)), 0);
  return { net };
}
function previewOffer(){
  const db=loadDB();
  const company=db.company||{name:"",address:"",logoDataUrl:""};
  const client=$("#offerClient").value.trim();
  const clientAddr=$("#offerClientAddr").value.trim();
  const title=$("#offerTitle").value.trim() || "Angebot";
  const date=$("#offerDate").value || nowISODate();
  const { net } = offerTotals();

  const lines=state.offerLines.map(l=>{
    const sum=Number(l.qty)*Number(l.price||0);
    return `<tr>
      <td>${escapeHtml(l.desc)}</td>
      <td style="text-align:right">${fmtMoney(l.qty)}</td>
      <td style="text-align:right">${fmtMoney(l.price)} €</td>
      <td style="text-align:right"><b>${fmtMoney(sum)} €</b></td>
    </tr>`;
  }).join("");

  $("#offerPreview").innerHTML = `
    <div style="font-weight:900;font-size:16px;">${escapeHtml(company.name||"Firma")}</div>
    <div style="color:#64748b;font-size:12px;">${escapeHtml(company.address||"")}</div>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:12px 0;">
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <div><div style="color:#64748b;font-size:12px;">Kunde</div><div style="font-weight:800">${escapeHtml(client||"-")}</div><div style="color:#64748b;font-size:12px;">${escapeHtml(clientAddr||"")}</div></div>
      <div><div style="color:#64748b;font-size:12px;">Datum</div><div style="font-weight:800">${escapeHtml(date)}</div></div>
    </div>
    <div style="margin-top:10px;font-weight:900;">${escapeHtml(title)}</div>
    <div style="margin-top:10px;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
      <table style="width:100%;border-collapse:collapse;">
        <thead style="background:#fafafa;color:#64748b;font-size:12px;">
          <tr>
            <th style="text-align:left;padding:10px;border-bottom:1px solid #e5e7eb;">Beschreibung</th>
            <th style="text-align:right;padding:10px;border-bottom:1px solid #e5e7eb;">Menge</th>
            <th style="text-align:right;padding:10px;border-bottom:1px solid #e5e7eb;">Preis</th>
            <th style="text-align:right;padding:10px;border-bottom:1px solid #e5e7eb;">Summe</th>
          </tr>
        </thead>
        <tbody style="font-size:13px;">
          ${lines || `<tr><td colspan="4" style="padding:10px;color:#64748b">Keine Positionen</td></tr>`}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3" style="padding:10px;text-align:right;border-top:1px solid #e5e7eb;color:#64748b;">Gesamt</td>
            <td style="padding:10px;text-align:right;border-top:1px solid #e5e7eb;"><b>${fmtMoney(net)} €</b></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
  $("#offerInfo").textContent="Vorschau aktualisiert.";
}
async function pdfOffer(){
  const db=loadDB();
  const company=db.company||{name:"",address:"",logoDataUrl:""};
  const client=$("#offerClient").value.trim();
  const clientAddr=$("#offerClientAddr").value.trim();
  const title=$("#offerTitle").value.trim() || "Angebot";
  const date=$("#offerDate").value || nowISODate();
  const { net } = offerTotals();
  if(!state.offerLines.length){ $("#offerInfo").textContent="Bitte mindestens eine Position hinzufügen."; return; }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit:"pt", format:"a4" });
  const margin=44; let y=60;

  doc.setFont("helvetica","bold"); doc.setFontSize(16);
  doc.text(company.name||"Firma", margin, y); y+=16;
  doc.setFont("helvetica","normal"); doc.setFontSize(10); doc.setTextColor(100);
  doc.text(company.address||"", margin, y); y+=18;

  doc.setTextColor(15); doc.setFont("helvetica","bold"); doc.setFontSize(13);
  doc.text(title, margin, y); y+=14;

  doc.setFont("helvetica","normal"); doc.setFontSize(10); doc.setTextColor(100);
  doc.text(`Datum: ${date}`, margin, y); y+=12;
  doc.text(`Kunde: ${client||"-"}`, margin, y); y+=12;
  doc.text(`Adresse: ${clientAddr||"-"}`, margin, y); y+=18;

  doc.setTextColor(15); doc.setFont("helvetica","bold");
  doc.text("Beschreibung", margin, y);
  doc.text("Menge", 380, y, {align:"right"});
  doc.text("Preis", 470, y, {align:"right"});
  doc.text("Summe", 545, y, {align:"right"});
  y+=10;
  doc.setDrawColor(220); doc.line(margin, y, 595-margin, y); y+=14;

  doc.setFont("helvetica","normal"); doc.setFontSize(10);

  state.offerLines.forEach(l=>{
    const sum=Number(l.qty)*Number(l.price||0);
    const lines=doc.splitTextToSize(l.desc, 290);
    const h=Math.max(lines.length*12, 12);
    if(y+h>770){ doc.addPage(); y=60; }
    doc.text(lines, margin, y);
    doc.text(fmtMoney(l.qty), 380, y, {align:"right"});
    doc.text(`${fmtMoney(l.price)} €`, 470, y, {align:"right"});
    doc.text(`${fmtMoney(sum)} €`, 545, y, {align:"right"});
    y+=h+6;
  });

  y+=6; doc.setDrawColor(220); doc.line(margin, y, 595-margin, y); y+=18;
  doc.setFont("helvetica","bold"); doc.text("Gesamt:", 470, y, {align:"right"});
  doc.text(`${fmtMoney(net)} €`, 545, y, {align:"right"});

  doc.save(`Cleanflow_Angebot_${date}.pdf`);
  $("#offerInfo").textContent="PDF erstellt.";
}
function clearOffer(){
  state.offerLines=[];
  $("#offerClient").value=""; $("#offerClientAddr").value="";
  $("#offerTitle").value=""; $("#offerDate").value=nowISODate();
  $("#offerPreview").innerHTML="";
  renderOfferLines();
  $("#offerInfo").textContent="Geleert.";
}

/* PWA */
function registerSW(){
  if(!("serviceWorker" in navigator)){ $("#pwaInfo").textContent="No SW"; return; }
  navigator.serviceWorker.register("./sw.js")
    .then(()=> $("#pwaInfo").textContent="PWA OK")
    .catch(()=> $("#pwaInfo").textContent="SW error");
}

/* Refresh all */
function refreshAll(){
  const db=loadDB();
  if(!db) return;

  refreshTopbar(db);
  setNavVisibility(db);
  loadCompanyToUI(db);

  renderEmployees(db);
  renderObjects(db);
  refreshSelectors(db);
  renderTime(db);
  renderPayrollQuick(db);

  $("#timeDate").value = $("#timeDate").value || nowISODate();
  $("#offerDate").value = $("#offerDate").value || nowISODate();
  $("#payMonth").value = $("#payMonth").value || nowISOMonth();

  $("#dashDate").value = $("#dashDate").value || nowISODate();

  const u=currentUser(db);
  if(!u) showView("login");
  else showView(state.activeView || "dashboard");

  refreshDashboard();
}

/* Events */
function bindEvents(){
  // Right panel navigation
  $$(".rightPanel .navbtn").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      if(btn.disabled) return;
      showView(btn.dataset.view);
    });
  });

  // Bottom bar navigation
  $$("#bottomBar .bbtn").forEach(btn=>{
    btn.addEventListener("click", ()=> showView(btn.dataset.view));
  });

  // Ribbon tabs (visual only)
  $$(".tab").forEach(t=>{
    t.addEventListener("click", ()=>{
      $$(".tab").forEach(x=>x.classList.remove("active"));
      t.classList.add("active");
    });
  });

  $("#goDashboardBtn").addEventListener("click", ()=> showView("dashboard"));
  $("#goPayrollBtn").addEventListener("click", ()=> showView("payroll"));

  $("#dashRefreshBtn").addEventListener("click", refreshDashboard);
  $("#dashDate").addEventListener("change", refreshDashboard);

  $("#seedBtn").addEventListener("click", seedAdmin);

  $("#loginBtn").addEventListener("click", login);
  $("#logoutBtn").addEventListener("click", logout);

  $("#saveCompanyBtn").addEventListener("click", saveCompany);
  $("#clearCompanyBtn").addEventListener("click", clearCompany);

  $("#addEmpBtn").addEventListener("click", addEmployee);
  $("#wipeEmpBtn").addEventListener("click", ()=>{ if(confirm("Usunąć wszystkich?")) wipeEmployees(); });

  $("#addObjBtn").addEventListener("click", addObject);
  $("#wipeObjBtn").addEventListener("click", ()=>{ if(confirm("Usunąć wszystkie obiekty?")) wipeObjects(); });

  $("#addTimeBtn").addEventListener("click", addTimeEntry);

  $("#calcPayBtn").addEventListener("click", calcPayroll);
  $("#payMonth").addEventListener("change", ()=> renderPayrollQuick(loadDB()));

  $("#addLineBtn").addEventListener("click", addOfferLine);
  $("#previewOfferBtn").addEventListener("click", previewOffer);
  $("#pdfOfferBtn").addEventListener("click", pdfOffer);
  $("#clearOfferBtn").addEventListener("click", clearOffer);
}

/* Init */
(function init(){
  $("#dashDate").value = nowISODate();
  registerSW();
  bindEvents();
  runSplash();
  refreshAll();
})();
