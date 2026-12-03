/* =====================================================================
   GIVEDIS OS — Tableau de bord : blocs « où agir »
   • Checklist de fin de mois (du 25 au 5 du mois suivant)
   • Jauge du taux de marge (taux de l'année, référence N-1, prochain palier)
   • Clients qui tirent la marge vers le bas + simulation
   • Mouvements de clients (gagnés, revenus, qui décrochent)
   • Gros clients pas visités
   • Clients actifs et panier moyen face à N-1
   • Efficacité de la prospection
   • Dépendance aux 10 premiers clients
   Lecture seule : aucun enregistrement. Inséré avant « Top 10 clients ».
   ===================================================================== */
(function(){
  'use strict';
  if(typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('tdb.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;

  function moisSuiv(m, n){ var d = new Date(+m.slice(0,4), +m.slice(5,7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function seuilA(){ var s = (DB.settings || {}).seuilActif; return s != null && s !== '' && !isNaN(+s) ? +s : 250; }
  function seuilNouveauVal(){ return typeof seuilNouveau === 'function' ? seuilNouveau() : 250; }
  var nb = function(v){ return (v === '' || v === null || v === undefined || isNaN(+v)) ? null : +v; };
  var lien = function(c){ return '<a href="#" onclick="clientModal(\'' + c.id + '\');return false">' + esc(c.nom) + '</a>'; };

  /* Clients (fiches propriétaires) + achats (toutes fiches et historique), cache par rendu */
  var CACHE = null;
  var renderOrig = window.render;
  window.render = function(){ CACHE = null; return renderOrig.apply(this, arguments); };
  function base(){
    if(CACHE) return CACHE;
    var y = todayISO().slice(0,4), histOk = !!(window.HIST && HIST.actif && HIST.actif());
    var G = [];
    DB.clients.forEach(function(c){
      if(c.__hist) return;
      if(histOk && HIST.estProprio){ try{ if(!HIST.estProprio(c, y)) return; }catch(e){} }
      G.push({c: c, m: typeof achatsClient === 'function' ? achatsClient(c, y) : (c.caByMonth || {})});
    });
    /* mois de référence : dernier mois passé avec des chiffres clients */
    var ref = moisSuiv(curMonth(), -1);
    /* chaque portefeuille affiché doit avoir des chiffres clients ce mois-là, et un import compta non partiel */
    for(var k = 0; k < 6; k++){
      var mm = moisSuiv(curMonth(), -1 - k);
      var ok = ACTIFS().every(function(p){
        var o = officiel(p.id, mm); if(o && etatOfficiel(o, mm) !== 'definitif') return false;
        return G.some(function(g){ return +(g.m[mm] || 0) > 0 && commercialDeMois(g.c, mm) === p.id; });
      });
      if(ok){ ref = mm; break; }
    }
    CACHE = {G: G, ref: ref, vis: {}};
    return CACHE;
  }
  function ca(g, m){ return +(g.m[m] || 0); }
  function de(com, m){ return base().G.filter(function(g){ return commercialDeMois(g.c, m) === com; }); }
  function derniereVisite(c){
    var B = base(); if(!B.visIdx){ B.visIdx = {}; DB.visites.forEach(function(v){ if(!v.clientId || !v.date) return; if(!B.visIdx[v.clientId] || v.date > B.visIdx[v.clientId]) B.visIdx[v.clientId] = v.date; }); }
    return B.visIdx[c.id] || null;
  }
  function carte(titre, sous, corps, ey){ return '<div class="card"><div class="card-h"><div>' + (ey ? '<div class="eyebrow">' + ey + '</div>' : '') + '<h3>' + titre + '</h3></div>' + (sous ? '<span class="hint">' + sous + '</span>' : '') + '</div>' + corps + '</div>'; }

  /* ---------- 1. Checklist de fin de mois ---------- */
  function checklist(){
    if(RO) return '';
    var j = +todayISO().slice(8,10);
    if(j < 25 && j > 5) return '';
    var mk = j >= 25 ? curMonth() : moisSuiv(curMonth(), -1);
    var itin = AVEC_OBJ(), tous = ACTIFS();
    var compta = tous.every(function(p){ var o = officiel(p.id, mk); return o && etatOfficiel(o, mk) === 'definitif'; });
    var sais = itin.every(function(p){ var s = saisieRetenue(p.id, mk); return s && (finDeMois(mk) <= todayISO() ? arreteSaisie(s) >= moisSuiv(mk, 0) + '-25' : true); });
    var reu = (DB.reunions || []).some(function(r){ return r.semaine === semaineCourante(); });
    var cr = itin.every(function(p){ return !!(DB.comptesRendus || {})[mk + '|' + p.id]; });
    var clo = typeof window.clotureDe === 'function' ? !!window.clotureDe(mk) : false;
    var al = typeof window.alertesCoherence === 'function' ? window.alertesCoherence().filter(function(a){ return a.niv === 'bad'; }).length : 0;
    var items = [
      [compta, 'Chiffres compta de ' + monthLabel(mk) + ' importés (définitifs)', ['data','compta']],
      [sais, 'Saisies hebdo à jour jusqu\'à la fin du mois', ['performance','semaine']],
      [reu, 'Réunion hebdomadaire de la semaine faite', ['pilotage','reunion']],
      [cr, 'Compte rendu mensuel de ' + monthLabel(mk) + ' rédigé pour chaque commercial', ['pilotage','compterendu']],
      [!al, al ? al + ' alerte' + (al > 1 ? 's' : '') + ' « à corriger » restante' + (al > 1 ? 's' : '') : 'Aucune alerte « à corriger »', ['pilotage','dashboard']],
      [clo, 'Primes de ' + monthLabel(mk) + ' clôturées', ['performance','primes']]
    ];
    var fait = items.filter(function(i){ return i[0]; }).length;
    return '<div class="card" style="border-left:4px solid ' + (fait === items.length ? 'var(--ok)' : 'var(--acc2)') + '"><div class="card-h"><div><div class="eyebrow">Fin de mois</div><h3>Checklist de clôture · ' + monthLabel(mk) + '</h3></div><span class="tag ' + (fait === items.length ? 'ok' : 'warn') + '">' + fait + ' / ' + items.length + '</span></div>'
      + items.map(function(i){ return '<div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-top:1px solid var(--line)"><span style="font-size:16px;color:' + (i[0] ? 'var(--ok)' : 'var(--ink3)') + '">' + (i[0] ? '✔' : '○') + '</span><span style="flex:1' + (i[0] ? ';color:var(--ink3)' : '') + '">' + i[1] + '</span>' + (i[0] ? '' : '<button class="btn ghost sm" onclick="go(\'' + i[2][0] + '\',\'' + i[2][1] + '\')">Ouvrir</button>') + '</div>'; }).join('')
      + '</div>';
  }

  /* ---------- 2. Jauge du taux de marge ---------- */
  function refMarge(com, y){
    var pm = ((DB.settings || {}).primeMarge || {})[y] || {}, man = nb(((pm.coms || {})[com] || {}).ref);
    if(man !== null) return man;
    var yP = String(+y - 1), c = 0, m = 0;
    for(var i = 1; i <= 12; i++){ var s = statsN1(com, yP + '-' + String(i).padStart(2, '0')); c += s.ca || 0; m += s.marge || 0; }
    return c ? m / c * 100 : null;
  }
  function jauge(){
    var y = todayISO().slice(0,4), pm = ((DB.settings || {}).primeMarge || {})[y] || {};
    var cartes = AVEC_OBJ().map(function(p){
      var r = ytdC(p.id, y, 12), t = r.ca ? r.marge / r.ca * 100 : null, ref = refMarge(p.id, y);
      if(t === null || ref === null) return '';
      var d = t - ref, rg = pm.memePourTous === false ? (((pm.coms || {})[p.id] || {}).regle || {}) : (pm.regle || {});
      var pas = nb(rg.pas) || 1, mt = nb(rg.montant);
      var proch = d >= 0 ? (Math.floor(d / pas + 1e-9) + 1) * pas - d : pas - d;
      var pos = Math.max(0, Math.min(100, 50 + d / 3 * 50));
      return '<div class="kpi ' + (d >= 0 ? 'ok' : 'bad') + '"><div class="lab">' + esc(p.nom) + ' · taux de marge ' + y + '</div><div class="val">' + pct(t) + '</div>'
        + '<div class="sub">référence ' + (+y - 1) + ' : ' + pct(ref) + ' · <strong style="color:' + (d >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + (d > 0 ? '+' : '') + d.toFixed(2).replace('.', ',') + ' pt</strong></div>'
        + '<div style="position:relative;height:8px;border-radius:4px;margin:8px 0 4px;background:linear-gradient(90deg,var(--bad),#e9ecf2 50%,var(--ok))"><span style="position:absolute;left:50%;top:-3px;width:2px;height:14px;background:var(--ink2)"></span><span style="position:absolute;left:calc(' + pos + '% - 6px);top:-3px;width:12px;height:14px;border-radius:3px;background:var(--ink);border:2px solid #fff"></span></div>'
        + '<div class="sub">−3 pt · réf · +3 pt — ' + (mt ? 'prochain palier : encore ' + proch.toFixed(2).replace('.', ',') + ' pt → ' + eur((Math.max(0, Math.floor(d / pas + 1e-9)) + 1) * mt) : 'prime marge : montant à définir') + '</div></div>';
    }).filter(Boolean);
    return cartes.length ? '<div class="grid g' + Math.min(4, cartes.length) + '" style="margin-bottom:16px">' + cartes.join('') + '</div>' : '';
  }

  /* ---------- 3. Clients qui tirent la marge vers le bas ---------- */
  var BAS = {com: ''};
  window.tdbBas = function(v){ BAS.com = v; render(); };
  function tauxConnu(g, m, y){
    try{ if(window.HIST && HIST.tauxGroupe){ var t = HIST.tauxGroupe(g.c, m, y); if(t && !t.repli) return t.t; } }catch(e){}
    var x = (g.c.margeByMonth || {})[m]; if(x != null && x !== '') return +x;
    if(g.c.margeDefaut != null && g.c.margeDefaut !== '') return +g.c.margeDefaut;
    return null;
  }
  function margeBasse(){
    var y = todayISO().slice(0,4), coms = AVEC_OBJ(); if(!coms.length) return '';
    var com = BAS.com && coms.some(function(c){ return c.id === BAS.com; }) ? BAS.com : coms[0].id;
    var ms = monthsOfYear(y).filter(function(m){ return m < curMonth(); });
    var rows = [], caT = 0, mgT = 0;
    base().G.forEach(function(g){
      var c = 0, mg = 0, cConnu = 0;
      ms.forEach(function(m){ if(commercialDeMois(g.c, m) !== com) return; var v = ca(g, m); if(!v) return; c += v; var t = tauxConnu(g, m, y); if(t !== null){ mg += v * t / 100; cConnu += v; } });
      if(cConnu > 0){ caT += cConnu; mgT += mg; rows.push({g: g, ca: cConnu, tx: mg / cConnu * 100}); }
    });
    if(!rows.length) return carte('Clients qui tirent la marge vers le bas', '', '<div class="empty"><p>Pas de taux de marge par client connu pour ce portefeuille (ils viennent des imports compta).</p></div>');
    var txP = mgT / caT * 100;
    var bas = rows.filter(function(r){ return r.tx < txP && r.ca >= 1000; }).map(function(r){ r.manque = r.ca * (txP - r.tx) / 100; return r; }).sort(function(a, b){ return b.manque - a.manque; }).slice(0, 10);
    var gain = bas.reduce(function(s, r){ return s + r.manque; }, 0);
    var gain2 = bas.reduce(function(s, r){ return s + r.ca * 0.02; }, 0);
    return carte('Clients qui tirent la marge vers le bas', 'depuis janvier ' + y + ' · taux connus',
      '<div style="display:flex;gap:10px;align-items:center;margin-bottom:10px;flex-wrap:wrap"><select style="width:auto" onchange="tdbBas(this.value)">' + coms.map(function(c){ return '<option value="' + c.id + '"' + (c.id === com ? ' selected' : '') + '>' + esc(c.nom) + '</option>'; }).join('') + '</select>'
      + '<span class="hint">Taux du portefeuille : <strong>' + pct(txP) + '</strong> (sur ' + eur(caT) + ' de CA au taux connu)</span></div>'
      + '<div class="note" style="margin-bottom:10px">Simulation : si ces ' + bas.length + ' clients remontaient au taux du portefeuille, <strong>+' + eur(gain) + '</strong> de marge, soit <strong>+' + (gain / caT * 100).toFixed(2).replace('.', ',') + ' pt</strong> sur le portefeuille. Gagner seulement 2 points chez eux : +' + eur(gain2) + ' (+' + (gain2 / caT * 100).toFixed(2).replace('.', ',') + ' pt).</div>'
      + (bas.length ? '<div class="tw"><table><thead><tr><th>Client</th><th class="num">CA ' + y + '</th><th class="num">Taux</th><th class="num">Écart / portefeuille</th><th class="num">Marge « manquante »</th></tr></thead><tbody>'
        + bas.map(function(r){ return '<tr><td><strong>' + lien(r.g.c) + '</strong></td><td class="num mono">' + eur(r.ca) + '</td><td class="num mono" style="color:var(--bad)">' + pct(r.tx) + '</td><td class="num mono">' + (r.tx - txP).toFixed(1).replace('.', ',') + ' pt</td><td class="num mono" style="font-weight:600">' + eur(r.manque) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="hint">Aucun client notable sous le taux du portefeuille.</p>'));
  }

  /* ---------- 4. Mouvements de clients ---------- */
  function mouvements(){
    var B = base(), m = B.ref, s = seuilA(), coms = ACTIFS();
    var col = coms.map(function(p){
      var G = de(p.id, m);
      var nv = typeof nouveauxDuMois === 'function' ? nouveauxDuMois(p.id, m) : [];
      var nvId = {}; nv.forEach(function(c){ nvId[c.id] = 1; });
      var revenus = G.filter(function(g){ if(nvId[g.c.id] || ca(g, m) < s) return false; for(var i = 1; i <= 3; i++) if(ca(g, moisSuiv(m, -i)) > 0) return false; return true; });
      var decro = G.filter(function(g){ if(ca(g, m) > 0 || ca(g, moisSuiv(m, -1)) > 0) return false; var n = 0; for(var i = 2; i <= 7; i++) if(ca(g, moisSuiv(m, -i)) > 0) n++; return n >= 4; })
        .map(function(g){ var t = 0; for(var i = 2; i <= 7; i++) t += ca(g, moisSuiv(m, -i)); return {g: g, moy: t / 6}; }).sort(function(a, b){ return b.moy - a.moy; });
      return '<div><h4 style="margin-bottom:6px">' + esc(p.nom) + '</h4>'
        + '<div class="hint" style="margin:4px 0">Gagnés (nouveaux) : <strong>' + nv.length + '</strong></div>' + nv.slice(0, 4).map(function(c){ return '<div>• ' + lien(c) + '</div>'; }).join('')
        + '<div class="hint" style="margin:8px 0 4px">Revenus après 3 mois sans commande : <strong>' + revenus.length + '</strong></div>' + revenus.slice(0, 4).map(function(g){ return '<div>• ' + lien(g.c) + ' <span class="hint">' + eur(ca(g, m)) + '</span></div>'; }).join('')
        + '<div class="hint" style="margin:8px 0 4px;color:var(--bad)">Décrochent (réguliers, rien depuis 2 mois) : <strong>' + decro.length + '</strong></div>' + decro.slice(0, 6).map(function(x){ return '<div>• ' + lien(x.g.c) + ' <span class="hint">~' + eur(x.moy) + '/mois avant</span></div>'; }).join('')
        + '</div>';
    });
    return carte('Mouvements de clients', monthLabel(m), '<div class="grid g' + Math.min(3, coms.length) + '" style="align-items:start">' + col.join('') + '</div>');
  }

  /* ---------- 5. Gros clients pas visités ---------- */
  var JOURS = 45;
  function grosNonVisites(){
    var m = base().ref, coms = AVEC_OBJ(), auj = new Date(todayISO());
    var col = coms.map(function(p){
      var G = de(p.id, m).map(function(g){ var t = 0; for(var i = 0; i < 12; i++) t += ca(g, moisSuiv(m, -i)); return {g: g, ca12: t}; }).sort(function(a, b){ return b.ca12 - a.ca12; }).slice(0, 20);
      var l = G.map(function(x){ var d = derniereVisite(x.g.c); x.jours = d ? Math.round((auj - new Date(d)) / 86400000) : null; x.der = d; return x; }).filter(function(x){ return x.jours === null || x.jours > JOURS; });
      return '<div><h4 style="margin-bottom:6px">' + esc(p.nom) + ' <span class="hint">' + l.length + ' / 20 premiers clients</span></h4>'
        + (l.length ? l.slice(0, 8).map(function(x){ return '<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px solid var(--line)"><span>' + lien(x.g.c) + '</span><span class="hint">' + eur(x.ca12) + ' · ' + (x.der ? 'vu il y a ' + x.jours + ' j' : 'jamais visité') + '</span></div>'; }).join('') : '<p class="hint">Tous vus depuis moins de ' + JOURS + ' jours.</p>')
        + '</div>';
    });
    return carte('Gros clients pas visités depuis ' + JOURS + ' jours', '20 premiers clients par CA sur 12 mois', '<div class="grid g' + Math.min(3, coms.length) + '" style="align-items:start">' + col.join('') + '</div>');
  }

  /* ---------- 6. Clients actifs et panier moyen ---------- */
  function panier(){
    var m = base().ref, mP = moisSuiv(m, -12), s = seuilA(), coms = ACTIFS();
    var rows = coms.map(function(p){
      var G = de(p.id, m), GP = base().G.filter(function(g){ return commercialDeMois(g.c, m) === p.id; });
      var ach = G.filter(function(g){ return ca(g, m) > 0; }), achP = GP.filter(function(g){ return ca(g, mP) > 0; });
      var act = ach.filter(function(g){ return ca(g, m) >= s; }).length, actP = achP.filter(function(g){ return ca(g, mP) >= s; }).length;
      var c = ach.reduce(function(t, g){ return t + ca(g, m); }, 0), cP = achP.reduce(function(t, g){ return t + ca(g, mP); }, 0);
      var pan = ach.length ? c / ach.length : 0, panP = achP.length ? cP / achP.length : 0;
      return '<tr><td><strong>' + esc(p.nom) + '</strong></td><td class="num mono">' + ach.length + ' <span class="hint">/ ' + achP.length + '</span></td><td class="num mono">' + act + ' <span class="hint">/ ' + actP + '</span></td>'
        + '<td class="num mono" style="font-weight:600">' + eur(pan) + '</td><td class="num mono" style="color:var(--ink3)">' + eur(panP) + '</td><td>' + evoTag(evo(pan, panP)) + '</td>'
        + '<td class="hint">' + (achP.length && panP ? (ach.length >= achP.length && pan < panP ? 'plus de clients, paniers plus petits' : ach.length < achP.length && pan >= panP ? 'moins de clients, paniers plus gros' : ach.length >= achP.length ? 'plus de clients et paniers' : 'moins de clients et paniers') : '') + '</td></tr>';
    });
    return carte('Clients actifs et panier moyen', monthLabel(m) + ' face à ' + monthLabel(mP) + ' (même portefeuille)',
      '<div class="tw"><table><thead><tr><th>Portefeuille</th><th class="num">Acheteurs <span class="hint">/ N-1</span></th><th class="num">Actifs ≥ ' + eur(s) + ' <span class="hint">/ N-1</span></th><th class="num">Panier moyen</th><th class="num">N-1</th><th>Évolution</th><th>Lecture</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>');
  }

  /* ---------- 7. Prospection ---------- */
  function prospection(){
    var y = todayISO().slice(0,4), coms = AVEC_OBJ();
    var rows = coms.map(function(p){
      var vs = DB.visites.filter(function(v){ return v.commercial === p.id && (v.date || '').slice(0,4) === y && estVisiteProspection(v); });
      var ids = {}; vs.forEach(function(v){ if(v.clientId && (!ids[v.clientId] || v.date < ids[v.clientId])) ids[v.clientId] = v.date; });
      /* Devenu client : achats (toutes fiches du client) à partir du mois de la 1re visite, aucun achat dans les 12 mois d'avant. */
      var vu = {}, prospects = Object.keys(ids).filter(function(id){
        var c = clientById(id); if(!c) return false;
        var k = c.nomKey || normKey(c.nom); if(vu[k]) return false; vu[k] = 1; return true;
      });
      var caConv = 0;
      var conv = prospects.filter(function(id){
        var c = clientById(id), t = typeof achatsClient === 'function' ? achatsClient(c, y) : (c.caByMonth || {}), m0 = ids[id].slice(0,7);
        for(var i = 1; i <= 12; i++){ if(+(t[moisSuiv(m0, -i)] || 0) > 0) return false; }
        var apres = Object.keys(t).filter(function(m){ return m >= m0 && m.slice(0,4) === y; }).reduce(function(s2, m){ return s2 + (+t[m] || 0); }, 0);
        if(apres >= seuilNouveauVal()){ caConv += apres; return true; }
        return false;
      });
      return '<tr><td><strong>' + esc(p.nom) + '</strong></td><td class="num mono">' + vs.length + '</td><td class="num mono">' + prospects.length + '</td><td class="num mono" style="font-weight:600">' + conv.length + '</td>'
        + '<td class="num">' + (prospects.length ? '<span class="tag ' + (conv.length / prospects.length >= 0.2 ? 'ok' : 'warn') + '">' + pct(conv.length / prospects.length * 100) + '</span>' : '—') + '</td><td class="num mono">' + eur(caConv) + '</td>'
        + '<td class="num mono">' + (conv.length ? (vs.length / conv.length).toFixed(1).replace('.', ',') : '—') + '</td></tr>';
    });
    return carte('Efficacité de la prospection', 'depuis janvier ' + y,
      '<div class="tw"><table><thead><tr><th>Commercial</th><th class="num">RDV prospection</th><th class="num">Prospects vus</th><th class="num">Devenus clients</th><th class="num">Transformation</th><th class="num">CA de ces clients</th><th class="num">RDV par client gagné</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>'
      + '<p class="hint" style="margin-top:6px">« Devenu client » : au moins ' + eur(seuilNouveauVal()) + ' d\'achats (toutes ses fiches) depuis le mois de sa première visite de prospection, sans aucun achat dans les 12 mois d\'avant. Un prospect déjà client n\'est pas compté.' + (function(){ var d = DB.visites.filter(function(v){ return (v.date || '').slice(0,4) === y && estVisiteProspection(v); }).map(function(v){ return v.date; }).sort()[0]; return d ? ' Visites de prospection enregistrées depuis le ' + fdate(d) + ' : la transformation se mesure à partir de cette date (un prospect met souvent plusieurs mois à commander).' : ''; })() + '</p>');
  }

  /* ---------- 8. Dépendance aux 10 premiers clients ---------- */
  function dependance(){
    var m = base().ref, coms = ACTIFS();
    var cartes = coms.map(function(p){
      var G = de(p.id, m).map(function(g){ var t = 0; for(var i = 0; i < 12; i++) t += ca(g, moisSuiv(m, -i)); return {g: g, t: t}; }).filter(function(x){ return x.t > 0; }).sort(function(a, b){ return b.t - a.t; });
      var tot = G.reduce(function(s, x){ return s + x.t; }, 0), t10 = G.slice(0, 10).reduce(function(s, x){ return s + x.t; }, 0), t1 = G.length ? G[0].t : 0;
      var part = tot ? t10 / tot * 100 : 0;
      return '<div class="kpi ' + (part >= 60 ? 'bad' : part >= 45 ? 'warn' : 'ok') + '"><div class="lab">' + esc(p.nom) + '</div><div class="val">' + pct(part) + '</div><div class="sub">du CA 12 mois fait par les 10 premiers clients (' + G.length + ' clients)</div>'
        + '<div class="bar"><i class="' + (part >= 60 ? 'bad' : '') + '" style="width:' + Math.min(100, part) + '%"></i></div><div class="sub" style="margin-top:4px">1er client : ' + (G.length ? esc(G[0].g.c.nom) + ' · ' + pct(tot ? t1 / tot * 100 : 0) : '—') + '</div></div>';
    });
    return carte('Dépendance aux 10 premiers clients', '12 mois glissants jusqu\'à ' + monthLabel(m), '<div class="grid g' + Math.min(4, coms.length) + '">' + cartes.join('') + '</div><p class="hint" style="margin-top:6px">Au-delà de 60 %, la perte d\'un seul gros client pèse lourd sur le portefeuille.</p>');
  }

  /* ---------- Insertion ---------- */
  function blocs(){
    var h = [checklist()];
    if(AVEC_OBJ().length) h.push(jauge());
    h.push(mouvements(), grosNonVisites());
    if(AVEC_OBJ().length) h.push(margeBasse());
    h.push(panier());
    if(AVEC_OBJ().length) h.push(prospection());
    h.push(dependance());
    return h.join('');
  }
  var vueOrig = VIEWS['pilotage:dashboard'];
  if(typeof vueOrig === 'function'){
    VIEWS['pilotage:dashboard'] = function(){
      var h = vueOrig.apply(this, arguments);
      if(YEAR !== todayISO().slice(0,4)) return h;
      var b = ''; try{ b = blocs(); }catch(e){ console.warn('tdb', e); return h; }
      var i = h.indexOf('<h3>Top 10 clients par');
      if(i < 0) return h + b;
      var j = h.lastIndexOf('<div class="card">', i);
      return h.slice(0, j) + b + h.slice(j);
    };
  }
})();

/* Le premier écran est dessiné avant le chargement de tous les modules (bandeau d'alertes,
   blocs, historique 2025…) : on le redessine une fois la page entièrement chargée. */
(function(){
  function redessiner(){ try{ if(typeof render === 'function' && typeof DB !== 'undefined' && DB) render(); }catch(e){ console.warn('rendu après chargement', e); } }
  if(document.readyState === 'complete') setTimeout(redessiner, 0);
  else window.addEventListener('load', function(){ setTimeout(redessiner, 0); });
})();
