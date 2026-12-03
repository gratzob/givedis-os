/* =====================================================================
   GIVEDIS OS — Alertes de cohérence (bandeau du tableau de bord)
   Signale ce qui peut fausser les chiffres et les primes :
   • chiffres compta du mois écoulé pas importés (ou incomplets) ;
   • saisie hebdo en retard ;
   • écart important entre la dernière saisie et la compta d'un mois clos ;
   • marge à 0 € avec du CA, ou taux de marge saisi « rond » (estimation ?) ;
   • objectifs annuels non saisis (exercice en cours, et l'an prochain en fin d'année).
   Le bandeau disparaît quand tout est en ordre. Une alerte peut être ignorée
   (DB.settings.alertesIgnorees). Masqué en consultation (lecture seule).
   Lecture seule sur les chiffres : ce module ne modifie aucune donnée.
   ===================================================================== */
(function(){
  'use strict';
  if(typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('alertes.js : GIVEDIS OS introuvable'); return; }
  if(window.GOS_RO) return;

  var OUVERT = false;
  function ignorees(){ DB.settings = DB.settings || {}; DB.settings.alertesIgnorees = DB.settings.alertesIgnorees || {}; return DB.settings.alertesIgnorees; }
  function personnes(){
    return DB.commerciaux.filter(function(c){ return c.actif !== false && c.id !== (window.HIST && HIST.COM); });
  }
  function moisAvant(mk, n){ var d = new Date(+mk.slice(0,4), +mk.slice(5,7) - 1 - n, 1); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'); }
  function joursEntre(a, b){ return Math.round((new Date(b) - new Date(a)) / 86400000); }
  function noms(l){ return l.map(function(c){ return c.nom; }).join(', '); }

  function calculer(){
    var A = [], auj = todayISO(), mk = curMonth(), jour = +auj.slice(8,10), y = auj.slice(0,4);
    var tous = personnes(), itin = tous.filter(function(c){ return !suiviSeul(c); });

    /* 1. Compta du mois écoulé */
    var pm = moisAvant(mk, 1);
    if(jour >= 5){
      var manque = tous.filter(function(c){ return etatOfficiel(officiel(c.id, pm), pm) !== 'definitif'; });
      if(manque.length) A.push({k:'compta|' + pm, niv:'bad', txt:'Chiffres compta de ' + monthLabel(pm) + ' pas importés ou incomplets : ' + noms(manque) + '.',
        info:'Tant que le mois n\'est pas importé en entier, ses chiffres et ses primes reposent sur la saisie hebdo.', go:['data','compta'], btn:'Importer'});
    }

    /* 2. Saisie hebdo en retard (itinérants) — le mois en cours n'a pas encore de compta complète */
    if(jour >= 8){
      itin.forEach(function(c){
        if(etatOfficiel(officiel(c.id, mk), mk) === 'definitif') return;
        var s = saisieRetenue(c.id, mk), der = s ? arreteSaisie(s) : null;
        if(!der) A.push({k:'saisie|' + c.id + '|' + mk, niv:'warn', txt:'Aucune saisie hebdo de ' + c.nom + ' en ' + monthLabel(mk) + '.', go:['performance','semaine'], btn:'Saisir'});
        else if(joursEntre(der, auj) > 9) A.push({k:'saisie|' + c.id + '|' + der, niv:'warn', txt:'Dernière saisie hebdo de ' + c.nom + ' arrêtée au ' + der.split('-').reverse().join('/') + ' (' + joursEntre(der, auj) + ' jours).', go:['performance','semaine'], btn:'Saisir'});
      });
    }

    /* 3. Écart saisie / compta sur les 3 derniers mois clos (saisie arrêtée en fin de mois seulement) */
    [1, 2, 3].forEach(function(n){
      var m = moisAvant(mk, n);
      itin.forEach(function(c){
        var o = officiel(c.id, m); if(etatOfficiel(o, m) !== 'definitif' || o.ca == null || !+o.ca) return;
        var s = saisieRetenue(c.id, m); if(!s) return;
        if(joursEntre(arreteSaisie(s), finDeMois(m)) > 4) return;          /* saisie trop tôt : pas comparable */
        var e = ((+s.ca || 0) - (+o.ca)) / (+o.ca) * 100;
        if(Math.abs(e) >= 10) A.push({k:'ecart|' + c.id + '|' + m, niv:'info',
          txt:c.nom + ', ' + monthLabel(m) + ' : la dernière saisie (' + eur(+s.ca || 0) + ') s\'écarte de ' + (e > 0 ? '+' : '') + Math.round(e) + ' % de la compta (' + eur(+o.ca) + ').',
          info:'C\'est la compta qui fait foi ; l\'écart peut révéler une saisie à corriger les prochains mois.', go:['performance','officiels'], btn:'Voir'});
      });
    });

    /* 4. Marge suspecte sur l'exercice */
    monthsOfYear(y).filter(function(m){ return m <= mk; }).forEach(function(m){
      itin.forEach(function(c){
        var cm = chiffreMois(c.id, m); if(!(cm.ca > 0)) return;
        if(!(cm.marge > 0)) A.push({k:'marge0|' + c.id + '|' + m, niv:'bad', txt:c.nom + ', ' + monthLabel(m) + ' : ' + eur(cm.ca) + ' de CA mais aucune marge (source : ' + cm.source + ').',
          info:'Le taux de marge du mois, du cumul et la prime marge sont faussés.', go:['performance', cm.source === 'saisie' ? 'semaine' : 'officiels'], btn:'Corriger'});
        else if(cm.source === 'saisie'){
          var t = cm.marge / cm.ca * 100;
          if(Math.abs(t - Math.round(t)) < 0.01) A.push({k:'rond|' + c.id + '|' + m, niv:'warn', txt:c.nom + ', ' + monthLabel(m) + ' : marge saisie à ' + Math.round(t) + ' % tout rond (' + eur(cm.marge) + ' sur ' + eur(cm.ca) + ').',
            info:'Probablement une estimation : la marge réelle arrivera avec l\'import compta.', go:['performance','semaine'], btn:'Voir'});
        }
      });
    });

    /* 5. Objectifs annuels */
    var sansObj = itin.filter(function(c){ return !(+objAn(c.id, y).ca > 0); });
    if(sansObj.length) A.push({k:'obj|' + y, niv:'bad', txt:'Objectif annuel ' + y + ' non saisi : ' + noms(sansObj) + '.', info:'Sans objectif, la porte CA n\'est jamais franchie : aucune prime n\'est due.', go:['pilotage','objectifs'], btn:'Saisir'});
    if(+mk.slice(5,7) >= 11){
      var yS = String(+y + 1), sansS = itin.filter(function(c){ return !(+objAn(c.id, yS).ca > 0); });
      if(sansS.length) A.push({k:'obj|' + yS, niv:'info', txt:'Objectifs ' + yS + ' pas encore saisis : ' + noms(sansS) + '.', go:['pilotage','objectifs'], btn:'Préparer'});
    }

    var ign = ignorees();
    var vis = A.filter(function(a){ return !ign[a.k]; });
    var ordre = {bad:0, warn:1, info:2};
    vis.sort(function(a, b){ return ordre[a.niv] - ordre[b.niv]; });
    return {vis: vis, nbIgn: A.length - vis.length};
  }

  function bandeau(){
    var r; try{ r = calculer(); }catch(e){ console.warn('alertes', e); return ''; }
    if(!r.vis.length) return r.nbIgn ? '<div class="hint" style="margin-bottom:10px;text-align:right">' + r.nbIgn + ' alerte' + (r.nbIgn > 1 ? 's' : '') + ' ignorée' + (r.nbIgn > 1 ? 's' : '') + ' · <a href="#" onclick="alReinit();return false">les réafficher</a></div>' : '';
    var nb = {bad:0, warn:0, info:0}; r.vis.forEach(function(a){ nb[a.niv]++; });
    var coul = nb.bad ? 'var(--bad)' : nb.warn ? 'var(--warn)' : 'var(--info)';
    var liste = (OUVERT ? r.vis : r.vis.slice(0, 3)).map(function(a, i){
      return '<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid var(--line)">'
        + '<span class="tag ' + (a.niv === 'bad' ? 'bad' : a.niv === 'warn' ? 'warn' : 'info') + '" style="flex:none">' + (a.niv === 'bad' ? 'à corriger' : a.niv === 'warn' ? 'à vérifier' : 'info') + '</span>'
        + '<div style="flex:1"><div>' + esc(a.txt) + '</div>' + (a.info ? '<div class="hint">' + esc(a.info) + '</div>' : '') + '</div>'
        + (a.go ? '<button class="btn sm" style="flex:none" onclick="go(\'' + a.go[0] + '\',\'' + a.go[1] + '\')">' + a.btn + '</button>' : '')
        + '<button class="btn ghost sm" style="flex:none" title="Ne plus afficher cette alerte" onclick="alIgnorer(\'' + a.k.replace(/'/g, "\\'") + '\')">Ignorer</button></div>';
    }).join('');
    return '<div class="card" style="border-left:4px solid ' + coul + ';margin-bottom:16px">'
      + '<div class="card-h" style="margin-bottom:4px"><div><div class="eyebrow">Contrôle des chiffres</div><h3>' + r.vis.length + ' point' + (r.vis.length > 1 ? 's' : '') + ' à regarder</h3></div>'
      + '<span class="hint">' + [nb.bad ? nb.bad + ' à corriger' : '', nb.warn ? nb.warn + ' à vérifier' : '', nb.info ? nb.info + ' info' : ''].filter(Boolean).join(' · ') + '</span></div>'
      + liste
      + (r.vis.length > 3 ? '<div style="padding-top:8px;border-top:1px solid var(--line)"><a href="#" onclick="alBasculer();return false">' + (OUVERT ? 'Réduire' : 'Voir les ' + r.vis.length + ' points') + '</a></div>' : '')
      + (r.nbIgn ? '<div class="hint" style="margin-top:6px">' + r.nbIgn + ' ignorée' + (r.nbIgn > 1 ? 's' : '') + ' · <a href="#" onclick="alReinit();return false">réafficher</a></div>' : '')
      + '</div>';
  }

  window.alIgnorer = function(k){ ignorees()[k] = todayISO(); save(); render(); };
  window.alReinit = function(){ DB.settings.alertesIgnorees = {}; save(); render(); };
  window.alBasculer = function(){ OUVERT = !OUVERT; render(); };
  window.alertesCoherence = function(){ return calculer().vis; };

  var orig = VIEWS['pilotage:dashboard'];
  if(typeof orig === 'function'){
    VIEWS['pilotage:dashboard'] = function(){ return bandeau() + orig.apply(this, arguments); };
  }
})();
