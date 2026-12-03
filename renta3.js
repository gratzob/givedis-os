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
