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
  window.calcPrimeDirect = calcOrig;   /* calcul sans clôture (simulateur) */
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
  window.primeMargeDirect = pmOrig; window.primeFideliteDirect = pfOrig;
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
    var sous = 'Edite le ' + fdate(todayISO()), clot = 'Mois cloture le ' + fdate(c.le.slice(0,10)) + '.';
    pdfHead(doc, 'Etat des primes a verser - ' + monthLabel(mk), sous);
    var tot = 0, body = coms.map(function(co){ var p = calcPrime(co.id, mk); tot += p.total; return [c2(co.nom), p.gateActif ? (p.gateOk ? 'franchie (' + p.gateVal.toFixed(1) + ' %)' : 'non franchie (' + p.gateVal.toFixed(1) + ' %)') : 'sans porte', E(p.total)]; });
    doc.setFontSize(11); doc.setFont(undefined, 'bold'); doc.text('Synthese', 14, 42); doc.setFont(undefined, 'normal');
    doc.autoTable(Object.assign({startY: 46, head: [['Commercial', 'Porte objectif CA', 'Prime brute a verser']], body: body,
      foot: [['Total', '', E(tot)]], footStyles: {fillColor: [77,155,255], textColor: [4,16,31], fontStyle: 'bold'}}, TBL));
    var yy = doc.lastAutoTable.finalY + 6;
    doc.setFontSize(8.5); doc.setTextColor(90,100,120); doc.text(c2('Montants bruts. ' + clot + ' Primes figees a la cloture : elles ne changent plus.'), 14, yy);
    visas(doc, yy + 6);
    coms.forEach(function(co){
      var p = calcPrime(co.id, mk);
      doc.addPage(); pdfHead(doc, 'Etat des primes a verser - ' + monthLabel(mk), sous);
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
    var sous = 'Edite le ' + fdate(todayISO()), clot = 'Exercice cloture le ' + fdate(c.le.slice(0,10)) + '.';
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
    doc.text(c2('Montants bruts. ' + clot + ' ' + (nonClos.length ? 'Mois non clotures (montants recalcules) : ' + nonClos.map(monthLabel).join(', ') + '.' : 'Tous les mois sont clotures.')), 14, yy, {maxWidth: 182});
    visas(doc, yy + 10);
    rows.forEach(function(r){
      doc.addPage(); pdfHead(doc, 'Etat annuel des primes - ' + y, sous);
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
