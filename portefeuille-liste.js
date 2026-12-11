/* =========================================================================
   GIVEDIS OS — Données › Portefeuille (consultation)
   -------------------------------------------------------------------------
   Le listing des clients du portefeuille de chaque commercial et du magasin,
   pour l'exercice affiché. Lecture seule : rien n'est modifié.

   • Portefeuille = clients attribués à la personne sur l'exercice (portefeuille
     validé ou brouillon, sinon commercial actuel ; transferts compris).
     Avec l'historique compta, un client = toutes ses fiches du même nom + la
     part du fichier global, compté une seule fois (fiche principale).
   • Colonnes : client, code, ouverture, CA année (à date), CA N-1 même période
     (et N-1 total), évolution, marge et taux, dernière commande, dernière
     visite, repères (nouveau, actif constant, en perte, inactif, transféré).
   • Recherche, tri, filtre par repère, clic → fiche client, export Excel / PDF.
   À charger après transferts.js.
   ========================================================================= */
(function(){
  'use strict';
  if(typeof NAV === 'undefined' || typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('portefeuille-liste.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;
  if(RO) return;

  var i = NAV.data.tabs.findIndex(function(t){ return t.id === 'portefeuilles'; });
  NAV.data.tabs.splice(i >= 0 ? i + 1 : NAV.data.tabs.length, 0, {id:'portefeuille', label:'Portefeuille'});

  var S = {com: null, q: '', tri: 'ca', sens: -1, filtre: ''};
  var REP = {
    nouveau:   {lib: 'Nouveau',         cls: 'info'},
    constant:  {lib: 'Actif constant',  cls: 'ok'},
    perte:     {lib: 'En perte',        cls: 'bad'},
    perdu:     {lib: 'Perdu',           cls: 'bad'},
    inactif:   {lib: 'Inactif',         cls: 'warn'},
    transfere: {lib: 'Transféré',       cls: 'mute'}
  };

  function sum(a){ return a.reduce(function(s, x){ return s + (+x || 0); }, 0); }
  function seuilActif(){ var s = (DB.settings || {}).seuilActif; return s != null && s !== '' && !isNaN(+s) ? +s : 250; }
  function hist(){ return !!(window.HIST && HIST.actif && HIST.actif()); }
  function personnes(){
    return DB.commerciaux.filter(function(c){ return c.actif !== false && c.id !== (window.HIST && HIST.COM); });
  }
  function moisDecaleL(m, n){ var d = new Date(+m.slice(0,4), +m.slice(5,7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function fmtMois(m){ return m ? monthLabel(m) : '—'; }
  function fmtDate(d){ return d ? new Date(d).toLocaleDateString('fr-FR') : '—'; }

  /* ---------- Calcul du portefeuille ---------- */
  function lignes(com, y){
    y = String(y);
    var yP = String(+y - 1), cur = todayISO().slice(0,4);
    var lim = y < cur ? y + '-12' : y > cur ? null : curMonth();          /* CA à date : jusqu'à ce mois */
    var msN = lim ? monthsOfYear(y).filter(function(m){ return m <= lim; }) : [];
    var msPtot = monthsOfYear(yP);
    var H = hist(), s = seuilActif();

    /* visites : dernière visite par fiche */
    var vis = {};
    (DB.visites || []).forEach(function(v){ if(v && v.clientId && v.date && (!vis[v.clientId] || v.date > vis[v.clientId])) vis[v.clientId] = v.date; });

    /* 1. les clients du portefeuille */
    var base = [];
    DB.clients.forEach(function(c){
      if(c.__hist) return;
      if(H && HIST.estProprio){ try{ if(!HIST.estProprio(c, y)) return; }catch(e){} }
      var cp = typeof commercialPrevu === 'function' ? commercialPrevu(c, y) : commercialDe(c, y);
      if(cp !== com) return;
      base.push({c: c, a: typeof achatsClient === 'function' ? achatsClient(c, y) : (c.caByMonth || {})});
    });

    /* 2. mois comparables : passés, avec des chiffres clients, import compta définitif (pas partiel) */
    var msC = msN.filter(function(m){
      if(y === cur && m >= curMonth()) return false;
      if(!base.some(function(b){ return +(b.a[m] || 0) > 0; })) return false;
      if(typeof officiel === 'function' && typeof etatOfficiel === 'function'){
        try{ var o = officiel(com, m); if(o && etatOfficiel(o, m) !== 'definitif') return false; }catch(e){}
      }
      return true;
    });
    var msP = msC.map(function(m){ return yP + m.slice(4); });

    var out = [];
    base.forEach(function(b){
      var c = b.c, a = b.a;
      var fiches = H && HIST.fichesGroupe ? (HIST.fichesGroupe(c, y) || [c]) : [c];
      var caM = function(m){ return +(a[m] || 0); };
      var caNtot = sum(msN.map(caM)), caN = sum(msC.map(caM)), caP = sum(msP.map(caM)), caPtot = sum(msPtot.map(caM));
      var mg = 0, repli = false;
      msN.forEach(function(m){
        var v = caM(m); if(!v) return;
        var t = null;
        if(H && HIST.tauxGroupe){ try{ var tg = HIST.tauxGroupe(c, m, y); if(tg) t = tg.t; }catch(e){} }
        if(t === null){ t = tauxClient(c, m, com, y); if(typeof origineTaux === 'function' && origineTaux(c, m) === 'repli') repli = true; }
        mg += v * (+t || 0) / 100;
      });
      var der = ''; Object.keys(a).forEach(function(m){ if(+a[m] > 0 && m > der && (!lim || m <= lim)) der = m; });
      var dv = ''; fiches.forEach(function(f){ if(f && f.id && vis[f.id] && vis[f.id] > dv) dv = vis[f.id]; });
      var codes = [].concat(c.codes || [], c.code ? [c.code] : []);
      if(!codes.length && DB.historique){
        Object.keys(DB.historique).sort().reverse().some(function(k){ var hc = ((DB.historique[k] || {}).clients || {})[c.nomKey]; if(hc && hc.codes && hc.codes.length){ codes = hc.codes.slice(); return true; } return false; });
      }
      var rep = [];
      var mn = null; try{ mn = typeof moisNouveau === 'function' ? moisNouveau(c, y) : null; }catch(e){}
      if(mn) rep.push('nouveau');
      var trf = null;
      if(typeof transfertsDe === 'function' && c.id){
        var T = transfertsDe(c.id);
        if(T) T.forEach(function(t){ if(t.mois && t.mois.slice(0,4) === y) trf = t; });
      }
      if(trf) rep.push('transfere');
      var debut = null, ok = true, nbA = 0;
      msC.forEach(function(m){
        var act = caM(m) >= s;
        if(debut === null){ if(act){ debut = m; nbA = 1; } return; }
        if(!act) ok = false; else nbA++;
      });
      if(debut !== null && ok && nbA >= 2) rep.push('constant');
      var der3 = msC.slice(-3);
      if(der3.length && !der3.some(function(m){ return caM(m) > 0; })) rep.push('inactif');
      if(caP > 0 && caNtot <= 0) rep.push('perdu');
      else if(caP > 0 && caN < caP * 0.8 && !mn) rep.push('perte');
      out.push({c: c, codes: codes, ouv: c.dateOuverture || '', caN: caN, caNtot: caNtot, caP: caP, caPtot: caPtot,
        evo: caP > 0 ? (caN / caP - 1) * 100 : null, mg: mg, tx: caNtot ? mg / caNtot * 100 : null, repli: repli,
        der: der, dv: dv, rep: rep, trf: trf, nbFiches: fiches.length});
    });
    return {y: y, yP: yP, lim: lim, msC: msC, l: out};
  }

  function trier(l){
    var k = S.tri, s = S.sens;
    var val = function(x){
      switch(k){
        case 'nom': return (x.c.nom || '').toLowerCase();
        case 'code': return (x.codes[0] || '').toLowerCase();
        case 'ouv': return x.ouv || '';
        case 'caP': return x.caP;
        case 'evo': return x.evo === null ? -Infinity : x.evo;
        case 'mg': return x.mg;
        case 'tx': return x.tx === null ? -Infinity : x.tx;
        case 'der': return x.der || '';
        case 'dv': return x.dv || '';
        case 'rep': return x.rep.join(',');
        default: return x.caN;
      }
    };
    return l.slice().sort(function(a, b){ var va = val(a), vb = val(b); return (va < vb ? -1 : va > vb ? 1 : 0) * s || (b.caN - a.caN); });
  }
  function filtrer(l){
    var q = (typeof normKey === 'function' ? normKey(S.q) : S.q.toLowerCase()).trim();
    return l.filter(function(x){
      if(S.filtre && x.rep.indexOf(S.filtre) < 0) return false;
      if(!q) return true;
      return (x.c.nomKey || '').indexOf(q) >= 0 || (x.c.nom || '').toLowerCase().indexOf(S.q.toLowerCase().trim()) >= 0 ||
        x.codes.some(function(cd){ return String(cd).toLowerCase().indexOf(S.q.toLowerCase().trim()) >= 0; });
    });
  }

  function etat(){
    var ps = personnes();
    if(!S.com || !ps.some(function(p){ return p.id === S.com; })) S.com = ps.length ? ps[0].id : null;
    return ps;
  }

  /* ---------- Écran ---------- */
  VIEWS['data:portefeuille'] = function(){
    var ps = etat();
    if(!S.com) return '<div class="card"><div class="empty"><p>Aucun commercial.</p></div></div>';
    var R = lignes(S.com, YEAR), y = R.y, yP = R.yP;
    var nom = whoName(S.com);
    var tous = R.l;
    var l = trier(filtrer(tous));
    var T = {n: tous.length, act: tous.filter(function(x){ return x.caNtot > 0; }).length,
      caN: sum(tous.map(function(x){ return x.caN; })), caNtot: sum(tous.map(function(x){ return x.caNtot; })), caP: sum(tous.map(function(x){ return x.caP; })),
      caPtot: sum(tous.map(function(x){ return x.caPtot; })), mg: sum(tous.map(function(x){ return x.mg; }))};
    var cnt = {}; Object.keys(REP).forEach(function(k){ cnt[k] = tous.filter(function(x){ return x.rep.indexOf(k) >= 0; }).length; });
    var mC = R.msC, periode = !mC.length ? 'aucun mois complet' : mC.length === 12 ? 'année complète' : monthLabel(mC[0]).split(' ')[0] + ' → ' + monthLabel(mC[mC.length-1]).split(' ')[0];
    var p = typeof pfAnnee === 'function' ? pfAnnee(y) : null;
    var src = p ? (p.statut === 'brouillon' ? 'portefeuille ' + y + ' en brouillon' : 'portefeuille ' + y + ' validé') : 'commercial actuel de chaque client';

    var th = function(k, lib, num){
      var on = S.tri === k;
      return '<th' + (num ? ' class="num"' : '') + ' style="cursor:pointer;white-space:nowrap" onclick="pflTri(\'' + k + '\')">' + lib + (on ? (S.sens < 0 ? ' ▾' : ' ▴') : '') + '</th>';
    };
    var h = '<div class="card" style="background:linear-gradient(135deg,var(--panel),var(--panel2))">' +
      '<div class="card-h" style="flex-wrap:wrap;gap:10px"><div><div class="eyebrow">Données · exercice ' + y + ' · ' + esc(src) + '</div>' +
      '<h2 style="font-size:25px;margin:2px 0 6px">Portefeuille de ' + esc(nom) + '</h2></div>' +
      '<div class="btnrow">' + ps.map(function(c){ return '<button class="btn ' + (c.id === S.com ? '' : 'ghost') + ' sm" onclick="pflCom(\'' + c.id + '\')">' + esc(c.nom) + '</button>'; }).join('') + '</div></div>' +
      '<div class="grid g4" style="margin-top:10px">' +
        '<div class="kpi"><div class="lab">Clients</div><div class="val">' + T.n + '</div><div class="sub">' + T.act + ' avec du CA en ' + y + '</div></div>' +
        '<div class="kpi"><div class="lab">CA ' + y + ' · ' + periode + '</div><div class="val">' + eur(T.caN) + '</div><div class="sub">à date (tous chiffres) : ' + eur(T.caNtot) + '</div></div>' +
        '<div class="kpi"><div class="lab">CA ' + yP + ' · ' + periode + '</div><div class="val">' + eur(T.caP) + '</div><div class="sub">' + evoTag(evo(T.caN, T.caP)) + ' · ' + yP + ' complet : ' + eur(T.caPtot) + '</div></div>' +
        '<div class="kpi ok"><div class="lab">Marge ' + y + '</div><div class="val">' + eur(T.mg) + '</div><div class="sub">à date · taux ' + (T.caNtot ? pct(T.mg / T.caNtot * 100) : '—') + '</div></div>' +
      '</div>' +
      '<p class="hint" style="margin-top:10px">Comparaison ' + y + ' / ' + yP + ' sur les mois complets (' + periode + ') : mois passés, import compta définitif (un import partiel n\'est pas comparé). ' + yP + ' à portefeuille égal (ce que ces clients ont acheté en ' + yP + ', quel que soit le commercial de l\'époque' + (hist() ? ', fiches + historique compta' : '') + '). Consultation seule : rien n\'est modifié ici.</p></div>';

    h += '<div class="card"><div class="card-h" style="flex-wrap:wrap;gap:10px"><h3>' + l.length + (l.length !== tous.length ? ' sur ' + tous.length : '') + ' client' + (l.length > 1 ? 's' : '') + '</h3>' +
      '<div class="btnrow"><button class="btn ghost sm" onclick="pflExcel()">⬇ Excel</button><button class="btn sm" onclick="pflPdf()">⬇ PDF</button></div></div>' +
      '<div class="btnrow" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">' +
        '<input id="pflQ" placeholder="Rechercher un client ou un code…" value="' + esc(S.q) + '" style="max-width:280px" oninput="pflRecherche(this.value)">' +
        '<button class="btn ' + (S.filtre ? 'ghost' : '') + ' sm" onclick="pflFiltre(\'\')">Tous (' + tous.length + ')</button>' +
        Object.keys(REP).map(function(k){ return '<button class="btn ' + (S.filtre === k ? '' : 'ghost') + ' sm" onclick="pflFiltre(\'' + k + '\')">' + REP[k].lib + ' (' + cnt[k] + ')</button>'; }).join('') +
      '</div>' +
      '<div class="tw"><table><thead><tr>' +
        th('nom', 'Client') + th('code', 'Code') + th('ouv', 'Ouverture') +
        th('ca', 'CA ' + y + '<div class="hint" style="font-weight:400">' + periode + '</div>', true) + th('caP', 'CA ' + yP + '<div class="hint" style="font-weight:400">' + periode + '</div>', true) + th('evo', 'Évol.', true) +
        th('mg', 'Marge', true) + th('tx', 'Taux', true) + th('der', 'Dern. commande') + th('dv', 'Dern. visite') + th('rep', 'Repères') +
      '</tr></thead><tbody id="pflBody">' + corps(l, y, yP) + '</tbody>' +
      '<tfoot style="border-top:2px solid var(--line2)"><tr><td style="font-weight:700">Total' + (l.length !== tous.length ? ' (filtre)' : '') + '</td><td></td><td></td>' +
        '<td class="num mono" style="font-weight:700">' + eur(sum(l.map(function(x){ return x.caN; }))) + '</td>' +
        '<td class="num mono">' + eur(sum(l.map(function(x){ return x.caP; }))) + '</td>' +
        '<td class="num">' + evoTag(evo(sum(l.map(function(x){ return x.caN; })), sum(l.map(function(x){ return x.caP; })))) + '</td>' +
        '<td class="num mono">' + eur(sum(l.map(function(x){ return x.mg; }))) + '</td><td></td><td></td><td></td><td></td></tr></tfoot>' +
      '</table></div>' +
      '<p class="hint" style="margin-top:8px"><strong>Repères</strong> — Nouveau : nouveau compte sur ' + y + ' (règle de l\'appli). Actif constant : au moins ' + eur(seuilActif()) + ' chaque mois complet depuis sa 1re commande de l\'année. En perte : CA ' + y + ' inférieur de plus de 20 % à ' + yP + ' même période. Perdu : a acheté en ' + yP + ', rien en ' + y + '. Inactif : rien sur les 3 derniers mois complets. Marge et taux : sur le CA à date. Transféré : changé de portefeuille en cours d\'année. Taux en italique : taux de repli (pas de marge connue pour ce client). Cliquez sur un client pour ouvrir sa fiche.</p></div>';
    return h;
  };
  function corps(l, y, yP){
    if(!l.length) return '<tr><td colspan="11" class="hint">Aucun client.</td></tr>';
    return l.map(function(x){
      var t = x.rep.map(function(k){
        var r = REP[k], titre = '';
        if(k === 'transfere' && x.trf) titre = ' title="' + esc('Transféré en ' + monthLabel(x.trf.mois) + ' : ' + whoName(x.trf.de) + ' → ' + whoName(x.trf.vers)) + '"';
        return '<span class="tag ' + r.cls + '"' + titre + '>' + r.lib + '</span>';
      }).join(' ');
      return '<tr style="cursor:pointer" onclick="clientModal(\'' + x.c.id + '\')">' +
        '<td><strong>' + esc(x.c.nom) + '</strong>' + (x.nbFiches > 1 ? ' <span class="hint">(' + x.nbFiches + ' fiches)</span>' : '') + '</td>' +
        '<td class="mono">' + esc(x.codes.join(', ') || '—') + '</td>' +
        '<td class="mono">' + (x.ouv ? fmtDate(x.ouv) : '—') + '</td>' +
        '<td class="num mono" style="font-weight:600">' + eur(x.caN) + (Math.abs(x.caNtot - x.caN) >= 1 ? '<div class="hint">à date : ' + eur(x.caNtot) + '</div>' : '') + '</td>' +
        '<td class="num mono" style="color:var(--ink3)">' + eur(x.caP) + (x.caPtot !== x.caP ? '<div class="hint">' + yP + ' : ' + eur(x.caPtot) + '</div>' : '') + '</td>' +
        '<td class="num">' + (x.evo === null ? (x.caN > 0 ? '<span class="tag info">nouveau CA</span>' : '—') : evoTag(x.evo)) + '</td>' +
        '<td class="num mono">' + (x.caNtot ? eur(x.mg) : '—') + '</td>' +
        '<td class="num mono"' + (x.repli ? ' style="font-style:italic;color:var(--ink3)" title="Taux de repli"' : '') + '>' + (x.tx === null ? '—' : pct(x.tx)) + '</td>' +
        '<td>' + fmtMois(x.der) + '</td>' +
        '<td>' + (x.dv ? fmtDate(x.dv) : '—') + '</td>' +
        '<td>' + t + '</td></tr>';
    }).join('');
  }

  /* ---------- Actions ---------- */
  window.pflCom = function(id){ S.com = id; S.filtre = ''; render(); };
  window.pflTri = function(k){ if(S.tri === k) S.sens = -S.sens; else { S.tri = k; S.sens = (k === 'nom' || k === 'code') ? 1 : -1; } render(); };
  window.pflFiltre = function(k){ S.filtre = k; render(); };
  var tRech = null;
  window.pflRecherche = function(v){
    S.q = v;
    clearTimeout(tRech);
    tRech = setTimeout(function(){
      var R = lignes(S.com, YEAR), b = document.getElementById('pflBody');
      if(b){ b.innerHTML = corps(trier(filtrer(R.l)), R.y, R.yP); }
    }, 200);
  };

  function donneesExport(){
    var R = lignes(S.com, YEAR), l = trier(filtrer(R.l));
    return {R: R, l: l, nom: whoName(S.com)};
  }
  window.pflExcel = function(){
    if(typeof XLSX === 'undefined'){ toast('Export Excel indisponible', 'bad'); return; }
    var d = donneesExport(), y = d.R.y, yP = d.R.yP;
    var rows = d.l.map(function(x){
      var o = {};
      o['Client'] = x.c.nom; o['Code'] = x.codes.join(', '); o['Ouverture'] = x.ouv ? fmtDate(x.ouv) : '';
      o['CA ' + y + ' mois complets'] = Math.round(x.caN); o['CA ' + y + ' à date'] = Math.round(x.caNtot); o['CA ' + yP + ' même période'] = Math.round(x.caP); o['CA ' + yP + ' complet'] = Math.round(x.caPtot);
      o['Évolution %'] = x.evo === null ? '' : Math.round(x.evo * 10) / 10;
      o['Marge ' + y] = Math.round(x.mg); o['Taux de marge %'] = x.tx === null ? '' : Math.round(x.tx * 10) / 10;
      o['Taux de repli'] = x.repli ? 'oui' : '';
      o['Dernière commande'] = x.der ? monthLabel(x.der) : ''; o['Dernière visite'] = x.dv ? fmtDate(x.dv) : '';
      o['Repères'] = x.rep.map(function(k){ return REP[k].lib; }).join(', ');
      return o;
    });
    var ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, ('Portefeuille ' + y).slice(0, 31));
    XLSX.writeFile(wb, 'Portefeuille-' + y + '-' + clean(d.nom).replace(/[^A-Za-z0-9]+/g, '-') + '.xlsx');
  };
  window.pflPdf = function(){
    if(!window.jspdf){ toast('Export PDF indisponible', 'bad'); return; }
    var d = donneesExport(), y = d.R.y, yP = d.R.yP;
    var T_ = function(s){ return clean(String(s == null ? '' : s).replace(/€/g, 'EUR').replace(/[’]/g, "'").replace(/→/g, '->').replace(/−/g, '-').replace(/«|»/g, '"')); };
    var pE = function(n){ var v = Math.round(Number(n) || 0); return (v < 0 ? '-' : '') + Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' EUR'; };
    var pP = function(n){ return n === null ? '-' : (n >= 0 ? '+' : '') + (Math.round(n * 10) / 10).toString().replace('.', ',') + ' %'; };
    var jsPDF = window.jspdf.jsPDF, doc = new jsPDF();
    pdfHead(doc, T_('Portefeuille ' + y + ' - ' + d.nom), T_('edite le ' + fdate(todayISO())));
    var tN = sum(d.l.map(function(x){ return x.caN; })), tP = sum(d.l.map(function(x){ return x.caP; })), tM = sum(d.l.map(function(x){ return x.mg; }));
    doc.setFontSize(10); doc.setTextColor(30, 40, 60);
    doc.text(T_(d.l.length + ' clients' + (S.filtre ? ' (filtre : ' + REP[S.filtre].lib + ')' : '') + '  |  CA ' + y + ' : ' + pE(tN) + '  |  ' + yP + ' meme periode : ' + pE(tP) + ' (' + pP(tP ? (tN / tP - 1) * 100 : null) + ')  |  Marge : ' + pE(tM)), 14, 40);
    doc.autoTable(Object.assign({startY: 45,
      head: [[T_('Client'), 'Code', 'CA ' + y, 'CA ' + yP, T_('Evol.'), 'Marge', 'Taux', T_('Dern. cde'), T_('Reperes')]],
      body: d.l.map(function(x){ return [T_(x.c.nom), T_(x.codes.join(', ')), pE(x.caN), pE(x.caP), pP(x.evo), x.caN ? pE(x.mg) : '-', x.tx === null ? '-' : pP(x.tx).replace('+', ''),
        x.der ? T_(monthLabel(x.der)) : '-', T_(x.rep.map(function(k){ return REP[k].lib; }).join(', '))]; }),
      columnStyles: {2:{halign:'right'}, 3:{halign:'right'}, 4:{halign:'right'}, 5:{halign:'right'}, 6:{halign:'right'}}
    }, TBL, {styles: {fontSize: 7, cellPadding: 1.6}, headStyles: Object.assign({}, TBL.headStyles, {fontSize: 7.5})}));
    doc.save('Portefeuille-' + y + '-' + T_(d.nom).replace(/[^A-Za-z0-9]+/g, '-') + '.pdf');
  };

  window.PFL = {lignes: lignes};
})();
