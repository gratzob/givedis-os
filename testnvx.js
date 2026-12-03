window.save=function(){};
/* Filtre commercial de l'onglet Nouveaux clients (vide = tous). */
var NVX_COM = (() => { try{ return localStorage.getItem('gos_nvx_com') || ''; }catch(e){ return ''; } })();
function setNvxCom(v){ NVX_COM = v; try{ localStorage.setItem('gos_nvx_com', v); }catch(e){} render(); }
function colsNvx(){
  if(!NVX_COM) return ACTIFS();
  const c = DB.commerciaux.find(x => x.id === NVX_COM);
  return c ? [c] : ACTIFS();
}
VIEWS['performance:nouveaux'] = () => {
  const y = YEAR, ms = monthsOfYear(y);
  const tous = listeNouveaux(y);
  const presents = DB.commerciaux.filter(c => tous.some(x => commercialDe(x, y) === c.id));
  if(NVX_COM && !DB.commerciaux.some(c => c.id === NVX_COM)) NVX_COM = '';
  const nvx = NVX_COM ? tous.filter(c => commercialDe(c, y) === NVX_COM) : tous;
  const COLS = colsNvx();
  const caDe = c => caClientMois(c, moisNouveau(c, y));
  const total = nvx.reduce((s,c)=>s+caDe(c),0);
  const seuil = (DB.primes.criteres.find(c=>c.type==='nvxseuil')||{}).param || 0;
  const auSeuil = seuil ? nvx.filter(c=>caDe(c)>=seuil).length : 0;

  return `
  <div class="card" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 16px;margin-bottom:16px">
    <label class="f" style="margin:0">Commercial</label>
    <select style="width:auto;min-width:200px" onchange="setNvxCom(this.value)">
      <option value="">Tous (${tous.length})</option>
      ${presents.map(c => `<option value="${c.id}" ${c.id===NVX_COM?'selected':''}>${esc(c.nom)} (${tous.filter(x => commercialDe(x, y) === c.id).length})</option>`).join('')}
    </select>
    ${NVX_COM ? `<span class="tag info">filtré : ${esc(whoName(NVX_COM))}</span> <a href="#" onclick="setNvxCom('');return false">tout afficher</a>` : ''}
  </div>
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
        ${COLS.map(c=>`<th class="num">${esc(c.nom)} — Nb</th><th class="num">${esc(c.nom)} — Chiffre</th>`).join('')}
        <th class="num">Total Nb</th><th class="num">Total chiffre</th></tr></thead>
      <tbody>${ms.map(m=>{
        const parCom = COLS.map(c=>{
          const l = nvx.filter(x=>commercialDe(x,y)===c.id && moisNouveau(x,y)===m);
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
        ${COLS.map(c=>{
          const l = nvx.filter(x=>commercialDe(x,y)===c.id);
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
    <p class="hint" style="margin-bottom:12px">Seuls sont retenus les comptes ayant fait plus de ${eur(seuilNouveau())} de chiffre dans le mois ${y >= regleNouveauDepuis() ? 'sans aucune commande dans les 12 mois précédents' : 'sans aucun chiffre depuis janvier ' + y}. Le mois est déduit du chiffre ; commercial et chiffre restent modifiables.</p>
    ${nvx.length?`<div class="tw"><table>
      <thead><tr><th>Client</th><th>Commercial</th><th>Mois</th><th class="num">Chiffre effectué</th><th>Origine</th><th class="num">Visites</th><th></th></tr></thead>
      <tbody>${nvx.map((c,i)=>{
        const mn = moisNouveau(c, y), cam = caClientMois(c, mn);
        return `<tr>
        <td><strong>${esc(c.nom)}</strong>${c.reseau?`<div class="hint">${esc(c.reseau)}${c.dept?' · '+esc(c.dept):''}</div>`:''}</td>
        <td><select id="nc_com_${c.id}">${DB.commerciaux.map(x=>`<option value="${x.id}" ${x.id===c.commercial?'selected':''}>${esc(x.nom)}</option>`).join('')}</select></td>
        <td class="mono">${monthLabel(mn)}</td>
        <td class="num"><input type="number" id="nc_ca_${c.id}" value="${Math.round(cam*100)/100}" style="text-align:right;padding:6px 8px"></td>
        <td>${(c.caByMonth||{})[mn] != null && (c.caByMonth||{})[mn] !== '' ? `<span class="tag ok">relevé / saisi</span>` : `<span class="tag mute">visites</span>`}
            ${seuil&&cam>=seuil?` <span class="tag ok">≥ ${eur(seuil)}</span>`:''}</td>
        <td class="num mono">${DB.visites.filter(v=>v.clientId===c.id).length}</td>
        <td><button class="btn ghost sm" onclick="delClient('${c.id}')">Retirer</button></td></tr>`;}).join('')}</tbody></table></div>`
    :emptyState('◈','Aucun nouveau compte sur cet exercice.')}
  </div>`;
};


AFTER['performance:nouveaux'] = () => {
  const y = YEAR, ms = monthsOfYear(y);
  const el = document.getElementById('chNvx'); if(!el) return;
  CHARTS.nvx = new Chart(el,{type:'bar',data:{labels:ms.map(m=>monthLabel(m).split(' ')[0]),
    datasets:colsNvx().map((c,i)=>({label:c.nom,
      data:ms.map(m=>nouveauxDuMois(c.id, m).length),
      backgroundColor:PALETTE[i%6],borderRadius:4}))},
    options:{...CHART_BASE,scales:{...CHART_BASE.scales,x:{...CHART_BASE.scales.x,stacked:true},y:{...CHART_BASE.scales.y,stacked:true}}}});
};

