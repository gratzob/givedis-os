/* =====================================================================
   GIVEDIS OS — Simulateur de primes (Performance › Simulateur)
   Teste un jeu de règles sur les VRAIS chiffres d'un exercice, sans rien
   activer ni modifier : porte de l'objectif CA, critères mensuels, prime
   clients actifs, prime marge, prime fidélité. Donne le coût par
   commercial et par mois, le compare aux règles actuelles, et s'exporte
   en PDF pour le présenter à la direction.
   Le calcul échange un instant les règles en mémoire puis les rétablit
   (aucun enregistrement). Le brouillon du scénario est gardé dans ce
   navigateur (localStorage). Masqué en lecture seule.
   ===================================================================== */
(function(){
  'use strict';
  if(typeof NAV === 'undefined' || typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('simulateur.js : GIVEDIS OS introuvable'); return; }
  if(window.GOS_RO) return;

  var tabs = NAV.performance.tabs;
  if(!tabs.some(function(t){ return t.id === 'simulateur'; })){
    var iR = tabs.findIndex(function(t){ return t.id === 'reglages'; });
    tabs.splice(iR >= 0 ? iR + 1 : tabs.length, 0, {id:'simulateur', label:'Simulateur'});
  }

  var nb = function(v){ return (v === '' || v === null || v === undefined || isNaN(+v)) ? null : +v; };
  var copie = function(x){ return JSON.parse(JSON.stringify(x == null ? null : x)); };
  var LSK = 'gos_simulation';

  /* ---------- Scénario ---------- */
  function depuisRegles(y){
    var yN = String(+y + 1), s = DB.settings || {};
    var pa = (s.primeActifs || {})[yN] || (s.primeActifs || {})[y] || {};
    var pf = (s.primeFidele || {})[yN] || (s.primeFidele || {})[y] || {};
    var pm = (s.primeMarge || {})[yN] || (s.primeMarge || {})[y] || {};
    var r = (pm.regle || {});
    return {
      y: String(y),
      gate: copie(DB.primes.gate || {actif:true, seuil:100}),
      prorata: !!DB.primes.proratisation,
      criteres: copie(DB.primes.criteres || []),
      actifs: {actif: true, coms: copie(pa.coms || {})},
      marge: {actif: true, pas: r.pas || 1, montant: r.montant || '', plafond: r.plafond || ''},
      fidele: {actif: true, minMois: pf.minMois || '', coms: copie(pf.coms || {})}
    };
  }
  function charger(){
    try{ var x = JSON.parse(localStorage.getItem(LSK) || 'null'); if(x && x.criteres) return x; }catch(e){}
    return depuisRegles(defautAnnee());
  }
  function garder(){ try{ localStorage.setItem(LSK, JSON.stringify(SIM)); }catch(e){} }
  function defautAnnee(){ var y = +todayISO().slice(0,4); return String(+todayISO().slice(5,7) >= 3 ? y : y - 1); }
  var SIM = charger();

  /* ---------- Mois retenus : clos et définitifs ---------- */
  function moisRetenus(com, y){
    var cm = curMonth();
    return monthsOfYear(y).filter(function(m){
      if(m >= cm) return false;
      var o = officiel(com, m);
      return !!o && etatOfficiel(o, m) === 'definitif';
    });
  }

  /* ---------- Calcul : règles du scénario échangées un instant en mémoire ---------- */
  function avecRegles(sim, fn){
    var bak = {primes: DB.primes, pa: DB.settings.primeActifs, pm: DB.settings.primeMarge, pf: DB.settings.primeFidele};
    var y = sim.y;
    try{
      DB.primes = Object.assign({}, DB.primes, {gate: sim.gate, criteres: sim.criteres, proratisation: sim.prorata});
      DB.settings.primeActifs = {}; DB.settings.primeActifs[y] = {actif: !!sim.actifs.actif, coms: sim.actifs.coms};
      DB.settings.primeMarge = {}; DB.settings.primeMarge[y] = {memePourTous: true, coms: {}, regle: {mode:'palier', pas: sim.marge.pas || 1, montant: sim.marge.actif ? sim.marge.montant : '', plafond: sim.marge.plafond, grille: []}};
      DB.settings.primeFidele = {}; DB.settings.primeFidele[y] = {actif: !!sim.fidele.actif, minMois: sim.fidele.minMois, coms: sim.fidele.coms};
      return fn();
    } finally {
      DB.primes = bak.primes; DB.settings.primeActifs = bak.pa; DB.settings.primeMarge = bak.pm; DB.settings.primeFidele = bak.pf;
      if(bak.pa === undefined) delete DB.settings.primeActifs;
      if(bak.pm === undefined) delete DB.settings.primeMarge;
      if(bak.pf === undefined) delete DB.settings.primeFidele;
    }
  }
  function mesurer(y, com){
    var ms = moisRetenus(com, y);
    var mens = ms.map(function(m){
      var p = (window.calcPrimeDirect || calcPrime)(com, m), act = 0;
      p.lignes.forEach(function(l){ if(l.id === '__actifs') act += l.montant_du; });
      return {m: m, total: p.total, criteres: p.total - act, actifs: act, porte: p.gateOk};
    });
    var fPM = window.primeMargeDirect || window.primeMarge, fPF = window.primeFideliteDirect || window.primeFideliteCalc;
    var pm = typeof fPM === 'function' ? (fPM(com, y) || 0) : 0;
    var pf = typeof fPF === 'function' ? (fPF(com, y).prime || 0) : 0;
    var crit = mens.reduce(function(s, x){ return s + x.criteres; }, 0), act = mens.reduce(function(s, x){ return s + x.actifs; }, 0);
    var ca = ms.reduce(function(s, m){ return s + stats(com, m).ca; }, 0), mg = ms.reduce(function(s, m){ return s + stats(com, m).marge; }, 0);
    return {com: com, ms: ms, mens: mens, criteres: crit, actifs: act, marge: pm, fidele: pf, total: crit + act + pm + pf,
      portes: mens.filter(function(x){ return x.porte; }).length, ca: ca, mg: mg};
  }
  function simuler(sim){
    var coms = AVEC_OBJ();
    var scen = avecRegles(sim, function(){ return coms.map(function(c){ return mesurer(sim.y, c.id); }); });
    var actu = coms.map(function(c){ return mesurer(sim.y, c.id); });
    return {coms: coms, scen: scen, actu: actu};
  }

  /* ---------- Lecture du formulaire ---------- */
  function lire(){
    var v = function(id){ var el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : null; };
    if(v('sm_y')) SIM.y = v('sm_y');
    SIM.gate = {actif: !!v('sm_g_on'), seuil: nb(v('sm_g_s')) || 0, type: 'ca', label: (DB.primes.gate || {}).label || 'Palier d\'ouverture'};
    SIM.prorata = !!v('sm_pr');
    SIM.criteres.forEach(function(c, i){
      if(document.getElementById('sm_c_on_' + i)){ c.actif = !!v('sm_c_on_' + i); c.montant = nb(v('sm_c_m_' + i)) || 0; if(c.cibleSource === 'fixe' || !c.cibleSource) c.cible = nb(v('sm_c_c_' + i)) || 0; }
    });
    SIM.actifs.actif = !!v('sm_a_on'); SIM.fidele.actif = !!v('sm_f_on'); SIM.marge.actif = !!v('sm_m_on');
    SIM.marge.pas = v('sm_m_pas') || 1; SIM.marge.montant = v('sm_m_mt') || ''; SIM.marge.plafond = v('sm_m_pl') || '';
    SIM.fidele.minMois = v('sm_f_min') || '';
    AVEC_OBJ().forEach(function(c){
      SIM.actifs.coms[c.id] = {cible: v('sm_a_c_' + c.id) || '', montant: v('sm_a_m_' + c.id) || ''};
      SIM.fidele.coms[c.id] = {cible: v('sm_f_c_' + c.id) || '', montant: v('sm_f_m_' + c.id) || ''};
    });
  }
  window.smCalculer = function(){ lire(); garder(); render(); };
  window.smRepartir = function(){ if(!confirm('Repartir des règles actuellement enregistrées ? Le brouillon du simulateur sera remplacé.')) return; SIM = depuisRegles(SIM.y || defautAnnee()); garder(); render(); };
  window.smAnnee = function(y){ lire(); SIM.y = y; garder(); render(); };

  /* ---------- Vue ---------- */
  function champ(id, val, ph, w){ return '<input type="number" id="' + id + '" value="' + esc(val == null ? '' : val) + '" placeholder="' + (ph || '') + '" style="' + (w ? 'width:' + w + ';' : '') + 'text-align:right;padding:6px 8px">'; }
  function coche(id, on){ return '<input type="checkbox" id="' + id + '" style="width:auto"' + (on ? ' checked' : '') + '>'; }

  VIEWS['performance:simulateur'] = function(){
    var coms = AVEC_OBJ();
    if(!coms.length) return noteSuiviSeul();
    var y = SIM.y, R;
    try{ R = simuler(SIM); }catch(e){ console.warn('simulateur', e); return '<div class="card"><div class="note warn">Calcul impossible : ' + esc(e.message) + '</div></div>'; }
    var tot = function(L, k){ return L.reduce(function(s, x){ return s + x[k]; }, 0); };
    var T = tot(R.scen, 'total'), TA = tot(R.actu, 'total'), CA = tot(R.scen, 'ca'), MG = tot(R.scen, 'mg');
    var ans = exercices().filter(function(a){ return a <= todayISO().slice(0,4); }).slice(0, 4);
    var nbMois = R.scen.length ? Math.max.apply(null, R.scen.map(function(x){ return x.ms.length; })) : 0;

    var synth = '<div class="grid g4" style="margin-bottom:14px">'
      + '<div class="kpi ok"><div class="lab">Coût du scénario</div><div class="val">' + eur(T) + '</div><div class="sub">' + y + ' · ' + nbMois + ' mois clos</div></div>'
      + '<div class="kpi"><div class="lab">Règles actuelles</div><div class="val">' + eur(TA) + '</div><div class="sub">écart ' + (T - TA >= 0 ? '+' : '') + eur(T - TA) + '</div></div>'
      + '<div class="kpi info"><div class="lab">Part du CA</div><div class="val">' + pct(CA ? T / CA * 100 : 0) + '</div><div class="sub">CA ' + eur(CA) + '</div></div>'
      + '<div class="kpi info"><div class="lab">Part de la marge</div><div class="val">' + pct(MG ? T / MG * 100 : 0) + '</div><div class="sub">marge ' + eur(MG) + '</div></div></div>';

    var tableau = '<div class="tw"><table><thead><tr><th>Commercial</th><th class="num">Critères mensuels</th><th class="num">Clients actifs</th><th class="num">Prime marge</th><th class="num">Fidélité</th><th class="num">Total scénario</th><th class="num">Règles actuelles</th><th class="num">Mois porte CA franchie</th></tr></thead><tbody>'
      + R.scen.map(function(x, i){
          var a = R.actu[i];
          return '<tr><td><strong>' + esc(whoName(x.com)) + '</strong></td><td class="num mono">' + eur(x.criteres) + '</td><td class="num mono">' + eur(x.actifs) + '</td><td class="num mono">' + eur(x.marge) + '</td><td class="num mono">' + eur(x.fidele) + '</td>'
            + '<td class="num mono" style="color:var(--acc2);font-weight:700">' + eur(x.total) + '</td><td class="num mono" style="color:var(--ink3)">' + eur(a.total) + '</td><td class="num mono">' + x.portes + ' / ' + x.ms.length + '</td></tr>';
        }).join('')
      + '</tbody><tfoot><tr style="border-top:2px solid var(--line2)"><td style="font-weight:600">Équipe</td><td class="num mono">' + eur(tot(R.scen, 'criteres')) + '</td><td class="num mono">' + eur(tot(R.scen, 'actifs')) + '</td><td class="num mono">' + eur(tot(R.scen, 'marge')) + '</td><td class="num mono">' + eur(tot(R.scen, 'fidele')) + '</td>'
      + '<td class="num mono" style="color:var(--acc2);font-weight:700">' + eur(T) + '</td><td class="num mono" style="color:var(--ink3)">' + eur(TA) + '</td><td></td></tr></tfoot></table></div>';

    var ms = monthsOfYear(y);
    var parMois = '<div class="tw" style="margin-top:12px"><table><thead><tr><th>Mois</th>' + R.scen.map(function(x){ return '<th class="num">' + esc(whoName(x.com)) + '</th>'; }).join('') + '<th class="num">Équipe</th></tr></thead><tbody>'
      + ms.map(function(m){
          var cells = R.scen.map(function(x){ var e = x.mens.find(function(z){ return z.m === m; }); return e ? e : null; });
          if(cells.every(function(c){ return !c; })) return '';
          return '<tr><td><strong>' + monthLabel(m) + '</strong></td>' + cells.map(function(c){ return '<td class="num mono"' + (c && !c.porte ? ' style="color:var(--ink3)" title="porte CA non franchie"' : '') + '>' + (c ? eur(c.total) : '—') + '</td>'; }).join('')
            + '<td class="num mono" style="font-weight:600">' + eur(cells.reduce(function(s, c){ return s + (c ? c.total : 0); }, 0)) + '</td></tr>';
        }).join('') + '</tbody></table></div><p class="hint" style="margin-top:6px">Primes mensuelles seulement (critères + clients actifs). En gris : porte CA non franchie, rien n\'est dû. Les primes annuelles (marge, fidélité) sont calculées comme si l\'année s\'arrêtait au dernier mois clos.</p>';

    var crit = '<div class="tw"><table><thead><tr><th></th><th>Critère mensuel</th><th class="num">Cible</th><th class="num">Montant (€)</th></tr></thead><tbody>'
      + SIM.criteres.map(function(c, i){
          var auto = c.cibleSource && c.cibleSource !== 'fixe';
          return '<tr><td>' + coche('sm_c_on_' + i, c.actif !== false) + '</td><td>' + esc(c.label) + '</td>'
            + '<td class="num">' + (auto ? '<span class="hint">objectif du mois</span>' : champ('sm_c_c_' + i, c.cible, '', '90px')) + '</td><td class="num">' + champ('sm_c_m_' + i, c.montant, '', '90px') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    var parCom = function(pre, o, lab){
      return coms.map(function(c){ var x = o.coms[c.id] || {};
        return '<div><label class="f">' + esc(c.nom) + ' — ' + lab + '</label>' + champ('sm_' + pre + '_c_' + c.id, x.cible, 'cible') + '</div><div><label class="f">' + esc(c.nom) + ' — montant (€)</label>' + champ('sm_' + pre + '_m_' + c.id, x.montant, '€') + '</div>';
      }).join('');
    };

    return '<div class="card"><div class="card-h"><div><div class="eyebrow">Sans rien activer</div><h3>Simulateur de primes</h3></div>'
      + '<div class="btnrow"><select style="width:auto" onchange="smAnnee(this.value)">' + ans.map(function(a){ return '<option value="' + a + '"' + (a === y ? ' selected' : '') + '>Chiffres ' + a + '</option>'; }).join('') + '</select>'
      + '<button class="btn sm" onclick="smPdf()">PDF pour la direction</button></div></div>'
      + '<p class="hint" style="margin-bottom:12px">Réglez un jeu de règles ci-dessous, puis « Calculer » : l\'appli calcule ce qu\'il aurait coûté sur les vrais chiffres ' + y + ' (mois clos et définitifs), sans toucher aux règles en vigueur ni aux primes. Le brouillon reste sur cet appareil.</p>'
      + synth + tableau + parMois + '</div>'
      + '<div class="card"><div class="card-h"><h3>Règles du scénario</h3><div class="btnrow"><button class="btn ghost sm" onclick="smRepartir()">Repartir des règles actuelles</button><button class="btn" onclick="smCalculer()">Calculer</button></div></div>'
      + '<div class="grid g3" style="align-items:end;margin-bottom:12px">'
      +   '<div><label class="f">Porte : objectif CA à atteindre (%)</label><div style="display:flex;gap:8px;align-items:center">' + coche('sm_g_on', SIM.gate && SIM.gate.actif) + champ('sm_g_s', SIM.gate && SIM.gate.seuil, '100') + '</div></div>'
      +   '<div><label class="f">Proratisation des critères « auto »</label>' + coche('sm_pr', SIM.prorata) + '</div><div></div></div>'
      + crit
      + '<h4 style="margin:16px 0 8px">' + coche('sm_a_on', SIM.actifs.actif) + ' Prime clients actifs (mensuelle, tout ou rien)</h4><div class="grid g4">' + parCom('a', SIM.actifs, 'clients actifs / mois') + '</div>'
      + '<h4 style="margin:16px 0 8px">' + coche('sm_m_on', SIM.marge.actif) + ' Prime marge (annuelle, par palier de points gagnés sur N-1)</h4><div class="grid g4">'
      +   '<div><label class="f">Taille d\'un palier (points)</label>' + champ('sm_m_pas', SIM.marge.pas, '1') + '</div><div><label class="f">Montant par palier (€)</label>' + champ('sm_m_mt', SIM.marge.montant, '€') + '</div><div><label class="f">Plafond (€)</label>' + champ('sm_m_pl', SIM.marge.plafond, 'aucun') + '</div></div>'
      + '<h4 style="margin:16px 0 8px">' + coche('sm_f_on', SIM.fidele.actif) + ' Prime fidélité (annuelle, tout ou rien)</h4><div class="grid g4">' + parCom('f', SIM.fidele, 'clients fidélisés visés')
      +   '<div><label class="f">Mois minimum</label>' + champ('sm_f_min', SIM.fidele.minMois, 'aucun') + '</div></div>'
      + '<div class="btnrow" style="margin-top:14px"><button class="btn" onclick="smCalculer()">Calculer</button></div>'
      + '</div>';
  };

  /* ---------- PDF ---------- */
  window.smPdf = function(){
    if(!window.jspdf){ toast('PDF indisponible', 'bad'); return; }
    var R = simuler(SIM), y = SIM.y;
    var E = function(v){ return Math.round(v).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' EUR'; };
    var doc = new window.jspdf.jsPDF();
    pdfHead(doc, 'Simulation des primes — chiffres ' + y, 'Edite le ' + fdate(todayISO()) + ' — simulation, aucune regle activee');
    var T = R.scen.reduce(function(s, x){ return s + x.total; }, 0), TA = R.actu.reduce(function(s, x){ return s + x.total; }, 0);
    var CA = R.scen.reduce(function(s, x){ return s + x.ca; }, 0), MG = R.scen.reduce(function(s, x){ return s + x.mg; }, 0);
    doc.autoTable(Object.assign({startY: 40, head: [['Commercial', 'Criteres mensuels', 'Clients actifs', 'Prime marge', 'Fidelite', 'Total scenario', 'Regles actuelles']],
      body: R.scen.map(function(x, i){ return [clean(whoName(x.com)), E(x.criteres), E(x.actifs), E(x.marge), E(x.fidele), E(x.total), E(R.actu[i].total)]; }),
      foot: [['Equipe', '', '', '', '', E(T), E(TA)]], footStyles: {fillColor: [77,155,255], textColor: [4,16,31], fontStyle: 'bold'}}, TBL));
    var yy = doc.lastAutoTable.finalY + 8;
    doc.setFontSize(9); doc.setTextColor(60,70,90);
    doc.text(clean('Cout du scenario : ' + E(T) + ' soit ' + (CA ? (T / CA * 100).toFixed(2) : '0') + ' % du CA et ' + (MG ? (T / MG * 100).toFixed(1) : '0') + ' % de la marge (' + R.scen[0].ms.length + ' mois clos).'), 14, yy);
    yy += 10;
    doc.setFontSize(11); doc.setFont(undefined, 'bold'); doc.setTextColor(20,25,45); doc.text('Regles simulees', 14, yy); doc.setFont(undefined, 'normal');
    var lignes = [];
    lignes.push(['Porte objectif CA', SIM.gate && SIM.gate.actif ? (SIM.gate.seuil + ' % de l\'objectif (mois, et annuel pour les primes de fin d\'annee)') : 'desactivee']);
    SIM.criteres.filter(function(c){ return c.actif !== false; }).forEach(function(c){ lignes.push([clean(c.label), (c.cibleSource && c.cibleSource !== 'fixe' ? 'cible : objectif du mois' : 'cible ' + c.cible) + ' — ' + E(+c.montant || 0)]); });
    var pc = function(o){ return AVEC_OBJ().map(function(c){ var x = o.coms[c.id] || {}; return clean(c.nom) + ' : ' + (x.cible || '?') + ' -> ' + (x.montant ? E(+x.montant) : '?'); }).join(' ; '); };
    if(SIM.actifs.actif) lignes.push(['Clients actifs (mensuelle)', pc(SIM.actifs)]);
    if(SIM.marge.actif) lignes.push(['Prime marge (annuelle)', (SIM.marge.montant ? E(+SIM.marge.montant) : '?') + ' par palier de ' + SIM.marge.pas + ' pt' + (SIM.marge.plafond ? ', plafond ' + E(+SIM.marge.plafond) : '')]);
    if(SIM.fidele.actif) lignes.push(['Clients fidelises (annuelle)', pc(SIM.fidele) + (SIM.fidele.minMois ? ' ; minimum ' + SIM.fidele.minMois + ' mois' : '')]);
    doc.autoTable(Object.assign({startY: yy + 4, head: [['Regle', 'Parametres']], body: lignes.map(function(l){ return [clean(l[0]), clean(l[1])]; })}, TBL));
    doc.save('givedis-simulation-primes-' + y + '.pdf');
    toast('PDF de simulation généré', 'ok');
  };
})();
