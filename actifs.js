/* =====================================================================
   GIVEDIS OS — Clients actifs, prime mensuelle « clients actifs »
   et prime annuelle « clients fidélisés »
   ---------------------------------------------------------------------
   • Client actif sur un mois = au moins SEUIL € (250 € par défaut) de
     commandes dans le mois, toutes ses fiches et l'historique compta
     confondus (un client = un groupe, compté une fois, dans le
     portefeuille de l'exercice). Il peut redevenir actif plus tard.
   • Client fidélisé sur une année = au moins SEUIL € chaque mois depuis
     sa 1re commande à SEUIL € de l'année, sans aucun mois raté jusqu'en
     décembre (nombre de mois minimum facultatif).
   • Comparaison N-1 à périmètre constant : les clients du portefeuille
     de l'exercice, avec leurs achats de l'année d'avant.
   • Prime clients actifs : mensuelle, tout ou rien, cible et montant par
     portefeuille, soumise à la porte de l'objectif CA du mois ; ajoutée
     au calcul des primes (onglet Primes, totaux, PDF).
   • Prime fidélité : annuelle, tout ou rien, nombre visé et montant par
     portefeuille, soumise à l'objectif CA annuel (porteAnnuelle).
   • Le magasin est suivi, sans prime.
   Réglages : DB.settings.seuilActif, DB.settings.primeActifs[AAAA],
   DB.settings.primeFidele[AAAA].
   ===================================================================== */
(function(){
  'use strict';
  if(typeof NAV === 'undefined' || typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('actifs.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;

  /* ---------- Onglet ---------- */
  var tabs = NAV.pilotage.tabs;
  if(!tabs.some(function(t){ return t.id === 'actifs'; })){
    var iC = tabs.findIndex(function(t){ return t.id === 'clients'; });
    tabs.splice(iC >= 0 ? iC + 1 : tabs.length, 0, {id:'actifs', label:'Clients actifs'});
  }

  /* ---------- Outils ---------- */
  var nb = function(v){ return (v === '' || v === null || v === undefined || isNaN(+v)) ? null : +v; };
  function seuil(){ var s = (DB.settings || {}).seuilActif; return s != null && s !== '' && !isNaN(+s) ? +s : 250; }
  function moisDe(y){ return monthsOfYear(String(y)); }
  /* Mois jugés d'un exercice : passés ET avec des chiffres clients (import compta fait). */
  /* Par portefeuille : un import compta peut être fait pour le magasin et pas encore pour les itinérants. */
  function aDonnees(m, com){ var G = groupes(m.slice(0,4)); for(var i = 0; i < G.length; i++){ if((!com || G[i].com === com) && +(G[i].m[m] || 0) > 0) return true; } return false; }
  /* Import compta partiel (ou exclu) du mois pour ce portefeuille : mois pas encore jugeable. */
  function importIncomplet(m, com){
    if(!com || typeof officiel !== 'function') return false;
    var o = officiel(com, m); if(!o) return false;
    return etatOfficiel(o, m) !== 'definitif';
  }
  function estJuge(m, com){ return m < curMonth() && aDonnees(m, com) && !importIncomplet(m, com); }
  function moisClos(y, com){ return moisDe(y).filter(function(m){ return estJuge(m, com); }); }
  function personnes(){
    return DB.commerciaux.filter(function(c){ return c.actif !== false && c.id !== (window.HIST && HIST.COM); });
  }
  function prime(c){ return !suiviSeul(c); }

  /* ---------- Groupes de clients d'un périmètre (cache par rendu) ---------- */
  var CACHE = {};
  var renderOrig = window.render;
  window.render = function(){ CACHE = {}; return renderOrig.apply(this, arguments); };
  function groupes(yP){
    yP = String(yP);
    if(CACHE[yP]) return CACHE[yP];
    var histOk = !!(window.HIST && HIST.actif && HIST.actif());
    var prevu = typeof commercialPrevu === 'function';
    var out = [];
    DB.clients.forEach(function(c){
      if(c.__hist) return;
      if(histOk && HIST.estProprio){ try{ if(!HIST.estProprio(c, yP)) return; }catch(e){} }
      var com = prevu ? commercialPrevu(c, yP) : commercialDe(c, yP);
      if(!com) return;
      var m = typeof achatsClient === 'function' ? achatsClient(c, yP) : (c.caByMonth || {});
      out.push({c: c, com: com, m: m});
    });
    CACHE[yP] = out;
    return out;
  }
  function ca(g, mk){ return +(g.m[mk] || 0); }
  function estActif(g, mk){ return ca(g, mk) >= seuil(); }
  /* Nombre de clients actifs de com sur le mois mk, périmètre yP (exercice de mk par défaut). */
  function actifsMois(com, mk, yP){
    var s = seuil(), n = 0;
    var yy = yP || mk.slice(0,4), memeAn = yy === mk.slice(0,4);
    groupes(yy).forEach(function(g){
      if((+(g.m[mk] || 0)) < s) return;
      /* mois de l'exercice : propriétaire du mois (transferts) ; N-1 : propriétaire au même mois de l'exercice */
      var cm = typeof commercialDeMois === 'function' && g.c.id && typeof transfertsDe === 'function' && transfertsDe(g.c.id) ? commercialDeMois(g.c, memeAn ? mk : yy + mk.slice(4)) : g.com;
      if(cm === com) n++;
    });
    return n;
  }
  /* Statut de fidélité d'un client sur l'année y, jugé jusqu'au mois lim inclus. */
  function fidelite(g, y, lim){
    var ms = moisDe(y).filter(function(m){ return m <= lim; });
    var debut = null, rate = null, nbm = 0;
    for(var i = 0; i < ms.length; i++){
      var m = ms[i], a = estActif(g, m);
      if(debut === null){ if(a){ debut = m; nbm = 1; } continue; }
      if(!a){ rate = m; break; }
      nbm++;
    }
    return {debut: debut, rate: rate, nbMois: nbm, statut: debut === null ? 'hors' : rate ? 'sorti' : 'encourse'};
  }
  function limiteFidelite(y, com){
    var cl = moisClos(y, com);
    return cl.length ? cl[cl.length - 1] : null;
  }
  function fideles(com, y){
    var lim = limiteFidelite(y, com), r = {encourse:[], sortis:[], lim: lim};
    if(!lim) return r;
    groupes(y).forEach(function(g){
      if(g.com !== com) return;
      var f = fidelite(g, y, lim);
      if(f.statut === 'encourse') r.encourse.push({g: g, f: f});
      else if(f.statut === 'sorti') r.sortis.push({g: g, f: f});
    });
    return r;
  }

  /* ---------- Réglages des primes ---------- */
  function conf(cle, y){
    DB.settings = DB.settings || {};
    var all = DB.settings[cle] || {}, c = all[y];
    c = c ? JSON.parse(JSON.stringify(c)) : {actif:false, coms:{}};
    c.coms = c.coms || {};
    return c;
  }
  function enregistrerConf(cle, y, c){
    c.updatedAt = new Date().toISOString();
    DB.settings[cle] = DB.settings[cle] || {};
    DB.settings[cle][y] = c;
  }

  /* ---------- Prime clients actifs : branchée sur le calcul des primes ---------- */
  var calcOrig = window.calcPrime;
  window.calcPrime = function(com, mk){
    var p = calcOrig.apply(this, arguments);
    try{
      if(!p || p.suiviSeul) return p;
      var y = String(mk).slice(0,4), c = ((DB.settings || {}).primeActifs || {})[y];
      if(!c || !c.actif) return p;
      var cc = (c.coms || {})[com] || {}, cible = nb(cc.cible), montant = nb(cc.montant);
      if(cible === null || cible <= 0 || montant === null) return p;
      var v = actifsMois(com, mk, y), ok = v >= cible;
      var l = {id:'__actifs', label:'Clients actifs (≥ ' + seuil() + ' € dans le mois)', type:'actifs', actif:true, mode:'seuil',
        valeur: v, cible: cible, taux: v / cible * 100, montant: montant, auto:false, sansObjectif:false,
        montant_du: p.gateOk && ok ? montant : 0, brut: ok ? montant : 0};
      p.lignes = p.lignes.concat([l]);
      p.total += l.montant_du;
      p.potentiel += montant;
    }catch(e){ console.warn('prime clients actifs', e); }
    return p;
  };

  /* Prime fidélité (annuelle) d'un commercial. */
  function primeFidele(com, y){
    var c = conf('primeFidele', y), cc = c.coms[com] || {}, cible = nb(cc.cible), montant = nb(cc.montant), minM = nb(c.minMois) || 0;
    var F = fideles(com, y);
    var compte = F.encourse.filter(function(x){ return x.f.nbMois >= minM; }).length;
    var porte = typeof porteAnnuelle === 'function' ? porteAnnuelle(com, y) : {ok:true, actif:false};
    var fini = F.lim === y + '-12';
    var defini = cible !== null && cible > 0 && montant !== null;
    var atteint = defini && compte >= cible;
    return {actif: !!c.actif, defini: defini, cible: cible, montant: montant, minMois: minM, compte: compte, encourse: F.encourse.length,
      sortis: F.sortis.length, lim: F.lim, fini: fini, porte: porte, atteint: atteint,
      prime: !c.actif || !defini ? null : (atteint && porte.ok ? montant : 0)};
  }
  window.primeFideliteCalc = primeFidele;
  window.clientsActifsMois = actifsMois;

  /* ---------- Saisie ---------- */
  window.caSet = function(k, v){ S[k] = v; render(); };
  window.caSeuil = function(){
    var v = (document.getElementById('ca_seuil').value || '').trim();
    DB.settings.seuilActif = v === '' ? '' : +v; save(); toast('Seuil enregistré', 'ok'); render();
  };
  window.caEnregistrerPrimes = function(){
    var y = YEAR;
    ['primeActifs', 'primeFidele'].forEach(function(cle){
      var c = conf(cle, y), pre = cle === 'primeActifs' ? 'pa' : 'pf';
      var t = document.getElementById(pre + '_actif'); if(t) c.actif = t.checked;
      if(cle === 'primeFidele'){ var mm = document.getElementById('pf_min'); if(mm) c.minMois = mm.value.trim(); }
      personnes().filter(prime).forEach(function(p){
        var ci = document.getElementById(pre + '_c_' + p.id), mo = document.getElementById(pre + '_m_' + p.id);
        if(!ci) return;
        c.coms[p.id] = {cible: ci.value.trim(), montant: mo.value.trim()};
      });
      enregistrerConf(cle, y, c);
    });
    save(); toast('Primes clients actifs et fidélité ' + y + ' enregistrées', 'ok'); render();
  };

  /* ---------- Vue ---------- */
  var S = {com: '', mois: '', liste: 'actifs'};
  function enTete(p){ return '<th class="num" colspan="3" style="text-align:center">' + esc(p.nom) + (suiviSeul(p) ? ' <span class="tag mute">magasin</span>' : '') + '</th>'; }

  VIEWS['pilotage:actifs'] = function(){
    var y = YEAR, yP = String(+y - 1), yS = String(+y + 1), s = seuil();
    var G = groupes(y);
    var pers = personnes().filter(function(p){ return G.some(function(g){ return g.com === p.id; }); });
    if(!pers.length) return '<div class="card">' + emptyState('◇', 'Aucun client pour cet exercice.') + '</div>';
    if(S.com && !pers.some(function(p){ return p.id === S.com; })) S.com = '';
    var vis = S.com ? pers.filter(function(p){ return p.id === S.com; }) : pers;
    var clos = moisClos(y);
    if(!S.mois || S.mois.slice(0,4) !== y){ var cl0 = moisClos(y, vis[0].id); S.mois = cl0.length ? cl0[cl0.length - 1] : (clos.length ? clos[clos.length - 1] : y + '-01'); }

    /* 1. Mois par mois, N face à N-1 (même portefeuille) */
    var ms = moisDe(y);
    var lignes = ms.map(function(m){
      var mP = yP + m.slice(4), unJuge = vis.some(function(p){ return estJuge(m, p.id); });
      return '<tr' + (unJuge ? '' : ' style="opacity:.5"') + '><td><strong>' + monthLabel(m) + '</strong>' + (m === curMonth() ? ' <span class="hint">en cours</span>' : '') + '</td>'
        + vis.map(function(p){
            var jugé = estJuge(m, p.id);
            if(!jugé && m < curMonth()) return '<td class="num hint" colspan="3" style="text-align:center">' + (importIncomplet(m, p.id) ? 'import compta partiel' : 'en attente d\'import compta') + '</td>';
            var a = actifsMois(p.id, m, y), b = actifsMois(p.id, mP, y), d = a - b;
            return '<td class="num mono" style="font-weight:600">' + (jugé || a ? a : '—') + '</td><td class="num mono" style="color:var(--ink3)">' + b + '</td>'
              + '<td class="num mono" style="color:' + (!jugé ? 'var(--ink3)' : d > 0 ? 'var(--ok)' : d < 0 ? 'var(--bad)' : 'var(--ink3)') + '">' + (jugé ? (d > 0 ? '+' : '') + d : '') + '</td>';
          }).join('') + '</tr>';
    }).join('');
    var moy = function(p, an){ var l = moisClos(y, p.id).map(function(m){ return actifsMois(p.id, an + m.slice(4), y); }); return l.length ? l.reduce(function(a, b){ return a + b; }, 0) / l.length : 0; };
    var pied = '<tr style="border-top:2px solid var(--line2)"><td style="font-weight:600">Moyenne des mois clos</td>' + vis.map(function(p){
      var a = moy(p, y), b = moy(p, yP);
      return '<td class="num mono" style="font-weight:700">' + a.toFixed(1).replace('.', ',') + '</td><td class="num mono" style="color:var(--ink3)">' + b.toFixed(1).replace('.', ',') + '</td><td class="num mono">' + (b ? evoTag(evo(a, b)) : '') + '</td>';
    }).join('') + '</tr>';

    /* 2. Préparer l'année suivante (portefeuille N+1, chiffres N) */
    var prep = '';
    var pfS = typeof pfAnnee === 'function' ? pfAnnee(yS) : null;
    if(y === todayISO().slice(0,4)){
      var GS = groupes(yS);
      var lp = personnes().filter(function(p){ return GS.some(function(g){ return g.com === p.id; }); });
      prep = '<div class="card"><div class="card-h"><div><div class="eyebrow">Préparer ' + yS + '</div><h3>Clients actifs ' + y + ' du portefeuille ' + yS + '</h3></div>'
        + '<span class="tag ' + (pfS ? 'ok' : 'mute') + '">' + (pfS ? 'portefeuille ' + yS + ' ' + (pfS.statut || '') : 'portefeuille ' + yS + ' pas encore saisi : portefeuille actuel') + '</span></div>'
        + '<p class="hint" style="margin-bottom:10px">Ce que les clients que chacun aura en ' + yS + ' ont donné en ' + y + ', mois par mois (mois clos). Base pour fixer la cible mensuelle de la prime clients actifs ' + yS + '.</p>'
        + '<div class="tw"><table><thead><tr><th>Portefeuille</th><th class="num">Moyenne</th><th class="num">Plus bas</th><th class="num">Plus haut</th><th class="num">' + y + ' : mois à ≥ moyenne</th></tr></thead><tbody>'
        + lp.map(function(p){
            var l = moisClos(y, p.id).map(function(m){ return actifsMois(p.id, m, yS); });
            if(!l.length) return '';
            var mo = l.reduce(function(a, b){ return a + b; }, 0) / l.length, mn = Math.min.apply(null, l), mx = Math.max.apply(null, l);
            return '<tr><td><strong>' + esc(p.nom) + '</strong>' + (suiviSeul(p) ? ' <span class="tag mute">magasin</span>' : '') + '</td><td class="num mono" style="font-weight:700">' + mo.toFixed(1).replace('.', ',') + '</td><td class="num mono">' + mn + '</td><td class="num mono">' + mx + '</td>'
              + '<td class="num mono">' + l.filter(function(v){ return v >= Math.round(mo); }).length + ' / ' + l.length + '</td></tr>';
          }).join('') + '</tbody></table></div></div>';
    }

    /* 3. Liste détaillée */
    var pl = S.com ? S.com : (pers.find(function(p){ return prime(p); }) || pers[0]).id;
    var mL = S.mois, mAv = (function(){ var d = new Date(+mL.slice(0,4), +mL.slice(5,7) - 2, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
    var limF = limiteFidelite(y, pl) || mL, closL = moisClos(y, pl);
    var GL = G.filter(function(g){ return g.com === pl; });
    var sel = GL.filter(function(g){
      var a = estActif(g, mL), b = estActif(g, mAv);
      if(S.liste === 'actifs') return a;
      if(S.liste === 'decroches') return b && !a;
      if(S.liste === 'revenus') return a && !b;
      if(S.liste === 'fideles') return fidelite(g, y, limF).statut === 'encourse';
      return false;
    }).sort(function(a, b){ return ca(b, mL) - ca(a, mL); });
    var nbL = function(t){ return GL.filter(function(g){ var a = estActif(g, mL), b = estActif(g, mAv);
      return t === 'actifs' ? a : t === 'decroches' ? b && !a : t === 'revenus' ? a && !b : fidelite(g, y, limF).statut === 'encourse'; }).length; };
    var reg = function(g){ var j = closL.length ? closL : [mL]; var n = j.filter(function(m){ return estActif(g, m); }).length; return n + ' / ' + j.length; };
    var liste = '<div class="card"><div class="card-h"><div><div class="eyebrow">Détail</div><h3>Clients de ' + esc(whoName(pl)) + ' · ' + monthLabel(mL) + '</h3></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
      + (S.com ? '' : '<select style="width:auto" onchange="caSet(\'com\',this.value)">' + pers.map(function(p){ return '<option value="' + p.id + '"' + (p.id === pl ? ' selected' : '') + '>' + esc(p.nom) + '</option>'; }).join('') + '</select>')
      + '<select style="width:auto" onchange="caSet(\'mois\',this.value)">' + ms.map(function(m){ return '<option value="' + m + '"' + (m === mL ? ' selected' : '') + '>' + monthLabel(m) + '</option>'; }).join('') + '</select></div></div>'
      + '<div class="btnrow" style="margin-bottom:10px">' + [['actifs','Actifs'],['decroches','Décrochés'],['revenus','Revenus / nouveaux'],['fideles','En course fidélité']].map(function(t){
          return '<button class="btn sm ' + (S.liste === t[0] ? '' : 'ghost') + '" onclick="caSet(\'liste\',\'' + t[0] + '\')">' + t[1] + ' (' + nbL(t[0]) + ')</button>'; }).join('') + '</div>'
      + '<p class="hint" style="margin-bottom:8px">' + ({actifs:'Clients à ≥ ' + eur(s) + ' en ' + monthLabel(mL) + '.', decroches:'Actifs en ' + monthLabel(mAv) + ', sous ' + eur(s) + ' en ' + monthLabel(mL) + '.', revenus:'Sous ' + eur(s) + ' en ' + monthLabel(mAv) + ', actifs en ' + monthLabel(mL) + '.', fideles:'À ≥ ' + eur(s) + ' chaque mois depuis leur 1re commande à ' + eur(s) + ' de ' + y + ', sans mois raté jusqu\'en ' + monthLabel(limF) + '.'})[S.liste] + '</p>'
      + (sel.length ? '<div class="tw"><table><thead><tr><th>Client</th><th class="num">' + monthLabel(mL) + '</th><th class="num">' + monthLabel(mAv) + '</th><th class="num">Mois actifs ' + y + '</th><th>Fidélité ' + y + '</th></tr></thead><tbody>'
        + sel.map(function(g){
            var f = fidelite(g, y, limF);
            return '<tr><td><a href="#" onclick="' + 'clientModal(\'' + g.c.id + '\')' + ';return false"><strong>' + esc(g.c.nom) + '</strong></a></td>'
              + '<td class="num mono" style="font-weight:600">' + eur(ca(g, mL)) + '</td><td class="num mono" style="color:var(--ink3)">' + eur(ca(g, mAv)) + '</td>'
              + '<td class="num mono">' + reg(g) + '</td>'
              + '<td>' + (f.statut === 'encourse' ? '<span class="tag ok">en course · ' + f.nbMois + ' mois</span>' : f.statut === 'sorti' ? '<span class="tag mute">sorti en ' + monthLabel(f.rate) + '</span>' : '<span class="tag mute">—</span>') + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="empty"><p>Aucun client dans cette liste.</p></div>')
      + '</div>';

    /* 4. Primes */
    var pa = conf('primeActifs', y), pf = conf('primeFidele', y), dis = RO ? ' disabled' : '';
    var itin = personnes().filter(prime).filter(function(p){ return G.some(function(g){ return g.com === p.id; }); });
    var champs = function(pre, c, p){ var cc = c.coms[p.id] || {};
      return '<div><label class="f">' + esc(p.nom) + ' — ' + (pre === 'pa' ? 'cible (clients actifs / mois)' : 'nombre de clients fidélisés visé') + '</label><input type="number" min="0" id="' + pre + '_c_' + p.id + '" value="' + esc(cc.cible || '') + '" placeholder="à définir"' + dis + '></div>'
        + '<div><label class="f">' + esc(p.nom) + ' — montant (€)</label><input type="number" min="0" id="' + pre + '_m_' + p.id + '" value="' + esc(cc.montant || '') + '" placeholder="à définir"' + dis + '></div>'; };
    var resActifs = itin.map(function(p){
      var cc = pa.coms[p.id] || {}, ci = nb(cc.cible), mo = nb(cc.montant);
      return '<tr><td><strong>' + esc(p.nom) + '</strong></td>' + ms.map(function(m){
        if(!estJuge(m, p.id)) return '<td class="num hint">' + (m < curMonth() ? 'import ?' : '—') + '</td>';
        var v = actifsMois(p.id, m, y);
        if(ci === null || mo === null) return '<td class="num mono">' + v + '</td>';
        var pr = calcPrime(p.id, m), ok = v >= ci;
        return '<td class="num mono" title="' + v + ' actifs / cible ' + ci + (pr.gateActif ? ' · porte CA ' + (pr.gateOk ? 'franchie' : 'non franchie') : '') + '" style="color:' + (ok && pr.gateOk ? 'var(--ok)' : ok ? 'var(--warn)' : 'var(--bad)') + ';font-weight:600">' + v + (pa.actif ? '<div class="hint">' + (ok && pr.gateOk ? eur(mo) : '0 €') + '</div>' : '') + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var resFid = itin.map(function(p){
      var r = primeFidele(p.id, y);
      return '<tr><td><strong>' + esc(p.nom) + '</strong></td><td class="num mono" style="font-weight:700">' + r.compte + '</td><td class="num mono">' + (r.cible !== null ? r.cible : '—') + '</td>'
        + '<td class="num mono" style="color:var(--ink3)">' + r.sortis + '</td>'
        + '<td>' + (!r.porte.actif ? '<span class="tag mute">porte désactivée</span>' : r.porte.objCA ? '<span class="tag ' + (r.porte.ok ? 'ok' : 'bad') + '">' + pct(r.porte.val) + '</span>' : '<span class="tag bad">objectif non saisi</span>') + '</td>'
        + '<td class="num mono" style="color:var(--acc2);font-weight:700">' + (r.prime === null ? '<span class="tag mute">' + (r.actif ? 'à définir' : 'désactivée') + '</span>' : eur(r.prime) + (r.fini ? '' : '<div class="hint">si l\'année finissait ici</div>')) + '</td></tr>';
    }).join('');
    var primes = '<div class="card"><div class="card-h"><div><div class="eyebrow">Primes ' + y + '</div><h3>Prime clients actifs (mensuelle)</h3></div>'
      + '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="pa_actif" style="width:auto"' + (pa.actif ? ' checked' : '') + dis + '> Activée</label></div>'
      + '<p class="hint" style="margin-bottom:10px">Tout ou rien : chaque mois, si le portefeuille compte au moins la cible de clients à ≥ ' + eur(s) + ', le montant est dû — à condition que l\'objectif CA du mois soit atteint (porte des primes). Elle s\'ajoute aux critères de l\'onglet Primes.</p>'
      + '<div class="grid g4">' + itin.map(function(p){ return champs('pa', pa, p); }).join('') + '</div>'
      + '<div class="tw" style="margin-top:12px"><table><thead><tr><th>Clients actifs ' + y + '</th>' + ms.map(function(m){ return '<th class="num">' + monthLabel(m).split(' ')[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + resActifs + '</tbody></table></div>'
      + '<p class="hint" style="margin-top:6px">Vert : cible atteinte et porte CA franchie · orange : cible atteinte, porte non franchie · rouge : cible manquée.</p>'
      + '</div>'
      + '<div class="card"><div class="card-h"><div><div class="eyebrow">Primes ' + y + '</div><h3>Prime clients fidélisés (annuelle, exceptionnelle)</h3></div>'
      + '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="pf_actif" style="width:auto"' + (pf.actif ? ' checked' : '') + dis + '> Activée</label></div>'
      + '<p class="hint" style="margin-bottom:10px">Tout ou rien, en fin d\'année : nombre de clients ayant commandé au moins ' + eur(s) + ' chaque mois depuis leur 1re commande à ' + eur(s) + ' de ' + y + ', sans aucun mois raté jusqu\'en décembre. Due si l\'objectif CA annuel est atteint.</p>'
      + '<div class="grid g4">' + itin.map(function(p){ return champs('pf', pf, p); }).join('')
      + '<div><label class="f">Nombre de mois minimum (facultatif)</label><input type="number" min="0" max="12" id="pf_min" value="' + esc(pf.minMois || '') + '" placeholder="aucun"' + dis + '></div></div>'
      + '<div class="tw" style="margin-top:12px"><table><thead><tr><th>Portefeuille</th><th class="num">Fidélisés (en course)</th><th class="num">Visé</th><th class="num">Sortis</th><th>Objectif CA ' + y + '</th><th class="num">Prime</th></tr></thead><tbody>' + resFid + '</tbody></table></div>'
      + (RO ? '' : '<div class="btnrow" style="margin-top:12px"><button class="btn" onclick="caEnregistrerPrimes()">Enregistrer les deux primes</button></div>')
      + '</div>';

    return '<div class="card"><div class="card-h"><div><div class="eyebrow">Exercice ' + y + '</div><h3>Clients actifs</h3></div>'
      + '<div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><div><label class="f">Portefeuille</label><select style="width:auto" onchange="caSet(\'com\',this.value)"><option value="">Tous</option>'
      + pers.map(function(p){ return '<option value="' + p.id + '"' + (p.id === S.com ? ' selected' : '') + '>' + esc(p.nom) + '</option>'; }).join('') + '</select></div>'
      + '<div><label class="f">Seuil (€ / mois)</label><div style="display:flex;gap:6px"><input id="ca_seuil" type="number" min="0" style="width:90px" value="' + s + '"' + dis + '>' + (RO ? '' : '<button class="btn sm" onclick="caSeuil()">OK</button>') + '</div></div></div></div>'
      + '<p class="hint">Un client est <strong>actif</strong> un mois donné s\'il a commandé au moins ' + eur(s) + ' ce mois-là (toutes ses fiches et l\'historique compta confondus). Il peut redevenir actif plus tard. ' + yP + ' est calculé sur les clients du portefeuille ' + y + ' (périmètre constant). Le mois en cours n\'est jugé qu\'une fois clos.</p></div>'
      + '<div class="card"><div class="card-h"><h3>Mois par mois · ' + y + ' face à ' + yP + '</h3><span class="hint">' + y + ' · ' + yP + ' · écart</span></div>'
      + '<div class="tw"><table><thead><tr><th>Mois</th>' + vis.map(enTete).join('') + '</tr></thead><tbody>' + lignes + '</tbody><tfoot>' + pied + '</tfoot></table></div></div>'
      + prep + liste + primes;
  };
})();
