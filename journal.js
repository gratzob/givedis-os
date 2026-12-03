/* =====================================================================
   GIVEDIS OS — Historique des modifications
   Chaque enregistrement est comparé au précédent sur ce qui pèse sur les
   primes et les analyses : objectifs, règles et porte des primes, prime
   marge, coûts (rentabilité), portefeuilles, chiffres officiels, équipe,
   réglages (seuils). Les écarts sont notés dans DB.journal :
   {id: {d: date ISO, app: appareil, cat, quoi, avant, apres}}
   — un objet (et non une liste) pour se fusionner sans doublon entre
   appareils via la synchro Drive. Les changements reçus de l'autre appareil
   ne sont pas rejournalisés ici (window.journalResync).
   Onglet Données › Historique des modifications. Masqué en lecture seule.
   ===================================================================== */
(function(){
  'use strict';
  if(typeof NAV === 'undefined' || typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('journal.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;
  var MAX = 1500;

  /* ---------- Appareil ---------- */
  function appareil(){
    try{
      var a = localStorage.getItem('gos_appareil');
      if(a) return a;
      var ua = navigator.userAgent || '';
      a = /Mobi|Android|iPhone/.test(ua) ? 'Téléphone' : /Windows/.test(ua) ? 'PC Windows' : /Mac/.test(ua) ? 'Mac' : 'Ordinateur';
      return a;
    }catch(e){ return 'Appareil'; }
  }

  /* ---------- Ce qui est surveillé ---------- */
  function vue(){
    var o = DB.objectifs || {}, p = DB.primes || {}, s = DB.settings || {}, r = s.rentabilite || {};
    var crit = {}; (p.criteres || []).forEach(function(c){ crit[c.id] = c; });
    var pf = {}; Object.keys(DB.portefeuilles || {}).forEach(function(y){ var x = DB.portefeuilles[y] || {}; pf[y] = {statut: x.statut, affect: x.affect}; });
    var eq = {}; (DB.commerciaux || []).forEach(function(c){ eq[c.id] = {nom: c.nom, actif: c.actif !== false, equipe: c.equipe || ''}; });
    return JSON.parse(JSON.stringify({
      oa: o.annuel || {}, om: o.mensuel || {}, or: o.reglage || {},
      crit: crit, gate: p.gate || {}, prorata: !!p.proratisation,
      pm: s.primeMarge || {}, pa: s.primeActifs || {}, pf: s.primeFidele || {}, tr: (function(){ var o = {}; Object.keys(s.transferts || {}).forEach(function(k){ var t = s.transferts[k]; if(t) o[k] = (t.nom || t.client) + ' : ' + nom(t.de) + ' -> ' + nom(t.vers) + ' des ' + t.mois + (t.annule ? ' (annule)' : ''); }); return o; })(), clo: (function(){ var o = {}; Object.keys(s.clotures || {}).forEach(function(k){ var c = s.clotures[k]; o[k] = c && c.rouvert ? 'rouvert' : 'cloture'; }); return o; })(), cout: {defaut: r.coutDefaut, couts: r.couts || {}, taux: r.tauxMarge},
      seuils: {nouveau: s.seuilNouveau, regle12: s.regleNouveauDepuis, actif: s.seuilActif},
      pf: pf, off: DB.officiels || {}, eq: eq
    }));
  }
  function aplatir(x, pre, out){
    out = out || {};
    if(x && typeof x === 'object' && !Array.isArray(x)){
      var ks = Object.keys(x);
      if(!ks.length && pre) out[pre] = '{}';
      ks.forEach(function(k){
        if(k === 'updatedAt' || k === 'importeLe' || k === 'creeLe' || k === 'valideLe' || k === 'applique' || k === 'envoyeLe') return;
        aplatir(x[k], pre ? pre + '\u0001' + k : k, out);
      });
    } else if(Array.isArray(x)) out[pre] = JSON.stringify(x);
    else if(x !== undefined && x !== null && x !== '') out[pre] = x;
    return out;
  }

  /* ---------- Libellés ---------- */
  function nom(id){ var c = (DB.commerciaux || []).find(function(x){ return x.id === id; }); return c ? c.nom : id; }
  function client(id){ var c = (DB.clients || []).find(function(x){ return x.id === id; }); return c ? c.nom : id; }
  function mois(m){ try{ return monthLabel(m); }catch(e){ return m; } }
  var CH = {ca:'CA', marge:'marge', label:'libellé', type:'type', cible:'cible', montant:'montant', actif:'activé', mode:'mode', param:'paramètre',
    cibleSource:'source de la cible', seuil:'seuil', pas:'taille du palier', plafond:'plafond', memePourTous:'mêmes règles pour tous', ref:'taux de référence',
    pct:'% de progression', manuel:'saisi à la main', arrete:'date d\'arrêté', exclu:'exclu', statut:'statut', equipe:'équipe', nom:'nom', pts:'points'};
  function champ(k){ return CH[k] || k; }
  function decrire(path){
    var s = path.split('\u0001'), t = s[0];
    if(t === 'oa') return {cat:'Objectifs', quoi:'Objectif annuel ' + s[2] + ' — ' + nom(s[1]) + ' : ' + champ(s[3])};
    if(t === 'om') return {cat:'Objectifs', quoi:'Objectif ' + mois(s[2]) + ' — ' + nom(s[1]) + ' : ' + champ(s[3])};
    if(t === 'or') return {cat:'Objectifs', quoi:'Objectifs ' + s[1] + ' au % — ' + nom(s[2]) + ' : ' + s.slice(3).map(champ).join(' › ')};
    if(t === 'crit'){
      var c = (DB.primes.criteres || []).find(function(x){ return x.id === s[1]; });
      return {cat:'Règles de prime', quoi:'Critère « ' + (c ? c.label : s[1]) + ' » : ' + s.slice(2).map(champ).join(' › ')};
    }
    if(t === 'gate') return {cat:'Règles de prime', quoi:'Porte des primes (objectif CA) : ' + champ(s[1])};
    if(t === 'prorata') return {cat:'Règles de prime', quoi:'Proratisation des primes'};
    if(t === 'pm') return {cat:'Prime marge', quoi:'Prime marge ' + s[1] + ' : ' + s.slice(2).map(function(k){ return /^\d+$/.test(k) ? 'ligne ' + (+k + 1) : DB.commerciaux.some(function(c){ return c.id === k; }) ? nom(k) : champ(k); }).join(' › ')};
    if(t === 'pa' || t === 'pf') return {cat: t === 'pa' ? 'Prime clients actifs' : 'Prime fidélité', quoi:(t === 'pa' ? 'Prime clients actifs ' : 'Prime fidélité ') + s[1] + ' : ' + s.slice(2).filter(function(k){ return k !== 'coms'; }).map(function(k){ return DB.commerciaux.some(function(c){ return c.id === k; }) ? nom(k) : k === 'minMois' ? 'mois minimum' : champ(k); }).join(' › ')};
    if(t === 'clo') return {cat:'Clôtures', quoi: s[1].length === 4 ? 'Exercice ' + s[1] + ' (primes annuelles)' : 'Primes de ' + mois(s[1])};
    if(t === 'tr') return {cat:'Transferts', quoi:'Transfert de client'};
    if(t === 'cout') return {cat:'Rentabilité', quoi: s[1] === 'couts' ? 'Coût mensuel — ' + nom(s[2]) : s[1] === 'defaut' ? 'Coût mensuel par défaut' : 'Taux de marge de repli'};
    if(t === 'seuils') return {cat:'Réglages', quoi: s[1] === 'nouveau' ? 'Seuil de 1re commande d\'un nouveau client' : s[1] === 'regle12' ? 'Exercice de départ de la règle des 12 mois' : 'Seuil du client actif'};
    if(t === 'pf') return s[2] === 'affect' ? {cat:'Portefeuilles', quoi:'Portefeuille ' + s[1] + ' : ' + client(s[3]), pf:true} : {cat:'Portefeuilles', quoi:'Portefeuille ' + s[1] + ' : ' + champ(s[2])};
    if(t === 'off') return {cat:'Chiffres officiels', quoi:'Chiffres officiels ' + mois(s[1]) + ' — ' + nom(s[2]) + ' : ' + champ(s[3])};
    if(t === 'eq') return {cat:'Équipe', quoi:nom(s[1]) + ' : ' + champ(s[2])};
    return {cat:'Autre', quoi:path.replace(/\u0001/g, ' › ')};
  }
  function val(path, v){
    if(v === undefined) return '—';
    var s = path.split('\u0001'), k = s[s.length - 1];
    if(s[0] === 'pf' && s[2] === 'affect') return nom(v);
    if(v === true) return 'oui'; if(v === false) return 'non';
    if(typeof v === 'number' && (k === 'ca' || k === 'marge' || k === 'montant' || k === 'plafond' || s[0] === 'cout' && s[1] !== 'taux')) return eur(v);
    return String(v);
  }

  /* ---------- Enregistrement ---------- */
  var SNAP = null;
  function prendre(){ try{ SNAP = aplatir(vue(), ''); }catch(e){ SNAP = null; } }
  function journal(){ if(!DB.journal || typeof DB.journal !== 'object' || Array.isArray(DB.journal)) DB.journal = {}; return DB.journal; }
  function noter(){
    if(!SNAP){ prendre(); return; }
    var now; try{ now = aplatir(vue(), ''); }catch(e){ return; }
    var cles = {}; Object.keys(SNAP).forEach(function(k){ cles[k] = 1; }); Object.keys(now).forEach(function(k){ cles[k] = 1; });
    var diffs = Object.keys(cles).filter(function(k){ return String(SNAP[k]) !== String(now[k]); });
    SNAP = now;
    if(!diffs.length) return;
    var J = journal(), d = new Date().toISOString(), app = appareil(), n = 0;
    var ajout = function(e){ J[Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + (n++)] = Object.assign({d: d, app: app}, e); };
    /* Les imports de chiffres officiels touchent beaucoup de valeurs : une ligne par import. */
    var off = diffs.filter(function(k){ return k.indexOf('off\u0001') === 0; });
    var reste = diffs.filter(function(k){ return k.indexOf('off\u0001') !== 0; });
    if(off.length > 6){
      var ms = {}; off.forEach(function(k){ ms[k.split('\u0001')[1]] = 1; });
      ajout({cat:'Chiffres officiels', quoi:'Import / mise à jour des chiffres officiels (' + Object.keys(ms).sort().map(mois).join(', ') + ')', avant:'', apres: off.length + ' valeurs modifiées'});
    } else reste = off.concat(reste);
    var pfa = reste.filter(function(k){ return /^pf\u0001\d{4}\u0001affect\u0001/.test(k); });
    if(pfa.length > 15){
      var ys = {}; pfa.forEach(function(k){ ys[k.split('\u0001')[1]] = 1; });
      ajout({cat:'Portefeuilles', quoi:'Répartition des portefeuilles ' + Object.keys(ys).join(', '), avant:'', apres: pfa.length + ' clients attribués ou changés'});
      reste = reste.filter(function(k){ return pfa.indexOf(k) < 0; });
    }
    if(reste.length > 40){
      ajout({cat:'Autre', quoi:'Modification groupée (restauration ou import)', avant:'', apres: reste.length + ' valeurs modifiées'});
      reste = [];
    }
    reste.forEach(function(k){ var x = decrire(k); ajout({cat:x.cat, quoi:x.quoi, avant: val(k, prevVal(k)), apres: val(k, now[k])}); });
    /* taille bornée */
    var ids = Object.keys(J);
    if(ids.length > MAX) ids.sort(function(a, b){ return String(J[a].d).localeCompare(String(J[b].d)); }).slice(0, ids.length - MAX).forEach(function(i){ delete J[i]; });
  }
  var PREV = null;
  function prevVal(k){ return PREV ? PREV[k] : undefined; }

  if(!RO){
    prendre();
    var saveOrig = window.save;
    window.save = function(){
      PREV = SNAP;
      try{ noter(); }catch(e){ console.warn('journal', e); }
      PREV = null;
      return saveOrig.apply(this, arguments);
    };
    window.journalResync = prendre;
  }

  /* ---------- Onglet ---------- */
  if(!RO){
    var i = NAV.data.tabs.findIndex(function(t){ return t.id === 'sauvegarde'; });
    NAV.data.tabs.splice(i >= 0 ? i : NAV.data.tabs.length, 0, {id:'journal', label:'Historique des modifications'});
  }
  var F = {cat:'', q:'', nb:100};
  window.jSet = function(k, v){ F[k] = v; if(k !== 'nb') F.nb = 100; render(); };
  window.jAppareil = function(){
    var v = (document.getElementById('j_app').value || '').trim();
    try{ if(v) localStorage.setItem('gos_appareil', v); else localStorage.removeItem('gos_appareil'); }catch(e){}
    toast('Nom de l\'appareil enregistré', 'ok'); render();
  };
  VIEWS['data:journal'] = function(){
    var J = journal();
    var l = Object.keys(J).map(function(k){ return J[k]; }).sort(function(a, b){ return String(b.d).localeCompare(String(a.d)); });
    var cats = {}; l.forEach(function(e){ cats[e.cat] = (cats[e.cat] || 0) + 1; });
    var f = l.filter(function(e){ return (!F.cat || e.cat === F.cat) && (!F.q || normKey(e.quoi + ' ' + e.avant + ' ' + e.apres).indexOf(normKey(F.q)) >= 0); });
    var fd = function(iso){ var d = new Date(iso); return d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'}); };
    return '<div class="card">'
      + '<div class="card-h"><div><div class="eyebrow">Traçabilité</div><h3>Historique des modifications</h3></div><span class="hint">' + l.length + ' modification' + (l.length > 1 ? 's' : '') + ' notée' + (l.length > 1 ? 's' : '') + '</span></div>'
      + '<p class="hint" style="margin-bottom:12px">Chaque changement qui pèse sur les chiffres ou les primes est noté : objectifs, règles et porte des primes, prime marge, coûts, portefeuilles, chiffres officiels, équipe, seuils. Les saisies hebdo, visites et réunions n\'y figurent pas (elles ont leur propre historique). Notées à partir du ' + (l.length ? fd(l[l.length - 1].d).split(' ')[0] : 'premier changement') + '.</p>'
      + '<div class="grid g3" style="align-items:end;margin-bottom:12px">'
      +   '<div><label class="f">Rubrique</label><select onchange="jSet(\'cat\',this.value)"><option value="">Toutes</option>' + Object.keys(cats).sort().map(function(c){ return '<option value="' + esc(c) + '"' + (F.cat === c ? ' selected' : '') + '>' + esc(c) + ' (' + cats[c] + ')</option>'; }).join('') + '</select></div>'
      +   '<div><label class="f">Rechercher</label><input value="' + esc(F.q) + '" placeholder="ex. Lorris, objectif, 2027…" onchange="jSet(\'q\',this.value)"></div>'
      +   '<div><label class="f">Nom de cet appareil</label><div style="display:flex;gap:6px"><input id="j_app" value="' + esc(appareil()) + '"><button class="btn sm" onclick="jAppareil()">OK</button></div></div>'
      + '</div>'
      + (f.length ? '<div class="tw"><table><thead><tr><th>Date</th><th>Appareil</th><th>Rubrique</th><th>Modification</th><th class="num">Avant</th><th class="num">Après</th></tr></thead><tbody>'
        + f.slice(0, F.nb).map(function(e){
            return '<tr><td class="mono" style="white-space:nowrap">' + fd(e.d) + '</td><td class="hint">' + esc(e.app || '') + '</td><td><span class="tag mute">' + esc(e.cat) + '</span></td>'
              + '<td>' + esc(e.quoi) + '</td><td class="num mono" style="color:var(--ink3)">' + esc(e.avant) + '</td><td class="num mono" style="font-weight:600">' + esc(e.apres) + '</td></tr>';
          }).join('') + '</tbody></table></div>'
        + (f.length > F.nb ? '<div style="margin-top:10px"><button class="btn ghost sm" onclick="jSet(\'nb\',' + (F.nb + 200) + ')">Afficher plus (' + (f.length - F.nb) + ' restantes)</button></div>' : '')
        : '<div class="empty"><p>' + (l.length ? 'Aucune modification ne correspond.' : 'Aucune modification notée pour l\'instant : elles apparaîtront ici au fil des changements.') + '</p></div>')
      + '</div>';
  };
})();
