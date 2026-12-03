/* =====================================================================
   GIVEDIS OS - Clôture des primes et état des primes à verser (compta)
   ---------------------------------------------------------------------
   • Clôturer un mois fige ses primes (tous critères, clients actifs
     compris) : calcPrime renvoie ensuite le résultat figé, même si une
     règle ou un chiffre change. « Rouvrir » le remet en calcul.
   • Clôturer un exercice (après décembre) fige les primes annuelles :
     prime marge et prime fidélité.
   • État des primes à verser (PDF compta) : mensuel pour un mois clôturé,
     annuel pour un exercice clôturé ; une page par commercial, détail,
     total brut, visas.
   Stockage : DB.settings.clotures[AAAA-MM | AAAA] (+ updatedAt, synchro
   Drive « la plus récente gagne »). Onglet Primes : bandeau d'actions.
   ===================================================================== */
(function(){
  'use strict';
  /* Texte PDF : tirets longs et symbole euro convertis avant le nettoyage des accents. */
  var c2 = function(t){ return clean(String(t == null ? '' : t).replace(/[\u2014\u2013]/g, '-').replace(/\u20ac/g, 'EUR')); };
  if(typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('cloture.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;

  function store(){ DB.settings = DB.settings || {}; DB.settings.clotures = DB.settings.clotures || {}; return DB.settings.clotures; }
  function cl(k){ var c = ((DB.settings || {}).clotures || {})[k]; return c && !c.rouvert ? c : null; }
  window.clotureDe = cl;
  var copie = function(x){ return JSON.parse(JSON.stringify(x)); };

  /* ---------- Primes figées ---------- */
  var calcOrig = window.calcPrime;
  window.calcPrime = function(com, mk){
    var c = cl(mk);
    if(c && c.primes && c.primes[com]){
      var f = copie(c.primes[com]), st = stats(com, mk);
      f.st = Object.assign({}, st, f.st || {});
      f.cloture = c.le;
      return f;
    }
    return calcOrig.apply(this, arguments);
  };
  function figer(com, mk){
    var p = calcOrig(com, mk);
    return {total: p.total, potentiel: p.potentiel, gateOk: p.gateOk, gateVal: p.gateVal, gateSeuil: p.gateSeuil, gateActif: p.gateActif, suiviSeul: !!p.suiviSeul,
      obj: p.obj, st: {ca: p.st.ca, marge: p.st.marge, txmarge: p.st.txmarge, visites: p.st.visites, nouveaux: p.st.nouveaux, source: p.st.source},
      lignes: (p.lignes || []).map(function(l){ return {id: l.id, label: l.label, type: l.type, mode: l.mode, actif: l.actif, param: l.param, valeur: l.valeur, cible: l.cible, taux: l.taux, montant: l.montant, montant_du: l.montant_du, brut: l.brut, sansObjectif: l.sansObjectif, auto: l.auto}; })};
  }
  function annuelles(com, y){
    var pm = typeof window.primeMarge === 'function' ? window.primeMarge(com, y) : null;
    var pf = typeof window.primeFideliteCalc === 'function' ? window.primeFideliteCalc(com, y) : null;
    var porte = typeof porteAnnuelle === 'function' ? porteAnnuelle(com, y) : null;
    return {marge: pm || 0, fidele: pf ? (pf.prime || 0) : 0, fideleDetail: pf ? {compte: pf.compte, cible: pf.cible, actif: pf.actif} : null, porte: porte};
  }
  /* Primes annuelles figées si l'exercice est clôturé. */
  var pmOrig = window.primeMarge, pfOrig = window.primeFideliteCalc;
  if(typeof pmOrig === 'function') window.primeMarge = function(id, y){ var c = cl(String(y || YEAR)); return c && c.annuel && c.annuel[id] ? c.annuel[id].marge : pmOrig.apply(this, arguments); };
  if(typeof pfOrig === 'function') window.primeFideliteCalc = function(com, y){
    var r = pfOrig.apply(this, arguments), c = cl(String(y));
    if(c && c.annuel && c.annuel[com]) r = Object.assign({}, r, {prime: c.annuel[com].fidele, fige: true});
    return r;
  };

  function appareil(){ try{ return localStorage.getItem('gos_appareil') || ''; }catch(e){ return ''; } }
  window.clotMois = function(mk){
    var nonDef = AVEC_OBJ().filter(function(c){ var o = officiel(c.id, mk); return !o || etatOfficiel(o, mk) !== 'definitif'; });
    var msg = 'Clôturer ' + monthLabel(mk) + ' ? Les primes du mois seront figées telles qu\'affichées.';
    if(nonDef.length) msg += '\n\nAttention : chiffres compta pas définitifs pour ' + nonDef.map(function(c){ return c.nom; }).join(', ') + '. Les primes reposeraient sur la saisie hebdo.';
    if(!confirm(msg)) return;
    var p = {}; AVEC_OBJ().forEach(function(c){ p[c.id] = figer(c.id, mk); });
    store()[mk] = {le: new Date().toISOString(), app: appareil(), primes: p, updatedAt: new Date().toISOString()};
    save(); toast(monthLabel(mk) + ' clôturé : primes figées', 'ok'); render();
  };
  window.clotRouvrir = function(k){
    if(!confirm('Rouvrir ' + (k.length === 4 ? 'l\'exercice ' + k : monthLabel(k)) + ' ? Les primes seront recalculées avec les règles et chiffres actuels.')) return;
    store()[k] = {rouvert: true, le: new Date().toISOString(), updatedAt: new Date().toISOString()};
    save(); toast('Rouvert', 'ok'); render();
  };
  window.clotExercice = function(y){
    var ouverts = monthsOfYear(y).filter(function(m){ return !cl(m); });
    if(ouverts.length && !confirm(ouverts.length + ' mois de ' + y + ' ne sont pas clôturés (' + ouverts.map(monthLabel).join(', ') + '). Clôturer quand même les primes annuelles ?')) return;
    if(!confirm('Clôturer l\'exercice ' + y + ' ? La prime marge et la prime fidélité seront figées.')) return;
    var a = {}; AVEC_OBJ().forEach(function(c){ a[c.id] = annuelles(c.id, y); });
    store()[y] = {le: new Date().toISOString(), app: appareil(), annuel: a, updatedAt: new Date().toISOString()};
    save(); toast('Exercice ' + y + ' clôturé : primes annuelles figées', 'ok'); render();
  };

  /* ---------- PDF : état des primes à verser ---------- */
  var E = function(v){ return Math.round(v || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' EUR'; };
  function visas(doc, y){
    if(y > 240){ doc.addPage(); y = 24; }
    var w = 58, xs = [14, 76, 138], t = ['Responsable commercial', 'Direction', 'Comptabilite'];
    doc.setFontSize(8.5); doc.setTextColor(60,70,90);
    xs.forEach(function(x, i){ doc.setDrawColor(180,190,205); doc.rect(x, y, w, 28); doc.text(t[i], x + 3, y + 5); doc.text('Date et visa :', x + 3, y + 11); });
    return y + 34;
  }
  window.etatComptaMois = function(mk){
    var c = cl(mk); if(!c){ toast('Clôturez d\'abord ' + monthLabel(mk), 'bad'); return; }
    var doc = new window.jspdf.jsPDF(), coms = AVEC_OBJ();
    var sous = 'Mois cloture le ' + fdate(c.le.slice(0,10)) + ' - edite le ' + fdate(todayISO());
    pdfHead(doc, 'Etat des primes a verser - ' + monthLabel(mk), sous);
    var tot = 0, body = coms.map(function(co){ var p = calcPrime(co.id, mk); tot += p.total; return [c2(co.nom), p.gateActif ? (p.gateOk ? 'franchie (' + p.gateVal.toFixed(1) + ' %)' : 'non franchie (' + p.gateVal.toFixed(1) + ' %)') : 'sans porte', E(p.total)]; });
    doc.setFontSize(11); doc.setFont(undefined, 'bold'); doc.text('Synthese', 14, 42); doc.setFont(undefined, 'normal');
    doc.autoTable(Object.assign({startY: 46, head: [['Commercial', 'Porte objectif CA', 'Prime brute a verser']], body: body,
      foot: [['Total', '', E(tot)]], footStyles: {fillColor: [77,155,255], textColor: [4,16,31], fontStyle: 'bold'}}, TBL));
    var yy = doc.lastAutoTable.finalY + 6;
    doc.setFontSize(8.5); doc.setTextColor(90,100,120); doc.text('Montants bruts. Primes figees a la cloture du mois : elles ne changent plus.', 14, yy);
    visas(doc, yy + 6);
    coms.forEach(function(co){
      var p = calcPrime(co.id, mk);
      doc.addPage(); pdfHead(doc, 'Etat des primes a verser - ' + monthLabel(mk), c2(co.nom) + ' - ' + sous);
      doc.setFontSize(13); doc.setFont(undefined, 'bold'); doc.setTextColor(20,25,45); doc.text(c2(co.nom), 14, 44);
      doc.setFontSize(9); doc.setFont(undefined, 'normal'); doc.setTextColor(70,80,100);
      doc.text('CA du mois : ' + E(p.st.ca) + '  -  objectif : ' + E(p.obj ? p.obj.ca : 0) + (p.gateActif ? '  -  porte : ' + p.gateVal.toFixed(1) + ' % / ' + p.gateSeuil + ' % ' + (p.gateOk ? '(franchie)' : '(NON franchie : aucune prime due)') : ''), 14, 51);
      doc.autoTable(Object.assign({startY: 56, head: [['Critere', 'Realise', 'Cible', 'Resultat', 'Montant']],
        body: (p.lignes || []).map(function(l){ return [c2(l.label), c2(fmtCrit(l, l.valeur)), c2(fmtCrit(l, l.cible)), (l.taux || 0).toFixed(0) + ' %', E(l.montant_du)]; }),
        foot: [['', '', '', 'Total brut a verser', E(p.total)]], footStyles: {fillColor: [77,155,255], textColor: [4,16,31], fontStyle: 'bold'}}, TBL));
      visas(doc, doc.lastAutoTable.finalY + 10);
    });
    doc.save('givedis-etat-primes-' + mk + '.pdf'); toast('État des primes généré', 'ok');
  };
  window.etatComptaAnnee = function(y){
    var c = cl(y); if(!c){ toast('Clôturez d\'abord l\'exercice ' + y, 'bad'); return; }
    var doc = new window.jspdf.jsPDF(), coms = AVEC_OBJ(), ms = monthsOfYear(y);
    var sous = 'Exercice cloture le ' + fdate(c.le.slice(0,10)) + ' - edite le ' + fdate(todayISO());
    pdfHead(doc, 'Etat annuel des primes - ' + y, sous);
    var rows = coms.map(function(co){
      var mens = ms.reduce(function(s, m){ return s + calcPrime(co.id, m).total; }, 0), a = c.annuel[co.id] || {marge: 0, fidele: 0};
      return {co: co, mens: mens, marge: a.marge || 0, fidele: a.fidele || 0, porte: a.porte};
    });
    doc.setFontSize(11); doc.setFont(undefined, 'bold'); doc.text('Synthese ' + y, 14, 42); doc.setFont(undefined, 'normal');
    doc.autoTable(Object.assign({startY: 46, head: [['Commercial', 'Primes mensuelles (deja versees)', 'Prime marge', 'Prime fidelite', 'Primes annuelles a verser', 'Total annee']],
      body: rows.map(function(r){ return [c2(r.co.nom), E(r.mens), E(r.marge), E(r.fidele), E(r.marge + r.fidele), E(r.mens + r.marge + r.fidele)]; })}, TBL));
    var yy = doc.lastAutoTable.finalY + 6;
    var nonClos = ms.filter(function(m){ return !cl(m); });
    doc.setFontSize(8.5); doc.setTextColor(90,100,120);
    doc.text(c2('Montants bruts. ' + (nonClos.length ? 'Mois non clotures (montants recalcules) : ' + nonClos.map(monthLabel).join(', ') + '.' : 'Tous les mois sont clotures.')), 14, yy, {maxWidth: 182});
    visas(doc, yy + 10);
    rows.forEach(function(r){
      doc.addPage(); pdfHead(doc, 'Etat annuel des primes - ' + y, c2(r.co.nom) + ' - ' + sous);
      doc.setFontSize(13); doc.setFont(undefined, 'bold'); doc.setTextColor(20,25,45); doc.text(c2(r.co.nom), 14, 44); doc.setFont(undefined, 'normal');
      doc.autoTable(Object.assign({startY: 50, head: [['Mois', 'CA', 'Porte CA', 'Prime du mois', 'Statut']],
        body: ms.map(function(m){ var p = calcPrime(r.co.id, m); return [c2(monthLabel(m)), E(p.st.ca), p.gateActif ? (p.gateOk ? 'franchie' : 'non franchie') : '-', E(p.total), cl(m) ? 'cloture' : 'non cloture']; }),
        foot: [['Primes mensuelles', '', '', E(r.mens), '']], footStyles: {fillColor: [31,51,82], textColor: [255,255,255], fontStyle: 'bold'}}, TBL));
      var p0 = r.porte || {};
      doc.autoTable(Object.assign({startY: doc.lastAutoTable.finalY + 6, head: [['Prime de fin d\'annee', 'Montant brut']],
        body: [['Objectif CA annuel : ' + (p0.objCA ? (p0.val || 0).toFixed(1) + ' % (' + (p0.ok ? 'atteint' : 'NON atteint') + ')' : 'non saisi'), ''], ['Prime marge', E(r.marge)], ['Prime clients fidelises', E(r.fidele)]].map(function(l){ return [c2(l[0]), l[1]]; }),
        foot: [['Primes annuelles a verser', E(r.marge + r.fidele)]], footStyles: {fillColor: [77,155,255], textColor: [4,16,31], fontStyle: 'bold'}}, TBL));
      visas(doc, doc.lastAutoTable.finalY + 10);
    });
    doc.save('givedis-etat-primes-' + y + '.pdf'); toast('État annuel généré', 'ok');
  };

  /* ---------- Bandeau dans l'onglet Primes ---------- */
  var vueOrig = VIEWS['performance:primes'];
  if(typeof vueOrig === 'function'){
    VIEWS['performance:primes'] = function(){
      var h = vueOrig.apply(this, arguments);
      if(RO || !AVEC_OBJ().length) return h;
      var mk = (typeof PRIME_MOIS !== 'undefined' && PRIME_MOIS) || curMonth(), y = mk.slice(0,4), c = cl(mk), cy = cl(y);
      var passe = mk < curMonth(), finAn = (y + '-12') < curMonth();
      var b = '<div class="card" style="border-left:4px solid ' + (c ? 'var(--ok)' : 'var(--warn)') + ';display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px 16px">'
        + '<div style="flex:1;min-width:220px"><strong>' + monthLabel(mk) + ' : ' + (c ? 'clôturé le ' + fdate(c.le.slice(0,10)) + '</strong><div class="hint">Primes figées : elles ne bougent plus, même si une règle ou un chiffre change.</div>' : 'non clôturé</strong><div class="hint">' + (passe ? 'Primes recalculées en direct. Clôturez une fois les chiffres compta du mois importés.' : 'Mois en cours : la clôture sera possible une fois le mois terminé.') + '</div>') + '</div>'
        + (c ? '<button class="btn sm" onclick="etatComptaMois(\'' + mk + '\')">État des primes à verser (PDF)</button><button class="btn ghost sm" onclick="clotRouvrir(\'' + mk + '\')">Rouvrir</button>'
             : passe ? '<button class="btn sm" onclick="clotMois(\'' + mk + '\')">Clôturer ' + monthLabel(mk) + '</button>' : '')
        + '<span style="width:1px;height:28px;background:var(--line2)"></span>'
        + '<div class="hint">Exercice ' + y + ' : ' + (cy ? '<strong>clôturé</strong>' : 'primes annuelles ' + (finAn ? 'à clôturer' : 'en cours')) + '</div>'
        + (cy ? '<button class="btn sm" onclick="etatComptaAnnee(\'' + y + '\')">État annuel (PDF)</button><button class="btn ghost sm" onclick="clotRouvrir(\'' + y + '\')">Rouvrir</button>'
              : finAn ? '<button class="btn ghost sm" onclick="clotExercice(\'' + y + '\')">Clôturer l\'exercice ' + y + '</button>' : '')
        + '</div>';
      return b + h;
    };
  }
})();
/* =====================================================================
   GIVEDIS OS - Feuille d'objectifs annuelle à signer (PDF)
   Pilotage › Objectifs : un PDF par commercial (ou toute l'équipe) avec
   ses objectifs de l'exercice, la notice des primes en escalier (porte
   objectif CA → prime principale → primes secondaires, puis primes de fin
   d'année), des exemples chiffrés avec SES objectifs, les définitions et
   les signatures. Seules les primes activées et chiffrées sont décrites.
   Pas de calendrier de paiement. Lecture seule : n'enregistre rien.
   ===================================================================== */
(function(){
  'use strict';
  /* Texte PDF : tirets longs et symbole euro convertis avant le nettoyage des accents. */
  var c2 = function(t){ return clean(String(t == null ? '' : t).replace(/[\u2014\u2013]/g, '-').replace(/\u20ac/g, 'EUR')); };
  if(typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('feuille.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;
  var nb = function(v){ return (v === '' || v === null || v === undefined || isNaN(+v)) ? null : +v; };
  var E = function(v){ return Math.round(v || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' EUR'; };
  var P1 = function(v){ return (Math.round(v * 10) / 10).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' %'; };

  function refMarge(com, y){
    var pm = ((DB.settings || {}).primeMarge || {})[y] || {}, man = nb(((pm.coms || {})[com] || {}).ref);
    if(man !== null) return man;
    var yP = String(+y - 1), ca = 0, mg = 0;
    for(var i = 1; i <= 12; i++){ var s = statsN1(com, yP + '-' + String(i).padStart(2, '0')); ca += s.ca || 0; mg += s.marge || 0; }
    return ca ? mg / ca * 100 : null;
  }
  function caN1(com, y){ var yP = String(+y - 1), t = 0; for(var i = 1; i <= 12; i++) t += statsN1(com, yP + '-' + String(i).padStart(2, '0')).ca || 0; return t; }
  function nbClients(com, y){
    var histOk = !!(window.HIST && HIST.actif && HIST.actif());
    return DB.clients.filter(function(c){
      if(c.__hist) return false;
      if(histOk && HIST.estProprio){ try{ if(!HIST.estProprio(c, y)) return false; }catch(e){} }
      return (typeof commercialPrevu === 'function' ? commercialPrevu(c, y) : commercialDe(c, y)) === com;
    }).length;
  }
  function descCrit(c, obj){
    var mode = (c.mode && c.mode !== 'auto') ? c.mode : (DB.primes.proratisation ? 'prorata' : 'seuil');
    var cible = c.cibleSource === 'objectifCA' ? 'l\'objectif CA du mois' : c.cibleSource === 'objectifMarge' ? 'l\'objectif de marge du mois' : fmtCrit(c, +c.cible || 0);
    var extra = c.type === 'nvxseuil' && c.param ? ' (premiere commande d\'au moins ' + E(c.param) + ')' : '';
    return {txt: c.label + extra + ' : cible ' + cible + ' - ' + E(+c.montant || 0) + (mode === 'prorata' ? ' (au prorata de l\'atteinte, plafonne au montant)' : ' (tout ou rien)'), montant: +c.montant || 0};
  }

  function page(doc, com, y, premiere){
    var co = DB.commerciaux.find(function(x){ return x.id === com; }) || {nom: com};
    if(!premiere) doc.addPage();
    pdfHead(doc, 'Feuille d\'objectifs ' + y + ' - ' + co.nom, 'Edite le ' + fdate(todayISO()));
    var Y = 40, W = 182;
    var titre = function(t){ if(Y > 265){ doc.addPage(); Y = 20; } doc.setFontSize(11.5); doc.setFont(undefined, 'bold'); doc.setTextColor(20,25,45); doc.text(c2(t), 14, Y); Y += 6; doc.setFont(undefined, 'normal'); };
    var para = function(t, opt){
      opt = opt || {}; doc.setFontSize(opt.size || 9.2); doc.setTextColor.apply(doc, opt.col || [45,52,70]);
      var l = doc.splitTextToSize(c2(t), W - (opt.ind || 0));
      if(Y + l.length * 4.3 > 282){ doc.addPage(); Y = 20; }
      doc.text(l, 14 + (opt.ind || 0), Y); Y += l.length * 4.3 + (opt.after == null ? 2 : opt.after);
    };
    var puce = function(t){ para('- ' + t, {ind: 3}); };

    /* 1. Identité et portefeuille */
    var objA = +objAn(com, y).ca || 0, n1 = caN1(com, y), ref = refMarge(com, y);
    doc.autoTable(Object.assign({startY: Y, theme: 'plain', styles: {fontSize: 9.5, cellPadding: 1.6},
      body: [['Commercial', c2(co.nom)], ['Exercice', y], ['Portefeuille ' + y, nbClients(com, y) + ' clients'],
        ['CA ' + (+y - 1) + ' de ces clients', E(n1)], ['Objectif CA annuel ' + y, objA ? E(objA) + (n1 ? ' (' + (objA >= n1 ? '+' : '') + P1((objA / n1 - 1) * 100) + ' / ' + (+y - 1) + ')' : '') : 'non saisi']],
      columnStyles: {0: {fontStyle: 'bold', cellWidth: 62}}}));
    Y = doc.lastAutoTable.finalY + 6;

    /* 2. Objectifs mensuels */
    titre('1. Objectifs CA mois par mois');
    var ms = monthsOfYear(y);
    doc.autoTable(Object.assign({startY: Y, head: [ms.slice(0, 6).map(function(m){ return c2(monthLabel(m).split(' ')[0]); })], body: [ms.slice(0, 6).map(function(m){ return E(objMois(com, m).ca); })]}, TBL, {styles: {fontSize: 8, cellPadding: 1.8, halign: 'center'}}));
    doc.autoTable(Object.assign({startY: doc.lastAutoTable.finalY + 1, head: [ms.slice(6).map(function(m){ return c2(monthLabel(m).split(' ')[0]); })], body: [ms.slice(6).map(function(m){ return E(objMois(com, m).ca); })]}, TBL, {styles: {fontSize: 8, cellPadding: 1.8, halign: 'center'}}));
    Y = doc.lastAutoTable.finalY + 7;

    /* 3. Autres objectifs */
    var s = DB.settings || {}, pa = (s.primeActifs || {})[y] || {}, pf = (s.primeFidele || {})[y] || {}, pm = (s.primeMarge || {})[y] || {};
    var pac = (pa.coms || {})[com] || {}, pfc = (pf.coms || {})[com] || {};
    var autres = [];
    if(ref !== null) autres.push(['Taux de marge de reference (' + (+y - 1) + ')', P1(ref) + ' - objectif : le depasser']);
    if(pa.actif && nb(pac.cible)) autres.push(['Clients actifs chaque mois', 'au moins ' + nb(pac.cible) + ' clients a ' + E(typeof seuilActifVal === 'function' ? seuilActifVal() : seuilA()) + ' ou plus dans le mois']);
    if(pf.actif && nb(pfc.cible)) autres.push(['Clients fidelises sur l\'annee', 'au moins ' + nb(pfc.cible) + ' clients']);
    if(autres.length){
      titre('2. Autres objectifs');
      doc.autoTable(Object.assign({startY: Y, body: autres.map(function(a){ return [c2(a[0]), c2(a[1])]; }), columnStyles: {0: {fontStyle: 'bold', cellWidth: 70}}}, TBL));
      Y = doc.lastAutoTable.finalY + 7;
    }

    /* 4. Notice des primes */
    titre((autres.length ? '3' : '2') + '. Comment fonctionnent les primes');
    var gate = DB.primes.gate || {}, seuilG = gate.actif ? (+gate.seuil || 0) : 0;
    var crit = (DB.primes.criteres || []).filter(function(c){ return c.actif !== false && (+c.montant || 0) > 0; });
    var princ = crit.find(function(c){ return c.type === 'ca'; }), sec = crit.filter(function(c){ return c !== princ; });
    if(gate.actif){
      para('Etape 1 - La porte : l\'objectif CA du mois. Chaque mois, les primes ne sont dues que si le chiffre d\'affaires du mois atteint au moins ' + seuilG + ' % de l\'objectif du mois. En dessous, aucune prime n\'est due pour ce mois, quels que soient les autres resultats.', {after: 3});
    }
    if(princ){ var dp = descCrit(princ); para('Etape 2 - La prime principale. ' + dp.txt + '.', {after: 3}); }
    if(sec.length){
      para('Etape 3 - Les primes secondaires, debloquees uniquement quand la porte est franchie :', {after: 1});
      sec.forEach(function(c){ puce(descCrit(c).txt); });
    }
    if(pa.actif && nb(pac.cible) && nb(pac.montant)){
      puce('Clients actifs : au moins ' + nb(pac.cible) + ' clients ayant commande ' + E(seuilA()) + ' ou plus dans le mois - ' + E(nb(pac.montant)) + ' (tout ou rien).');
    }
    Y += 2;
    var mont = crit.reduce(function(t, c){ return t + (+c.montant || 0); }, 0) + (pa.actif && nb(pac.montant) ? nb(pac.montant) : 0);
    if(mont) para('Maximum par mois : ' + E(mont) + '.', {col: [20,25,45]});
    var annu = [];
    var rg = pm.memePourTous === false ? (((pm.coms || {})[com] || {}).regle || {}) : (pm.regle || {});
    if(ref !== null && (nb(rg.montant) || (rg.mode === 'grille' && (rg.grille || []).some(function(l){ return nb(l.montant); })))){
      if(rg.mode === 'grille'){
        var g = (rg.grille || []).filter(function(l){ return nb(l.pts) && nb(l.montant) !== null; });
        annu.push('Prime marge : selon les points de marge gagnes par rapport a ' + P1(ref) + ' - ' + g.map(function(l){ return '+' + l.pts + ' pt : ' + E(+l.montant); }).join(', ') + (nb(rg.plafond) ? ' (plafond ' + E(+rg.plafond) + ')' : '') + '.');
      } else {
        annu.push('Prime marge : ' + E(nb(rg.montant)) + ' par tranche de ' + (nb(rg.pas) || 1) + ' point de marge gagne par rapport a ' + P1(ref) + ' (taux de l\'annee entiere)' + (nb(rg.plafond) ? ', plafonnee a ' + E(+rg.plafond) : '') + '. Aucune prime si la marge baisse.');
      }
    }
    if(pf.actif && nb(pfc.cible) && nb(pfc.montant)) annu.push('Prime clients fidelises : ' + E(nb(pfc.montant)) + ' si au moins ' + nb(pfc.cible) + ' clients ont commande ' + E(seuilA()) + ' ou plus chaque mois depuis leur premiere commande de ' + E(seuilA()) + ' de l\'annee, sans aucun mois rate jusqu\'en decembre' + (nb(pf.minMois) ? ' (au moins ' + nb(pf.minMois) + ' mois)' : '') + '.');
    if(annu.length){
      para('Etape 4 - Les primes de fin d\'annee' + (gate.actif ? ', dues uniquement si l\'objectif CA annuel est atteint a ' + seuilG + ' % au 31 decembre' : '') + ' :', {after: 1});
      annu.forEach(puce);
    }

    /* 5. Exemples chiffrés */
    var mEx = ms.find(function(m){ return (+objMois(com, m).ca || 0) > 0; }) || ms[2];
    var oEx = +objMois(com, mEx).ca || 0;
    if(oEx){
      titre((autres.length ? '4' : '3') + '. Exemples avec tes objectifs');
      var nom = c2(monthLabel(mEx).split(' ')[0]);
      var ok = Math.ceil(oEx * Math.max(seuilG, 100) / 100 / 100) * 100, ko = Math.floor(oEx * (seuilG || 100) / 100 * 0.9 / 100) * 100;
      para('En ' + nom + ', ton objectif est de ' + E(oEx) + '. Avec ' + E(ok) + ' de CA, la porte est franchie : tu touches la prime principale' + (princ ? ' (' + E(+princ.montant) + ')' : '') + ' et les primes secondaires selon tes resultats du mois. Avec ' + E(ko) + ', la porte n\'est pas franchie : aucune prime pour ' + nom + ', meme si tu as ouvert des clients ou fait beaucoup de visites.');
      if(annu.length && ref !== null && rg.mode !== 'grille' && nb(rg.montant)){
        var pas = nb(rg.pas) || 1;
        para('Fin d\'annee : objectif CA annuel atteint et taux de marge a ' + P1(ref + pas) + ' (+' + pas + ' pt) : prime marge de ' + E(nb(rg.montant)) + ' ; a ' + P1(ref + 2 * pas) + ' : ' + E(Math.min(2 * nb(rg.montant), nb(rg.plafond) || Infinity)) + '. A ' + P1(ref) + ' ou moins : pas de prime marge.');
      }
    }

    /* 6. Définitions */
    titre((autres.length ? '5' : '4') + '. Definitions');
    puce('Chiffres pris en compte : les chiffres officiels de la comptabilite (a defaut, la derniere saisie hebdomadaire).');
    puce('Taux de marge : marge totale divisee par le CA total de la periode (moyenne ponderee).');
    puce('Client actif : client ayant commande au moins ' + E(seuilA()) + ' dans le mois (toutes ses fiches confondues).');
    puce('Nouveau client : premiere commande de plus de ' + E(typeof seuilNouveau === 'function' ? seuilNouveau() : 250) + ' apres au moins 12 mois sans aucune commande.');
    puce('Commande prise chez un client d\'un autre portefeuille (ex. client du magasin) : elle compte dans ton CA, le client reste a son portefeuille.');

    /* 7. Signatures */
    if(Y > 245){ doc.addPage(); Y = 24; } else Y += 4;
    var xs = [14, 76, 138], t = [c2(co.nom) + ' (lu et approuve)', 'Responsable commercial', 'Direction'];
    doc.setFontSize(8.5); doc.setTextColor(60,70,90);
    xs.forEach(function(x, i){ doc.setDrawColor(180,190,205); doc.rect(x, Y, 58, 30); doc.text(t[i], x + 3, Y + 5); doc.text('Date :', x + 3, Y + 12); doc.text('Signature :', x + 3, Y + 18); });
  }
  function seuilA(){ var s = (DB.settings || {}).seuilActif; return s != null && s !== '' && !isNaN(+s) ? +s : 250; }

  window.feuilleObjectifs = function(com){
    if(!window.jspdf){ toast('PDF indisponible', 'bad'); return; }
    var y = String(YEAR), coms = com ? [com] : AVEC_OBJ().map(function(c){ return c.id; });
    var manque = coms.filter(function(c){ return !(+objAn(c, y).ca > 0); });
    if(manque.length && !confirm('Objectif annuel ' + y + ' non saisi pour ' + manque.map(whoName).join(', ') + '. Générer quand même ?')) return;
    var doc = new window.jspdf.jsPDF();
    coms.forEach(function(c, i){ page(doc, c, y, i === 0); });
    doc.save('givedis-feuille-objectifs-' + y + (com ? '-' + com : '') + '.pdf');
    toast('Feuille d\'objectifs générée', 'ok');
  };

  var vueOrig = VIEWS['pilotage:objectifs'];
  if(typeof vueOrig === 'function'){
    VIEWS['pilotage:objectifs'] = function(){
      var h = vueOrig.apply(this, arguments);
      if(RO || !AVEC_OBJ().length) return h;
      var b = '<div class="card" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 16px">'
        + '<div style="flex:1;min-width:220px"><strong>Feuille d\'objectifs ' + YEAR + ' à faire signer</strong><div class="hint">Objectifs, fonctionnement des primes activées (porte CA, principale, secondaires, fin d\'année) avec exemples chiffrés, définitions et signatures.</div></div>'
        + AVEC_OBJ().map(function(c){ return '<button class="btn ghost sm" onclick="feuilleObjectifs(\'' + c.id + '\')">' + esc(c.nom) + '</button>'; }).join('')
        + '<button class="btn sm" onclick="feuilleObjectifs()">Toute l\'équipe (PDF)</button></div>';
      return b + h;
    };
  }
})();
