window.moisNouveauAncien = moisNouveau;
function regleNouveauDepuis(){ const v = (DB.settings||{}).regleNouveauDepuis; return v ? String(v) : '2027'; }
var NV12 = null; /* cache par rendu */
function achatsClient(c, y){
  let t = null;
  try{ if(window.HIST && HIST.actif && HIST.actif() && HIST.moisGroupe) t = HIST.moisGroupe(c, y); }catch(e){ t = null; }
  return t || c.caByMonth || {};
}
function moisDecale(m, n){ const d = new Date(+m.slice(0,4), +m.slice(5,7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'); }
function moisNouveau12(c, y){
  if(!enCompta(c)) return null;
  if(clientDuMagasin(c, y)) return null;
  y = String(y);
  const k = (c.id || c.nomKey) + '|' + y;
  if(!NV12) NV12 = {};
  if(k in NV12) return NV12[k];
  let res = null;
  const lim = y === todayISO().slice(0,4) ? curMonth() : y + '-12';
  const tout = achatsClient(c, y);
  for(const m of monthsOfYear(y)){
    if(m > lim) break;
    const ca = caClientMois(c, m);
    if(ca > 0){
      let avant = false;
      for(let i = 1; i <= 12 && !avant; i++){ const mm = moisDecale(m, -i); if((+tout[mm] || 0) > 0 || caClientMois(c, mm) > 0) avant = true; }
      res = (!avant && ca > seuilNouveau()) ? m : null;
      break;
    }
  }
  NV12[k] = res;
  return res;
}
/* Mois (AAAA-MM) où le client devient nouveau compte sur l'exercice y, ou null. */
window.moisNouveau = function(c, y){
  if(String(y) >= regleNouveauDepuis()) return moisNouveau12(c, y);
  return moisNouveauAncien(c, y);
};
/* Exercice antérieur à la règle des 12 mois : ce que donnerait la nouvelle règle, pour information. */
function noteNouveaux12(y, nvx){
  const vrais = nvx.filter(c => moisNouveau12(c, y));
  const faux = nvx.filter(c => !moisNouveau12(c, y));
  const parCom = ACTIFS().map(co => {
    const l = nvx.filter(c => commercialDe(c, y) === co.id);
    return {co, n: l.length, v: l.filter(c => moisNouveau12(c, y)).length};
  }).filter(x => x.n);
  return `<div class="card" style="border-left:4px solid var(--warn)">
    <div class="card-h"><div><div class="eyebrow">Pour information · nouvelle règle à partir de ${regleNouveauDepuis()}</div>
      <h3>${vrais.length} vrais nouveaux clients sur ${nvx.length} comptés en ${y}</h3></div>
      <button class="btn ghost sm" onclick="window.__nv12=!window.__nv12;render()">${window.__nv12?'Masquer':'Voir'} la liste</button></div>
    <p class="hint">Avec la règle des 12 mois (première commande de plus de ${eur(seuilNouveau())} après au moins 12 mois sans commande), ${faux.length} des clients comptés nouveaux en ${y} n'en seraient pas : ils avaient commandé dans les 12 mois précédents. Les chiffres et les primes ${y} restent calculés avec l'ancienne règle.</p>
    <div class="grid g4" style="margin-top:10px">${parCom.map(x => `<div class="kpi"><div class="lab">${esc(x.co.nom)}</div><div class="val">${x.v} <span style="font-size:14px;color:var(--ink3)">/ ${x.n}</span></div><div class="sub">selon la nouvelle règle</div></div>`).join('')}</div>
    ${window.__nv12 ? `<div class="tw" style="margin-top:12px"><table><thead><tr><th>Client</th><th>Commercial</th><th>Compté nouveau en</th><th>Nouvelle règle</th><th>Dernier achat avant</th></tr></thead><tbody>${
      nvx.slice().sort((a,b)=>a.nom.localeCompare(b.nom)).map(c => {
        const m = moisNouveau(c, y), ok = moisNouveau12(c, y), t = achatsClient(c, y);
        const der = Object.keys(t).filter(k => k < m && (+t[k]||0) > 0).sort().pop();
        return `<tr><td><strong>${esc(c.nom)}</strong></td><td>${esc(whoName(commercialDe(c, y)))}</td><td>${monthLabel(m)}</td>
          <td>${ok ? '<span class="tag ok">nouveau</span>' : '<span class="tag mute">déjà client</span>'}</td>
          <td class="hint">${der ? monthLabel(der) : '—'}</td></tr>`;
      }).join('')}</tbody></table></div>` : ''}
  </div>`;
}
VIEWS['performance:nouveaux'] = () => {
  const y = YEAR, ms = monthsOfYear(y);
  const nvx = listeNouveaux(y);
  const caDe = c => caClientMois(c, moisNouveau(c, y));
  const total = nvx.reduce((s,c)=>s+caDe(c),0);
  const seuil = (DB.primes.criteres.find(c=>c.type==='nvxseuil')||{}).param || 0;
  const auSeuil = seuil ? nvx.filter(c=>caDe(c)>=seuil).length : 0;

  return `
  <div class="grid g4" style="margin-bottom:16px">
    <div class="kpi ok"><div class="lab">Nouveaux comptes ${y}</div><div class="val">${nvx.length}</div></div>
    <div class="kpi"><div class="lab">Chiffre réalisé</div><div class="val">${eur(total)}</div><div class="sub">chiffre du mois d'ouverture</div></div>
    <div class="kpi info"><div class="lab">Ce mois</div><div class="val">${nvx.filter(c=>moisNouveau(c,y)===curMonth()).length}</div><div class="sub">${monthLabel(curMonth())}</div></div>
    <div class="kpi ${auSeuil?'ok':'bad'}"><div class="lab">Au-dessus de ${seuil?eur(seuil):'—'}</div><div class="val">${auSeuil}</div><div class="sub">critère de prime</div></div>
  </div>

  ${y < regleNouveauDepuis() ? noteNouveaux12(y, nvx) : `<div class="note" style="margin-bottom:16px">Règle appliquée depuis ${regleNouveauDepuis()} : un client est nouveau s'il passe une première commande de plus de ${eur(seuilNouveau())} après <strong>au moins 12 mois sans aucune commande</strong> (toutes ses fiches et l'historique compta confondus).</div>`}

  <div class="card">
    <div class="card-h"><div><div class="eyebrow">Saisie manuelle</div><h3>Déclarer un nouveau client</h3></div></div>
    <p class="hint" style="margin-bottom:14px">À utiliser quand l'ouverture ne remonte pas des visites importées. Le montant saisi ici fait foi : il prime sur celui déduit des comptes rendus.</p>
    <div class="grid g4">
      <div><label class="f" for="nCom">Commercial</label>
        <select id="nCom">${ACTIFS().map(c=>`<option value="${c.id}">${esc(c.nom)}</option>`).join('')}</select></div>
      <div><label class="f" for="nMois">Mois d'ouverture</label>
        <input type="month" id="nMois" value="${y === todayISO().slice(0,4) ? curMonth() : y+'-01'}" min="${y}-01" max="${y}-12"></div>
      <div><label class="f" for="nNom">Nom du client</label>
        <input id="nNom" placeholder="Ex. CGED Meyzieu"></div>
      <div><label class="f" for="nCa">Chiffre effectué (€)</label>
        <input type="number" id="nCa" placeholder="0" step="10" min="0"></div>
    </div>
    <div class="btnrow" style="margin-top:14px">
      <button class="btn" onclick="addNouveauClient()">Ajouter le client</button>
    </div>
  </div>

  <div class="card">
    <div class="card-h"><h3>Récapitulatif ${y}</h3><span class="hint">nombre d'ouvertures et chiffre réalisé</span></div>
    <div class="tw"><table>
      <thead><tr><th>Mois</th>
        ${ACTIFS().map(c=>`<th class="num">${esc(c.nom)} — Nb</th><th class="num">${esc(c.nom)} — Chiffre</th>`).join('')}
        <th class="num">Total Nb</th><th class="num">Total chiffre</th></tr></thead>
      <tbody>${ms.map(m=>{
        const parCom = ACTIFS().map(c=>{
          const l = nvx.filter(x=>x.commercial===c.id && moisNouveau(x,y)===m);
          return {n:l.length, ca:l.reduce((s,x)=>s+caDe(x),0)};
        });
        const tn = parCom.reduce((s,x)=>s+x.n,0), tc = parCom.reduce((s,x)=>s+x.ca,0);
        return `<tr${tn?'':' style="opacity:.45"'}>
          <td><strong>${monthLabel(m)}</strong></td>
          ${parCom.map(x=>`<td class="num mono">${x.n||'—'}</td><td class="num mono">${x.ca?eur(x.ca):'—'}</td>`).join('')}
          <td class="num mono" style="font-weight:600">${tn||'—'}</td>
          <td class="num mono" style="font-weight:600;color:var(--acc2)">${tc?eur(tc):'—'}</td>
        </tr>`;}).join('')}</tbody>
      <tfoot><tr style="border-top:2px solid var(--line2)">
        <td style="font-weight:600">Total ${y}</td>
        ${ACTIFS().map(c=>{
          const l = nvx.filter(x=>x.commercial===c.id);
          return `<td class="num mono" style="font-weight:600">${l.length||'—'}</td><td class="num mono" style="font-weight:600">${eur(l.reduce((s,x)=>s+caDe(x),0))}</td>`;
        }).join('')}
        <td class="num mono" style="font-weight:700">${nvx.length}</td>
        <td class="num mono" style="font-weight:700;color:var(--acc2)">${eur(total)}</td>
      </tr></tfoot></table></div>
  </div>

  <div class="card"><div class="card-h"><h3>Ouvertures par mois</h3></div><div class="chartbox sm"><canvas id="chNvx"></canvas></div></div>

  <div class="card">
    <div class="card-h"><h3>Nouveaux comptes ${y}</h3>
      <button class="btn sm" onclick="saveNouveaux()">Enregistrer les modifications</button></div>
    <p class="hint" style="margin-bottom:12px">Seuls sont retenus les comptes ayant fait plus de ${eur(seuilNouveau())} de chiffre dans le mois sans aucun chiffre depuis janvier ${y}. Le mois est déduit du chiffre ; commercial et chiffre restent modifiables.</p>
    ${nvx.length?`<div class="tw"><table>
      <thead><tr><th>Client</th><th>Commercial</th><th>Mois</th><th class="num">Chiffre effectué</th><th>Origine</th><th class="num">Visites</th><th></th></tr></thead>
      <tbody>${nvx.map((c,i)=>{
        const mn = moisNouveau(c, y), cam = caClientMois(c, mn);
        return `<tr>
        <td><strong>${esc(c.nom)}</strong>${c.reseau?`<div class="hint">${esc(c.reseau)}${c.dept?' · '+esc(c.dept):''}</div>`:''}</td>
        <td><select id="nc_com_${i}">${DB.commerciaux.map(x=>`<option value="${x.id}" ${x.id===c.commercial?'selected':''}>${esc(x.nom)}</option>`).join('')}</select></td>
        <td class="mono">${monthLabel(mn)}</td>
        <td class="num"><input type="number" id="nc_ca_${i}" value="${Math.round(cam*100)/100}" style="text-align:right;padding:6px 8px"></td>
        <td>${(c.caByMonth||{})[mn] != null && (c.caByMonth||{})[mn] !== '' ? `<span class="tag ok">relevé / saisi</span>` : `<span class="tag mute">visites</span>`}
            ${seuil&&cam>=seuil?` <span class="tag ok">≥ ${eur(seuil)}</span>`:''}</td>
        <td class="num mono">${DB.visites.filter(v=>v.clientId===c.id).length}</td>
        <td><button class="btn ghost sm" onclick="delClient('${c.id}')">Retirer</button></td></tr>`;}).join('')}</tbody></table></div>`
    :emptyState('◈','Aucun nouveau compte sur cet exercice.')}
  </div>`;
};