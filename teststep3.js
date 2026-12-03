window.save=function(){};
window.moisNouveauAncien = window.moisNouveauAncien || moisNouveau;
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
  /* Un client = un groupe (même nom) : seule sa fiche propriétaire peut être « nouvelle ». */
  try{ if(window.HIST && HIST.actif && HIST.actif() && HIST.estProprio && !HIST.estProprio(c, y)){ NV12[k] = null; return null; } }catch(e){}
  const lim = y === todayISO().slice(0,4) ? curMonth() : y + '-12';
  const tout = achatsClient(c, y);
  for(const m of monthsOfYear(y)){
    if(m > lim) break;
    const ca = Math.max(caClientMois(c, m), +tout[m] || 0);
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
/* Rentabilité : uniquement les NOUVEAUX clients ouverts depuis le départ (octobre 2025 par défaut),
   au sens de la règle des 12 mois, moins ceux exclus à la main (c.rentaExclu). Un client = un groupe
   (sa fiche propriétaire), son chiffre = toutes ses fiches et l'historique compta confondus. */
function confRenta3(){
  DB.settings = DB.settings || {};
  const c = DB.settings.renta3 || {};
  return {debut: c.debut || '2025-10', pcts: Array.isArray(c.pcts) && c.pcts.length === 3 ? c.pcts.map(Number) : [33, 66, 100]};
}
function rentaDebut(){ return confRenta3().debut; }
function nouveauDepuis(c){
  const deb = rentaDebut(), y0 = +deb.slice(0,4), y1 = +todayISO().slice(0,4);
  for(let y = y0; y <= y1; y++){
    const m = moisNouveau12(c, String(y));
    if(m && m >= deb) return m;
  }
  return null;
}
function proprioRenta(c){
  try{ if(window.HIST && HIST.actif && HIST.actif() && HIST.estProprio) return HIST.estProprio(c, todayISO().slice(0,4)); }catch(e){}
  return true;
}
function estNouveauRenta(c){ return !c.__hist && proprioRenta(c) && !!nouveauDepuis(c); }
function estSelRenta(c){ return estNouveauRenta(c) && !c.rentaExclu; }
function caRenta(c, m){
  const t = achatsClient(c, m.slice(0,4));
  const v = +(t[m] || 0);
  return v || +((c.caByMonth || {})[m] || 0);
}
function renta(com, y){
  const ms = monthsOfYear(y);
  const nbMois = moisEcoules(y);
  const repli = tauxMargeRenta(com, y);
  const cout = coutMensuel(com);
  const clientsSel = DB.clients.filter(c => commercialDe(c, y) === com && estSelRenta(c));
  const deb = rentaDebut();
  /* La marge se calcule client par client : chacun peut avoir son propre taux. */
  const lignes = ms.map((m,i) => {
    let ca = 0, mg = 0;
    clientsSel.forEach(c => {
      const v = caRenta(c, m);
      if(!v) return;
      ca += v;
      mg += v * tauxClient(c, m, com, y) / 100;
    });
    const actif = i < nbMois && m >= deb;   /* le coût court à partir du départ (octobre 2025) */
    return {mois:m, ca, marge:mg, cout: actif ? cout : 0, resultat: (actif ? mg - cout : 0), actif};
  });
  let cum = 0, moisEquilibre = null;
  lignes.forEach(l => { cum += l.resultat; l.cumul = cum; if(moisEquilibre === null && cum >= 0 && l.actif) moisEquilibre = l.mois; });
  const ca = lignes.reduce((s,l)=>s+l.ca,0);
  const marge = lignes.reduce((s,l)=>s+l.marge,0);
  const coutTotal = lignes.reduce((s,l)=>s+l.cout,0);
  /* Taux effectif : moyenne pondérée par le chiffre, pas moyenne des taux. */
  const taux = ca > 0 ? marge/ca*100 : repli;
  return {
    com, y, taux, repli, cout, nbMois, lignes, ca, marge, coutTotal,
    resultat: marge - coutTotal,
    ratio: coutTotal ? marge/coutTotal*100 : 0,
    caSeuil: taux > 0 ? coutTotal/(taux/100) : 0,
    clients: clientsSel, nbClients: clientsSel.length,
    moisEquilibre
  };
}
VIEWS['performance:rentabilite'] = () => {
  if(!AVEC_OBJ().length) return noteSuiviSeul();
  const r = confRenta();
  const coms = AVEC_OBJ();
  if(!RENTA_COM || !coms.some(c=>c.id===RENTA_COM)) RENTA_COM = coms[0] ? coms[0].id : null;
  if(!RENTA_COM) return `<div class="card">${emptyState('◇','Aucun commercial enregistré.')}</div>`;

  const res = coms.map(c => ({c, r: renta(c.id, YEAR)}));
  const moi = res.find(x => x.c.id === RENTA_COM).r;

  const cochesRenta = DB.clients.filter(c => commercialDe(c, YEAR) === RENTA_COM && estSelRenta(c))
    .sort((a,b)=>a.nom.localeCompare(b.nom));
  let liste = DB.clients.filter(c => commercialDe(c, YEAR) === RENTA_COM && estNouveauRenta(c));
  if(RENTA_Q){ const q = normKey(RENTA_Q); liste = liste.filter(c => c.nomKey.includes(q)); }
  liste = liste.map(c => ({
    c, sel: estSelRenta(c), ouv: nouveauDepuis(c),
    ca: monthsOfYear(YEAR).reduce((s,m)=>s+caRenta(c,m),0)
  })).sort((a,b) => (b.sel-a.sel) || (b.ca-a.ca));

  return `
  <div class="card">
    <div class="eyebrow">Exercice ${YEAR}</div>
    <h2 style="font-size:23px;margin-bottom:6px">Rentabilité par commercial</h2>
    <p class="hint">La marge dégagée par les <strong>nouveaux clients ouverts depuis ${monthLabel(rentaDebut())}</strong> (première commande de plus de ${eur(seuilNouveau())} après au moins 12 mois sans commande) est comparée au coût du commercial depuis cette date. Décochez un client ci-dessous pour l'exclure.</p>
  </div>

  <div class="grid g3" style="margin-top:16px">
    ${res.map(({c,r:x}) => `
      <div class="kpi ${x.resultat>=0?'ok':'bad'}" style="cursor:pointer" onclick="RENTA_COM='${c.id}';render()">
        <div class="lab">${esc(c.nom)}${c.id===RENTA_COM?' · affiché':''}</div>
        <div class="val">${eur(x.resultat)}</div>
        <div class="sub">${x.nbClients} client${x.nbClients>1?'s':''} · marge ${eur(x.marge)} · coût ${eur(x.coutTotal)}</div>
        <div class="bar"><i class="${x.ratio>=100?'ok':'bad'}" style="width:${Math.min(100,Math.max(0,x.ratio))}%"></i></div>
        <div class="sub" style="margin-top:5px">${pct(x.ratio)} du coût couvert</div>
      </div>`).join('')}
  </div>

  <div class="card">
    <div class="card-h">
      <div><div class="eyebrow">${esc(whoName(RENTA_COM))}</div><h3>Détail mensuel</h3></div>
      <select style="width:auto" onchange="RENTA_COM=this.value;render()">
        ${coms.map(c=>`<option value="${c.id}" ${c.id===RENTA_COM?'selected':''}>${esc(c.nom)}</option>`).join('')}
      </select>
    </div>

    <div class="grid g4" style="margin-bottom:16px">
      <div class="kpi"><div class="lab">CA des clients cochés</div><div class="val">${eur(moi.ca)}</div>
        <div class="sub">${moi.nbClients} client${moi.nbClients>1?'s':''}</div></div>
      <div class="kpi info"><div class="lab">Marge dégagée</div><div class="val">${eur(moi.marge)}</div>
        <div class="sub">taux effectif ${pct(moi.taux)}${moi.ca?' · pondéré par le CA':''}</div></div>
      <div class="kpi bad"><div class="lab">Coût du commercial</div><div class="val">${eur(moi.coutTotal)}</div>
        <div class="sub">${eur(moi.cout)} × ${moi.lignes.filter(l=>l.actif).length} mois</div></div>
      <div class="kpi ${moi.resultat>=0?'ok':'bad'}"><div class="lab">Résultat</div><div class="val">${eur(moi.resultat)}</div>
        <div class="sub">${moi.moisEquilibre?'équilibre atteint en '+monthLabel(moi.moisEquilibre):'équilibre non atteint'}</div></div>
    </div>

    <div class="note ${moi.resultat>=0?'ok':'warn'}">
      ${moi.taux>0
        ? `Pour couvrir ${eur(moi.coutTotal)} de coût au taux de ${pct(moi.taux)}, ces clients doivent générer <strong>${eur(moi.caSeuil)}</strong> de chiffre d'affaires. Réalisé à ce jour : ${eur(moi.ca)}${moi.ca<moi.caSeuil?`, soit ${eur(moi.caSeuil-moi.ca)} manquants.`:`, seuil dépassé de ${eur(moi.ca-moi.caSeuil)}.`}`
        : `Aucun taux de marge exploitable sur ${YEAR}. Renseignez les chiffres officiels ou imposez un taux dans les réglages ci-dessous.`}
    </div>

    <div class="chartbox" style="margin-top:16px"><canvas id="chRenta"></canvas></div>

    <div class="tw" style="margin-top:16px"><table>
      <thead><tr><th>Mois</th><th class="num">CA clients cochés</th><th class="num">Marge</th><th class="num">Coût</th><th class="num">Résultat</th><th class="num">Cumul</th></tr></thead>
      <tbody>${moi.lignes.map(l=>`<tr${l.actif?'':' style="opacity:.4"'}>
        <td><strong>${monthLabel(l.mois)}</strong>${l.actif?'':' <span class="tag mute">à venir</span>'}</td>
        <td class="num mono">${l.ca?eur(l.ca):'—'}</td>
        <td class="num mono">${l.marge?eur(l.marge):'—'}</td>
        <td class="num mono" style="color:var(--ink3)">${l.cout?eur(l.cout):'—'}</td>
        <td class="num mono" style="color:${l.resultat>=0?'var(--ok)':'var(--bad)'}">${l.actif?eur(l.resultat):'—'}</td>
        <td class="num mono" style="font-weight:600;color:${l.cumul>=0?'var(--ok)':'var(--bad)'}">${l.actif?eur(l.cumul):'—'}</td>
      </tr>`).join('')}</tbody>
    </table></div>
  </div>

  <div class="card">
    <div class="card-h">
      <div><h3>Nouveaux clients depuis ${monthLabel(rentaDebut())} — ${esc(whoName(RENTA_COM))}</h3>
        <div class="hint">${liste.filter(x=>x.sel).length} pris en compte sur ${liste.length} · décocher = exclure</div></div>
      <div class="btnrow">
        <button class="btn ghost sm" onclick="rentaTout(true)">Tout inclure</button>
        <button class="btn ghost sm" onclick="rentaTout(false)">Tout exclure</button>
      </div>
    </div>
    <div class="field"><input id="rq" value="${esc(RENTA_Q)}" placeholder="Rechercher un client" oninput="RENTA_Q=this.value;renderKeep('rq')"></div>
    ${liste.length?`<div class="tw"><table>
      <thead><tr><th style="width:44px"></th><th>Client</th><th>Réseau</th><th>Ouvert en</th><th class="num">CA ${YEAR}</th><th class="num">1re commande</th></tr></thead>
      <tbody>${liste.map(({c,sel,ca,ouv})=>{
        return `<tr${sel?'':' style="opacity:.5"'}>
        <td><input type="checkbox" ${sel?'checked':''} onchange="rentaToggle('${c.id}',this.checked)" style="width:18px;height:18px;cursor:pointer" aria-label="Inclure ${esc(c.nom)}"></td>
        <td><strong>${esc(c.nom)}</strong>${sel?'':' <span class="tag mute">exclu</span>'}</td>
        <td>${esc(c.reseau||'—')}</td>
        <td class="mono">${ouv?monthLabel(ouv):'—'}</td>
        <td class="num mono">${ca?eur(ca):'—'}</td>
        <td class="num mono">${ouv?eur(caRenta(c, ouv)):'—'}</td>
      </tr>`;}).join('')}</tbody></table></div>`
    :emptyState('◇','Aucun nouveau client depuis ' + monthLabel(rentaDebut()) + ' pour ce commercial.')}
  </div>


  <div class="card">
    <div class="card-h">
      <div><h3>Taux de marge par client et par mois</h3>
        <div class="hint">${esc(whoName(RENTA_COM))} · exercice ${YEAR} · en pourcentage</div></div>
      <button class="btn sm" onclick="saveTauxMarge()">Enregistrer les taux</button>
    </div>
    <p class="hint" style="margin-bottom:12px">Une cellule vide reprend le taux par défaut du client ; à défaut, le taux de repli des réglages (${pct(moi.repli)}). Les mois sans chiffre d'affaires sont estompés.</p>
    ${cochesRenta.length?`<div class="tw"><table>
      <thead><tr>
        <th style="min-width:170px">Client</th>
        <th class="num" style="min-width:78px">Défaut</th>
        ${monthsOfYear(YEAR).map(m=>`<th class="num" style="min-width:62px">${monthLabel(m).split(' ')[0]}</th>`).join('')}
        <th class="num">CA</th><th class="num">Marge</th>
      </tr></thead>
      <tbody>${cochesRenta.map((c,i)=>{
        const caAn = monthsOfYear(YEAR).reduce((s,m)=>s+caRenta(c,m),0);
        const mgAn = monthsOfYear(YEAR).reduce((s,m)=>{
          const v = caRenta(c,m);
          return s + (v ? v*tauxClient(c,m,RENTA_COM,YEAR)/100 : 0);
        },0);
        return `<tr>
          <td><strong>${esc(c.nom)}</strong></td>
          <td class="num"><input type="number" id="tm_def_${i}" value="${c.margeDefaut!=null&&c.margeDefaut!==''?c.margeDefaut:''}" placeholder="${moi.repli.toFixed(0)}" step="0.5" style="text-align:right;padding:5px 6px;font-size:12.5px"></td>
          ${monthsOfYear(YEAR).map(m=>{
            const v = caRenta(c,m);
            const saisi = (c.margeByMonth||{})[m];
            return `<td class="num"${v?'':' style="opacity:.35"'}>
              <input type="number" id="tm_${i}_${m}" value="${saisi!=null&&saisi!==''?saisi:''}" placeholder="${tauxClient(c,m,RENTA_COM,YEAR).toFixed(0)}" step="0.5" title="${monthLabel(m)} · CA ${v?eur(v):'aucun'}" style="text-align:right;padding:5px 4px;font-size:12px">
            </td>`;}).join('')}
          <td class="num mono">${caAn?eur(caAn):'—'}</td>
          <td class="num mono" style="color:var(--acc2);font-weight:600">${mgAn?eur(mgAn):'—'}</td>
        </tr>`;}).join('')}</tbody>
    </table></div>
    <p class="hint" style="margin-top:12px">Astuce : renseignez la colonne <strong>Défaut</strong> pour couvrir l'année entière d'un client, puis ne corrigez que les mois qui s'écartent de ce taux.</p>`
    :emptyState('◇','Aucun client coché. Cochez des clients ci-dessus pour saisir leurs taux.')}
  </div>

  <div class="card">
    <div class="card-h"><h3>Réglages</h3><button class="btn sm" onclick="saveRenta()">Enregistrer</button></div>
    <div class="grid g2">
      <div>
        <label class="f" for="reCout">Coût mensuel par défaut (€)</label>
        <input type="number" id="reCout" value="${r.coutDefaut}" step="100">
        <p class="hint" style="margin-top:8px">Salaire chargé, véhicule, frais — tout ce qu'un commercial coûte par mois.</p>
      </div>
      <div>
        <label class="f" for="reTaux">Taux de marge de repli (%)</label>
        <input type="number" id="reTaux" value="${r.tauxMarge!=null?r.tauxMarge:''}" step="0.5" placeholder="laisser vide : taux réel de l'exercice">
        <p class="hint" style="margin-top:8px">Utilisé pour les clients et les mois sans taux saisi. Vide, l'app reprend le taux constaté sur l'exercice à partir de vos chiffres officiels.</p>
      </div>
    </div>
    <div class="grid g3" style="margin-top:14px">
      ${coms.map(c=>`<div>
        <label class="f" for="re_${c.id}">Coût mensuel — ${esc(c.nom)}</label>
        <input type="number" id="re_${c.id}" value="${r.couts[c.id]!=null?r.couts[c.id]:''}" placeholder="${r.coutDefaut}" step="100">
      </div>`).join('')}
    </div>
  </div>`;
};

function rentaToggle(id, val){
  const c = clientById(id); if(!c) return;
  if(val) delete c.rentaExclu; else c.rentaExclu = true;
  save(); render();
}
function rentaTout(val){
  DB.clients.filter(c => commercialDe(c, YEAR) === RENTA_COM && estNouveauRenta(c)).forEach(c => { if(val) delete c.rentaExclu; else c.rentaExclu = true; });
  save(); toast(val?'Tous les nouveaux clients inclus':'Tous les nouveaux clients exclus'); render();
}
/* =====================================================================
   GIVEDIS OS — Rentabilité : objectif sur 3 ans (onglet Rentabilité)
   Chaque commercial doit couvrir son coût avec la marge de ses NOUVEAUX
   clients ouverts depuis le départ (octobre 2025) :
     année 1 = départ → décembre de l'année suivante (oct. 2025 → déc. 2026) : 33 %
     année 2 = exercice suivant (2027) : 66 %
     année 3 = exercice d'après (2028) : 100 %
   Deux lectures : cumulée (depuis le départ) et année par année.
   Mois pris en compte : mois clos dont les chiffres compta sont définitifs
   (avant 2026 : mois passés). Coût = coût mensuel saisi (Réglages).
   Sélection des clients et marge : mêmes règles que le reste de l'onglet
   (estSelRenta, caRenta, tauxClient). Réglages : DB.settings.renta3.
   Lecture seule sur les données, sauf le réglage du départ et des paliers.
   ===================================================================== */
(function(){
  'use strict';
  if(typeof VIEWS === 'undefined' || typeof DB === 'undefined' || typeof confRenta3 !== 'function'){ console.warn('renta3.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;

  function moisSuiv(m, n){ var d = new Date(+m.slice(0,4), +m.slice(5,7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function serie(a, b){ var l = []; for(var m = a; m <= b; m = moisSuiv(m, 1)) l.push(m); return l; }
  function periodes(){
    var c = confRenta3(), y0 = +c.debut.slice(0,4);
    return [
      {n:1, deb: c.debut, fin: (y0 + 1) + '-12', pct: c.pcts[0]},
      {n:2, deb: (y0 + 2) + '-01', fin: (y0 + 2) + '-12', pct: c.pcts[1]},
      {n:3, deb: (y0 + 3) + '-01', fin: (y0 + 3) + '-12', pct: c.pcts[2]}
    ];
  }
  function periodeDe(m, P){ for(var i = 0; i < P.length; i++){ if(m >= P[i].deb && m <= P[i].fin) return P[i]; } return null; }
  /* Mois clos et définitifs pour ce commercial. */
  function clos(com, m){
    if(m >= curMonth()) return false;
    if(m < '2026-01') return true;
    var o = officiel(com, m);
    return !!o && etatOfficiel(o, m) === 'definitif';
  }

  var CACHE = {};
  var renderOrig = window.render;
  window.render = function(){ CACHE = {}; return renderOrig.apply(this, arguments); };

  function calcul(com){
    if(CACHE[com]) return CACHE[com];
    var P = periodes(), deb = P[0].deb, fin = P[2].fin, cout = coutMensuel(com);
    var yCur = todayISO().slice(0,4);
    var clients = DB.clients.filter(function(c){ return commercialDe(c, yCur) === com && estSelRenta(c); });
    var mois = serie(deb, fin).map(function(m){
      var ok = clos(com, m), ca = 0, mg = 0;
      if(ok) clients.forEach(function(c){ var v = caRenta(c, m); if(!v) return; ca += v; mg += v * tauxClient(c, m, com, m.slice(0,4)) / 100; });
      return {m: m, clos: ok, ca: ca, marge: mg, cout: ok ? cout : 0, p: periodeDe(m, P)};
    });
    var faits = mois.filter(function(x){ return x.clos; });
    var dernier = faits.length ? faits[faits.length - 1].m : null;
    /* Rythme : moyenne des 3 derniers mois clos. */
    var der3 = faits.slice(-3), rythme = der3.length ? der3.reduce(function(s, x){ return s + x.marge; }, 0) / der3.length : 0;
    var margeCum = faits.reduce(function(s, x){ return s + x.marge; }, 0), coutCum = faits.reduce(function(s, x){ return s + x.cout; }, 0);
    var aVenir = function(jusqua){ return dernier ? serie(moisSuiv(dernier, 1), jusqua).length : serie(deb, jusqua).length; };
    var cumulFin = function(Pk){ /* coût total de deb à la fin de Pk */ return serie(deb, Pk.fin).length * cout; };
    var pCour = periodeDe(dernier || deb, P) || P[0];
    if(dernier && dernier === pCour.fin && pCour.n < 3) pCour = P[pCour.n];   /* période close : on vise la suivante */
    var cum = {marge: margeCum, cout: coutCum, couv: coutCum ? margeCum / coutCum * 100 : 0, cible: pCour.pct, p: pCour};
    var nR = aVenir(pCour.fin);
    cum.projFinP = (margeCum + rythme * nR) / cumulFin(pCour) * 100;
    cum.besoin = nR ? Math.max(0, (pCour.pct / 100 * cumulFin(pCour) - margeCum) / nR) : 0;
    var nT = aVenir(fin);
    cum.projFin = (margeCum + rythme * nT) / cumulFin(P[2]) * 100;
    cum.besoinFin = nT ? Math.max(0, (P[2].pct / 100 * cumulFin(P[2]) - margeCum) / nT) : 0;
    /* Équilibre (100 % cumulé) au rythme actuel */
    var eq = null;
    if(margeCum >= coutCum && coutCum) eq = 'atteint';
    else if(rythme > cout){ var k = Math.ceil((coutCum - margeCum) / (rythme - cout)); eq = moisSuiv(dernier || deb, k); }
    cum.equilibre = eq;
    var ans = P.map(function(Pk){
      var ms = mois.filter(function(x){ return x.p === Pk; }), f = ms.filter(function(x){ return x.clos; });
      var mg = f.reduce(function(s, x){ return s + x.marge; }, 0), co = f.reduce(function(s, x){ return s + x.cout; }, 0);
      var reste = ms.filter(function(x){ return !x.clos && x.m > (dernier || ''); }).length;
      var coTot = ms.length * cout;
      return {p: Pk, marge: mg, cout: co, couv: co ? mg / co * 100 : 0, nbClos: f.length, nb: ms.length,
        fini: f.length === ms.length, commence: f.length > 0, proj: coTot ? (mg + rythme * reste) / coTot * 100 : 0,
        besoin: reste ? Math.max(0, (Pk.pct / 100 * coTot - mg) / reste) : 0};
    });
    var r = {com: com, cout: cout, clients: clients.length, mois: mois, dernier: dernier, rythme: rythme, cum: cum, ans: ans, P: P};
    CACHE[com] = r;
    return r;
  }
  window.renta3 = calcul;

  window.r3Reglages = function(){
    var d = document.getElementById('r3_deb').value, p = [1, 2, 3].map(function(i){ return +document.getElementById('r3_p' + i).value || 0; });
    if(!/^\d{4}-\d{2}$/.test(d)){ toast('Mois de départ invalide', 'bad'); return; }
    DB.settings.renta3 = {debut: d, pcts: p, updatedAt: new Date().toISOString()};
    save(); toast('Objectif 3 ans enregistré', 'ok'); render();
  };

  var badge = function(v, cible){ return '<span class="tag ' + (v >= cible ? 'ok' : v >= cible * 0.8 ? 'warn' : 'bad') + '">' + pct(v) + '</span>'; };
  var pts = function(v){ var d = Math.round(v * 10) / 10; return '<span style="color:' + (d >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + (d > 0 ? '+' : '') + d.toLocaleString('fr-FR') + ' pt</span>'; };
  var lib = function(Pk){ return 'Année ' + Pk.n + ' (' + monthLabel(Pk.deb).replace(/ \d{4}$/, '') + ' ' + Pk.deb.slice(0,4) + ' → ' + monthLabel(Pk.fin) + ')'; };

  function carte(){
    var coms = AVEC_OBJ(); if(!coms.length) return '';
    var com = (typeof RENTA_COM !== 'undefined' && RENTA_COM) || coms[0].id;
    var R = calcul(com), c = R.cum, conf = confRenta3();
    var resume = coms.map(function(p){
      var x = calcul(p.id);
      return '<div class="kpi ' + (x.cum.couv >= x.cum.cible ? 'ok' : 'bad') + '" style="cursor:pointer" onclick="RENTA_COM=\'' + p.id + '\';render()">'
        + '<div class="lab">' + esc(p.nom) + (p.id === com ? ' · affiché' : '') + '</div><div class="val">' + pct(x.cum.couv) + '</div>'
        + '<div class="sub">du coût couvert depuis ' + monthLabel(conf.debut) + ' · cible ' + x.cum.cible + ' %</div>'
        + '<div class="bar"><i class="' + (x.cum.couv >= x.cum.cible ? 'ok' : 'bad') + '" style="width:' + Math.min(100, x.cum.couv) + '%"></i></div></div>';
    }).join('');
    var lignesAns = R.ans.map(function(a){
      return '<tr' + (a.commence ? '' : ' style="opacity:.5"') + '><td><strong>' + lib(a.p) + '</strong>' + (a.fini ? ' <span class="tag mute">terminée</span>' : a.commence ? ' <span class="tag info">en cours · ' + a.nbClos + '/' + a.nb + ' mois</span>' : '') + '</td>'
        + '<td class="num mono">' + a.p.pct + ' %</td>'
        + '<td class="num mono">' + (a.commence ? eur(a.marge) : '—') + '</td><td class="num mono" style="color:var(--ink3)">' + (a.commence ? eur(a.cout) : '—') + '</td>'
        + '<td class="num">' + (a.commence ? badge(a.couv, a.p.pct) : '—') + '</td>'
        + '<td class="num mono">' + (a.commence && !a.fini ? pct(a.proj) : a.fini ? '—' : '') + '</td>'
        + '<td class="num mono">' + (!a.fini && a.besoin ? eur(a.besoin) + '/mois' : '—') + '</td></tr>';
    }).join('');
    var dis = RO ? ' disabled' : '';
    return '<div class="card" style="border-left:4px solid var(--acc2)">'
      + '<div class="card-h"><div><div class="eyebrow">Objectif 3 ans · nouveaux clients depuis ' + monthLabel(conf.debut) + '</div><h3>Couverture du coût par la marge des nouveaux clients</h3></div>'
      + '<span class="hint">' + R.P.map(function(Pk){ return Pk.pct + ' %'; }).join(' → ') + ' · ' + (R.dernier ? 'chiffres jusqu\'à fin ' + monthLabel(R.dernier) : 'aucun mois clos') + '</span></div>'
      + '<div class="grid g' + Math.min(4, coms.length) + '" style="margin-bottom:14px">' + resume + '</div>'
      + '<h4 style="margin:4px 0 8px">' + esc(whoName(com)) + ' — lecture cumulée (depuis ' + monthLabel(conf.debut) + ')</h4>'
      + '<div class="grid g4">'
      +   '<div class="kpi info"><div class="lab">Marge cumulée</div><div class="val">' + eur(c.marge) + '</div><div class="sub">' + R.clients + ' nouveaux clients pris en compte</div></div>'
      +   '<div class="kpi bad"><div class="lab">Coût cumulé</div><div class="val">' + eur(c.cout) + '</div><div class="sub">' + eur(R.cout) + ' / mois</div></div>'
      +   '<div class="kpi ' + (c.couv >= c.cible ? 'ok' : 'bad') + '"><div class="lab">Couverture</div><div class="val">' + pct(c.couv) + '</div><div class="sub">cible ' + lib(c.p).split(' (')[0].toLowerCase() + ' : ' + c.cible + ' % · ' + pts(c.couv - c.cible) + '</div></div>'
      +   '<div class="kpi"><div class="lab">Rythme actuel</div><div class="val">' + eur(R.rythme) + '</div><div class="sub">de marge / mois (3 derniers mois clos)</div></div>'
      + '</div>'
      + '<div class="note ' + (c.projFinP >= c.cible ? 'ok' : 'warn') + '" style="margin-top:12px">'
      +   'Au rythme actuel, fin ' + monthLabel(c.p.fin) + ' : <strong>' + pct(c.projFinP) + '</strong> du coût couvert (cible ' + c.cible + ' %)'
      +   (c.besoin ? ' — il faut <strong>' + eur(c.besoin) + ' de marge par mois</strong> d\'ici là pour tenir la cible.' : ' — cible tenue.')
      +   '<br>Fin ' + monthLabel(R.P[2].fin) + ' : <strong>' + pct(c.projFin) + '</strong> (cible 100 %)' + (c.besoinFin ? ', soit ' + eur(c.besoinFin) + ' de marge par mois nécessaires.' : '.')
      +   ' Équilibre complet (100 % cumulé) : ' + (c.equilibre === 'atteint' ? '<strong>atteint</strong>.' : c.equilibre ? 'vers <strong>' + monthLabel(c.equilibre) + '</strong> au rythme actuel.' : '<strong>pas atteint au rythme actuel</strong> (la marge mensuelle reste sous le coût mensuel).')
      + '</div>'
      + '<div class="chartbox" style="margin-top:14px"><canvas id="chR3"></canvas></div>'
      + '<h4 style="margin:16px 0 8px">Lecture année par année</h4>'
      + '<div class="tw"><table><thead><tr><th>Période</th><th class="num">Cible</th><th class="num">Marge</th><th class="num">Coût</th><th class="num">Couverture</th><th class="num">Projection fin de période</th><th class="num">Nécessaire</th></tr></thead><tbody>' + lignesAns + '</tbody></table></div>'
      + '<details style="margin-top:12px"><summary class="hint" style="cursor:pointer">Réglages de l\'objectif 3 ans</summary>'
      + '<div class="grid g4" style="margin-top:10px;align-items:end">'
      +   '<div><label class="f">Départ</label><input type="month" id="r3_deb" value="' + conf.debut + '"' + dis + '></div>'
      +   [0, 1, 2].map(function(i){ return '<div><label class="f">Cible année ' + (i + 1) + ' (%)</label><input type="number" id="r3_p' + (i + 1) + '" value="' + conf.pcts[i] + '"' + dis + '></div>'; }).join('')
      + '</div>' + (RO ? '' : '<button class="btn sm" style="margin-top:10px" onclick="r3Reglages()">Enregistrer</button>')
      + '<p class="hint" style="margin-top:6px">Année 1 = du départ à décembre de l\'année suivante, puis un exercice par année. Mois pris en compte : mois clos dont les chiffres compta sont définitifs.</p></details>'
      + '</div>';
  }

  var vueOrig = VIEWS['performance:rentabilite'];
  if(typeof vueOrig === 'function'){
    VIEWS['performance:rentabilite'] = function(){
      var h = vueOrig.apply(this, arguments);
      var i = h.indexOf('<div class="grid g3"');   /* juste après la carte d'en-tête */
      var c = ''; try{ c = carte(); }catch(e){ console.warn('renta3', e); }
      return i >= 0 ? h.slice(0, i) + c + h.slice(i) : c + h;
    };
  }
  var afterOrig = AFTER['performance:rentabilite'];
  AFTER['performance:rentabilite'] = function(){
    if(typeof afterOrig === 'function') afterOrig();
    var el = document.getElementById('chR3'); if(!el || typeof Chart === 'undefined') return;
    var com = (typeof RENTA_COM !== 'undefined' && RENTA_COM) || (AVEC_OBJ()[0] || {}).id; if(!com) return;
    var R = calcul(com), cm = 0, cc = 0, ct = 0, proj = null;
    var lab = [], dM = [], dC = [], dO = [], dP = [];
    R.mois.forEach(function(x){
      ct += R.cout; if(x.clos){ cm += x.marge; cc += x.cout; }
      lab.push(monthLabel(x.m).replace(/ (\d{2})(\d{2})$/, ' $2'));
      dM.push(x.m <= (R.dernier || '') ? Math.round(cm) : null);
      dO.push(Math.round(ct * x.p.pct / 100));
      dC.push(Math.round(ct));
      if(R.dernier && x.m === R.dernier) proj = cm;
      if(R.dernier && x.m >= R.dernier){ dP.push(Math.round(proj)); proj += R.rythme; } else dP.push(null);
    });
    CHARTS.r3 = new Chart(el, {type:'line', data:{labels: lab, datasets:[
      {label:'Marge cumulée', data: dM, borderColor:'#1e9455', backgroundColor:'rgba(30,148,85,.12)', fill:true, tension:.25, pointRadius:0},
      {label:'Projection au rythme actuel', data: dP, borderColor:'#1e9455', borderDash:[5,4], pointRadius:0, tension:.25},
      {label:'Objectif (coût cumulé × cible)', data: dO, borderColor:'#e08a1e', stepped:false, pointRadius:0, borderWidth:2},
      {label:'Coût cumulé', data: dC, borderColor:'#c7364a', borderDash:[3,3], pointRadius:0}
    ]}, options: CHART_BASE});
  };
})();
