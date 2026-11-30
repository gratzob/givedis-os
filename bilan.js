/* =====================================================================
   GIVEDIS OS — Onglet « Bilan annuel » (Pilotage)
   À charger APRÈS ecart-detail.js (utilise window.ecartDonnees).
   Bilan de l'exercice en cours face à l'année précédente, pour chaque
   commercial, le magasin et la vue d'ensemble :
   • synthèse, atterrissage, trimestres ;
   • d'où vient l'écart sur l'année (escalier) et MOIS PAR MOIS, avec la
     liste des clients qui le font et leur nature (décalage de commande,
     décroché, perdu, baisse ponctuelle ou de fond…) ;
   • classement clients, clients à relancer, activité, conclusion ;
   • export PDF : un par commercial, un pour le magasin.
   Mêmes règles que le tableau de bord (périmètre constant, base égale,
   mois en cours au même stade, imports non comptés exclus).
   Lecture seule : ce module n'enregistre rien.
   ===================================================================== */
(function(){
  'use strict';
  if(typeof NAV === 'undefined' || typeof VIEWS === 'undefined' || typeof DB === 'undefined'){
    console.warn('bilan.js : GIVEDIS OS introuvable'); return;
  }

  /* ---------- Onglet ---------- */
  var tabs = NAV.pilotage.tabs;
  if(!tabs.some(function(t){ return t.id === 'bilan'; })){
    var iA = tabs.findIndex(function(t){ return t.id === 'analyse'; });
    tabs.splice(iA >= 0 ? iA + 1 : tabs.length, 0, {id:'bilan', label:'Bilan annuel'});
  }

  /* ---------- Outils ---------- */
  var S = {com: null, filtre: '', q: '', open: null, tri: 'ecart'};
  var LAST = null;
  var sum = function(a){ return a.reduce(function(s, x){ return s + (+x || 0); }, 0); };
  var eurS = function(v){ return (v >= 0 ? '+' : '−') + eur(Math.abs(v)); };
  var col = function(v){ return 'color:var(--' + (v >= 0 ? 'ok' : 'bad') + ');font-weight:600'; };
  var court = function(m){ return monthLabel(m).split(' ')[0]; };
  var js = function(v){ return esc(JSON.stringify(v)); };
  var nz = function(v){ return Math.abs(v) >= 0.5; };
  var fracS = function(com, m){ try{ return fracStade(com, m); }catch(e){ return 1; } };
  var estComptoir = function(nom){ var k = normKey(nom); return k.indexOf('comptant') >= 0 && k.indexOf('comptoir') >= 0; };

  var LBL = {perdu:'Clients perdus', baisse:'En baisse', stable:'Stables', hausse:'En hausse', nouveau:'Nouveaux clients', autre:'Commandes chez des clients d\'autres portefeuilles'};
  var LBLC = {perdu:'Perdu', baisse:'En baisse', stable:'Stable', hausse:'En hausse', nouveau:'Nouveau', autre:'Autre portefeuille'};
  var CLS = {perdu:'bad', baisse:'bad', stable:'mute', hausse:'ok', nouveau:'info', autre:'mute'};
  var NAT = {decalage:'info', decroche:'bad', perdu:'bad', fond:'bad', ponctuelle:'warn', nouveau:'info', rattrapage:'ok', hausseFond:'ok', haussePonct:'ok', horsSaison:'ok', autre:'mute', cours:'mute'};

  function personnes(){ return DB.commerciaux.filter(function(c){ return c.actif !== false; }); }
  /* Vue d'ensemble : toute l'équipe active (commerciaux + magasin), quel que soit le filtre d'équipe. */
  function equipeVue(){ return personnes(); }
  function statutAn(P, N, autre){
    if(autre) return 'autre';
    if(!nz(P) && nz(N)) return 'nouveau';
    if(nz(P) && !nz(N)) return 'perdu';
    if(!nz(P)) return 'stable';
    var v = (N - P) / P * 100;
    return v > 5 ? 'hausse' : v < -5 ? 'baisse' : 'stable';
  }

  /* ======================================================================
     Calcul
     ====================================================================== */
  function calcul(coms){
    var y = String(YEAR), yP = String(+y - 1), ref = dashMonth();
    var ms = monthsOfYear(y).filter(function(m){ return m <= ref; });
    var C = {};
    var mois = ms.map(function(m, i){
      var mP = yP + m.slice(4), D = null;
      try{ D = window.ecartDonnees(coms, m); }catch(e){ console.error(e); }
      if(!D) D = {rows: [], tot: {n:0, p:0}, reste: 0, nonDetail: true, frac: 1, avecHist: false};
      var mgN = 0, mgP = 0, dont = 0, nvx = 0, nvxP = 0;
      coms.forEach(function(com){
        var f = fracS(com, m), sC = statsC(com, m), sP = statsN1(com, mP);
        mgN += sC.marge; mgP += sP.marge * f; dont += sC.dontAutres || 0;
        try{ nvx += stats(com, m).nouveaux; nvxP += stats(com, mP).nouveaux; }catch(e){}
      });
      if(coms.length > 1 && window.HIST && HIST.interne && perimetreConstant(yP)){
        var it = HIST.interne(coms, m); mgN -= it.marge; mgP -= it.marge * D.frac; dont -= it.ca;
      }
      /* Mois sans détail client (saisie hebdo, import en attente ou non compté) : l'écart du mois
         n'est pas réparti sur les clients, il reste en bloc « mois sans détail client ». */
      var sansDetail = !!D.nonDetail;
      var rows = sansDetail ? [] : D.rows.filter(function(r){ return nz(r.n) || nz(r.p); });
      rows.forEach(function(r){
        var autre = r.statut === 'autre', key = r.id + '|' + r.com + (autre ? '|a' : '');
        var c = C[key] || (C[key] = {key: key, id: r.id, nom: r.nom, com: r.com, proprio: r.proprio, autre: autre,
          n: ms.map(function(){ return 0; }), p: ms.map(function(){ return 0; }), e: ms.map(function(){ return 0; }), autres: {}});
        c.n[i] += r.n; c.p[i] += r.p; c.e[i] += r.ecart;
        (r.autres || []).forEach(function(a){ c.autres[a.com] = (c.autres[a.com] || 0) + a.ca; });
      });
      return {m: m, mP: mP, i: i, n: D.tot.n, p: D.tot.p, ecart: D.tot.n - D.tot.p, mgN: mgN, mgP: mgP, dont: dont,
        nvx: nvx, nvxP: nvxP, reste: sansDetail ? 0 : D.reste, sansDetail: sansDetail, frac: D.frac, cours: m === curMonth() || D.frac < 1,
        inc: !!D.nonDetail, avecHist: D.avecHist};
    });
    var connu = function(j){ return mois[j] && !mois[j].cours && !mois[j].inc; };
    mois.forEach(function(M){ M.sansDetailEcart = M.sansDetail ? M.ecart : 0; });

    /* Clients : totaux de l'année et statut */
    var clients = Object.keys(C).map(function(k){
      var c = C[k]; c.N = sum(c.n); c.P = sum(c.p); c.E = sum(c.e);
      c.statut = statutAn(c.P, c.N, c.autre);
      c.var = !c.autre && nz(c.P) ? c.E / c.P * 100 : null;
      var der = -1; c.n.forEach(function(v, j){ if(nz(v) && connu(j)) der = j; }); c.der = der;
      c.dontTot = sum(Object.keys(c.autres).map(function(a){ return c.autres[a]; }));
      return c;
    });

    /* Nature de l'écart d'un client sur un mois */
    function nature(c, i){
      var n = c.n[i], p = c.p[i], e = c.e[i];
      if(c.autre) return {k:'autre', t:'commande hors portefeuille'};
      if(!connu(i)) return {k:'cours', t:'mois en cours / détail incomplet'};
      if(e < 0){
        if(!nz(n)){
          for(var j = i + 1; j < mois.length; j++) if(connu(j) && nz(c.n[j])) return {k:'decalage', t:'décalage : a racheté en ' + court(mois[j].m)};
          for(var k = i - 1; k >= 0; k--) if(nz(c.n[k])) return {k:'decroche', t:'plus d\'achat depuis ' + court(mois[k].m)};
          return {k:'perdu', t:'aucun achat en ' + y};
        }
        return c.E < 0 ? {k:'fond', t:'baisse de fond (' + (c.var === null ? '—' : fmtV(c.var)) + ' sur l\'année)'}
                       : {k:'ponctuelle', t:'baisse ponctuelle (année en hausse)'};
      }
      if(!nz(p)){
        if(i > 0 && connu(i - 1) && !nz(c.n[i - 1]) && nz(c.p[i - 1])) return {k:'rattrapage', t:'rattrapage du mois précédent'};
        return !nz(c.P) ? {k:'nouveau', t:'nouveau client'} : {k:'horsSaison', t:'achat inhabituel ce mois'};
      }
      if(i > 0 && connu(i - 1) && c.e[i - 1] < 0 && !nz(c.n[i - 1])) return {k:'rattrapage', t:'rattrapage du mois précédent'};
      return c.E >= 0 ? {k:'hausseFond', t:'hausse de fond (' + (c.var === null ? '—' : fmtV(c.var)) + ' sur l\'année)'}
                      : {k:'haussePonct', t:'hausse ponctuelle (année en baisse)'};
    }

    /* Concentration : combien de clients font 80 % d'une somme d'écarts négatifs */
    function concentration(liste){
      var neg = liste.filter(function(x){ return x.v < 0; }).sort(function(a, b){ return a.v - b.v; });
      var tot = sum(neg.map(function(x){ return x.v; })), cum = 0, k = 0;
      while(k < neg.length && cum > tot * 0.8){ cum += neg[k].v; k++; }
      return {nb: k, total: tot, sur: neg.length, liste: neg};
    }

    /* Justification mois par mois */
    mois.forEach(function(M){
      var lignes = clients.filter(function(c){ return nz(c.n[M.i]) || nz(c.p[M.i]); }).map(function(c){
        return {c: c, n: c.n[M.i], p: c.p[M.i], v: c.e[M.i], nat: nature(c, M.i)};
      }).sort(function(a, b){ return Math.abs(b.v) - Math.abs(a.v); });
      M.lignes = lignes;
      M.baisses = sum(lignes.filter(function(l){ return l.v < 0; }).map(function(l){ return l.v; }));
      M.hausses = sum(lignes.filter(function(l){ return l.v > 0; }).map(function(l){ return l.v; }));
      M.conc = concentration(lignes);
      M.parNat = {};
      lignes.forEach(function(l){ var o = M.parNat[l.nat.k] || (M.parNat[l.nat.k] = {nb:0, v:0}); o.nb++; o.v += l.v; });
      M.texte = texteMois(M, y);
    });

    /* Escalier annuel */
    var groupes = ['perdu','baisse','stable','hausse','nouveau','autre'].map(function(s){
      var l = clients.filter(function(c){ return c.statut === s; });
      return {s: s, nb: l.length, v: sum(l.map(function(c){ return c.E; })), N: sum(l.map(function(c){ return c.N; })), P: sum(l.map(function(c){ return c.P; }))};
    });
    var T = {
      n: sum(mois.map(function(M){ return M.n; })), p: sum(mois.map(function(M){ return M.p; })),
      mgN: sum(mois.map(function(M){ return M.mgN; })), mgP: sum(mois.map(function(M){ return M.mgP; })),
      dont: sum(mois.map(function(M){ return M.dont; })), reste: sum(mois.map(function(M){ return M.reste; })),
      sansDetail: sum(mois.map(function(M){ return M.sansDetailEcart; })),
      moisSansDetail: mois.filter(function(M){ return M.sansDetail && (nz(M.n) || nz(M.p)); }).map(function(M){ return M.m; }),
      nvx: sum(mois.map(function(M){ return M.nvx; })), nvxP: sum(mois.map(function(M){ return M.nvxP; }))
    };
    T.ecart = T.n - T.p;
    var own = clients.filter(function(c){ return !c.autre; });
    T.actifsN = own.filter(function(c){ return nz(c.N); }).length;
    T.actifsP = own.filter(function(c){ return nz(c.P); }).length;
    T.moyN = T.actifsN ? sum(own.map(function(c){ return c.N; })) / T.actifsN : 0;
    T.moyP = T.actifsP ? sum(own.map(function(c){ return c.P; })) / T.actifsP : 0;
    T.conc = concentration(clients.map(function(c){ return {c: c, v: c.E}; }));

    /* Atterrissage */
    var att = null;
    try{
      var tr = coms.map(function(c){ return trajCom(c, y, true); });
      var k = trajKpi(tr.length > 1 ? trajFusion(tr, y) : tr[0]);
      var it2 = coms.length > 1 && typeof interneYtd === 'function' ? interneYtd(coms, y, 12) : {ca:0};
      att = {N: k.atterrissage - it2.ca, P: k.totalP - it2.ca, etat: k.etat};
    }catch(e){ console.warn('bilan atterrissage', e); }

    /* Trimestres */
    var trim = [0,1,2,3].map(function(q){
      var l = mois.filter(function(M){ return Math.floor(M.i / 3) === q; });
      return {q: q + 1, n: sum(l.map(function(M){ return M.n; })), p: sum(l.map(function(M){ return M.p; })), nb: l.length, cours: l.some(function(M){ return M.cours; })};
    }).filter(function(t){ return t.nb; });

    /* Clients à relancer : perdus ou décrochés (achetaient après leur dernier achat de l'année) */
    var dernierConnu = -1; mois.forEach(function(M){ if(connu(M.i)) dernierConnu = M.i; });
    var relances = own.filter(function(c){ return nz(c.P); }).map(function(c){
      var manque = 0, depuis = c.der;
      for(var j = c.der + 1; j <= dernierConnu; j++) manque += c.p[j];
      return {c: c, manque: manque, depuis: depuis};
    }).filter(function(r){ return r.manque >= 100 && (r.depuis < 0 || dernierConnu - r.depuis >= 2); })
      .sort(function(a, b){ return b.manque - a.manque; });

    /* Activité terrain (commerciaux) */
    var auj = todayISO();
    var vis = DB.visites.filter(function(v){ return v.date && coms.indexOf(v.commercial) >= 0 && v.date.slice(0,4) === y && v.date.slice(0,10) <= auj; });
    var resOk = ['Commande','Prise de commande','Vente'], resDev = ['Devis émis','Devis établi'];
    var act = {
      visites: vis.length,
      prosp: vis.filter(function(v){ try{ return estVisiteProspection(v); }catch(e){ return v.type === 'Prospection'; } }).length,
      devis: vis.filter(function(v){ return resDev.indexOf(v.resultat) >= 0; }).length,
      cdes: vis.filter(function(v){ return resOk.indexOf(v.resultat) >= 0; }).length,
      montantDevis: sum(vis.map(function(v){ return v.montantDevis; })),
      montantCdes: sum(vis.map(function(v){ return v.montantCommande; })),
      parMois: mois.map(function(M){ return vis.filter(function(v){ return v.date.slice(0,7) === M.m; }).length; }),
      clientsVus: Object.keys(vis.reduce(function(o, v){ if(v.clientId) o[v.clientId] = 1; return o; }, {})).length
    };
    act.transfo = act.visites ? act.cdes / act.visites * 100 : null;

    /* Magasin : comptoir et commandes des commerciaux chez ses clients */
    var comptoir = own.filter(function(c){ return estComptoir(c.nom); });
    var mag = {
      compN: sum(comptoir.map(function(c){ return c.N; })), compP: sum(comptoir.map(function(c){ return c.P; })),
      parCom: {}, clientsDont: own.filter(function(c){ return c.dontTot; }).sort(function(a, b){ return b.dontTot - a.dontTot; })
    };
    own.forEach(function(c){ Object.keys(c.autres).forEach(function(a){ mag.parCom[a] = (mag.parCom[a] || 0) + c.autres[a]; }); });

    var R = {coms: coms, y: y, yP: yP, ref: ref, mois: mois, clients: clients, groupes: groupes, T: T, att: att, trim: trim,
      relances: relances, act: act, mag: mag, dernierConnu: dernierConnu,
      magasin: coms.every(function(c){ try{ return suiviSeul(c); }catch(e){ return false; } }),
      nom: coms.length > 1 ? 'Vue d\'ensemble' : whoName(coms[0])};
    R.periode = periode(R);
    R.conclusion = conclusion(R);
    return R;
  }

  function fmtV(v){ return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('fr-FR', {maximumFractionDigits:1}) + ' %'; }
  function periode(R){
    var cl = R.mois.filter(function(M){ return !M.cours; }), cours = R.mois.filter(function(M){ return M.cours; });
    var s = cl.length ? court(cl[0].m) + ' → ' + court(cl[cl.length - 1].m) + ' (mois clos)' : '';
    if(cours.length) s += (s ? ' + ' : '') + court(cours[0].m) + ' en cours, comparé à ' + R.yP + ' au même stade';
    return s;
  }

  function texteMois(M, y){
    if(!nz(M.n) && !nz(M.p)) return 'Pas de chiffre sur ce mois.';
    var t = court(M.m) + ' : ' + eurS(M.ecart) + (M.p ? ' (' + fmtV(evo(M.n, M.p)) + ')' : '') + '. ';
    if(M.sansDetail) return t + 'Pas encore de détail par client pour ce mois (saisie hebdo ou import compta en attente) : impossible de dire quels clients font l\'écart.';
    var neg = M.conc;
    if(neg.sur){
      t += 'Les baisses pèsent ' + eurS(M.baisses) + ' et les hausses ' + eurS(M.hausses) + '. ';
      t += (neg.nb <= 1 ? '1 client fait' : neg.nb + ' clients font') + ' 80 % de la baisse' + (neg.nb > 4 ? ' ; les principaux : ' : ' : ') +
        neg.liste.slice(0, Math.min(neg.nb, 4)).map(function(x){
          var l = M.lignes.find(function(z){ return z.c === x.c; });
          return x.c.nom + ' (' + eurS(x.v) + (l ? ', ' + l.nat.t : '') + ')';
        }).join(' ; ') + '.';
      var dec = M.parNat.decalage;
      if(dec && dec.v < 0) t += ' Dont ' + eurS(dec.v) + ' de simples décalages de commande (' + dec.nb + ' client' + (dec.nb > 1 ? 's' : '') + ' revenu' + (dec.nb > 1 ? 's' : '') + ' ensuite).';
    } else if(M.hausses) t += 'Aucun client en baisse ; hausses : ' + eurS(M.hausses) + '.';
    return t;
  }

  function conclusion(R){
    var forts = [], faibles = [], T = R.T, G = {};
    R.groupes.forEach(function(g){ G[g.s] = g; });
    var vEv = evo(T.n, T.p);
    if(vEv !== null && vEv >= 0) forts.push('CA en progression de ' + fmtV(vEv) + ' (' + eurS(T.ecart) + ') face à ' + R.yP + ' au même stade.');
    if(vEv !== null && vEv < 0) faibles.push('CA en recul de ' + fmtV(vEv) + ' (' + eurS(T.ecart) + ') face à ' + R.yP + ' au même stade.');
    var txN = T.n ? T.mgN / T.n * 100 : 0, txP = T.p ? T.mgP / T.p * 100 : 0;
    if(T.n && T.p){
      if(txN - txP >= 0.5) forts.push('Taux de marge en hausse : ' + pct(txN) + ' contre ' + pct(txP) + '.');
      else if(txP - txN >= 0.5) faibles.push('Taux de marge en baisse : ' + pct(txN) + ' contre ' + pct(txP) + '.');
    }
    var hs = R.clients.filter(function(c){ return c.statut === 'hausse' || c.statut === 'nouveau'; }).sort(function(a, b){ return b.E - a.E; }).slice(0, 3);
    if(hs.length) forts.push('Meilleures progressions : ' + hs.map(function(c){ return c.nom + ' ' + eurS(c.E); }).join(', ') + '.');
    if(G.nouveau && G.nouveau.nb) forts.push(G.nouveau.nb + ' nouveau' + (G.nouveau.nb > 1 ? 'x' : '') + ' client' + (G.nouveau.nb > 1 ? 's' : '') + ' qui apporte' + (G.nouveau.nb > 1 ? 'nt' : '') + ' ' + eur(G.nouveau.N) + '.');
    var bs = R.clients.filter(function(c){ return c.E < 0 && !c.autre; }).sort(function(a, b){ return a.E - b.E; }).slice(0, 3);
    if(bs.length) faibles.push('Plus fortes pertes : ' + bs.map(function(c){ return c.nom + ' ' + eurS(c.E); }).join(', ') + '.');
    if(G.perdu && G.perdu.nb) faibles.push(G.perdu.nb + ' client' + (G.perdu.nb > 1 ? 's' : '') + ' sans aucun achat en ' + R.y + ' (' + eurS(G.perdu.v) + ').');
    if(T.conc.sur && T.conc.nb && T.conc.nb <= 10) faibles.push('Pertes concentrées : ' + T.conc.nb + ' client' + (T.conc.nb > 1 ? 's font' : ' fait') + ' 80 % des baisses de l\'année.');
    var clos = R.mois.filter(function(M){ return !M.cours && M.p; });
    if(clos.length){
      var best = clos.slice().sort(function(a, b){ return b.ecart - a.ecart; })[0], worst = clos.slice().sort(function(a, b){ return a.ecart - b.ecart; })[0];
      if(best.ecart > 0) forts.push('Meilleur mois : ' + monthLabel(best.m) + ' (' + eurS(best.ecart) + ').');
      if(worst.ecart < 0) faibles.push('Mois le plus difficile : ' + monthLabel(worst.m) + ' (' + eurS(worst.ecart) + ').');
    }
    if(!R.magasin && R.act.visites && R.act.prosp) forts.push(R.act.prosp + ' visite' + (R.act.prosp > 1 ? 's' : '') + ' de prospection sur l\'année.');
    var rel = R.relances.slice(0, 3);
    var prio = rel.map(function(r){ return 'Relancer ' + r.c.nom + ' (' + eur(r.manque) + ' achetés en ' + R.yP + ' sur la même période, rien depuis ' + (r.depuis >= 0 ? court(R.mois[r.depuis].m) : 'janvier') + ').'; });
    return {forts: forts.slice(0, 4), faibles: faibles.slice(0, 4), prio: prio};
  }

  /* ======================================================================
     Écran
     ====================================================================== */
  function comsSel(){
    var ps = personnes();
    if(S.com === '__tous') return equipeVue().map(function(c){ return c.id; });
    if(!S.com || !ps.some(function(c){ return c.id === S.com; })) S.com = ps.length ? ps[0].id : '__tous';
    return S.com === '__tous' ? equipeVue().map(function(c){ return c.id; }) : [S.com];
  }

  window.bilanSet = function(k, v){
    S[k] = v; if(k === 'com'){ S.filtre = ''; S.q = ''; S.open = null; }
    if(k === 'q'){ var main = document.getElementById('bilanClients'); if(main){ main.innerHTML = tableClients(LAST); return; } }
    render();
  };
  window.bilanMois = function(i){ S.open = S.open === i ? null : i; render(); setTimeout(function(){ var el = document.getElementById('bMois' + i); if(el) el.scrollIntoView({behavior:'smooth', block:'start'}); }, 80); };
  window.bilanFiltre = function(s){ S.filtre = S.filtre === s ? '' : s; render(); setTimeout(function(){ var el = document.getElementById('bilanClientsCard'); if(el) el.scrollIntoView({behavior:'smooth', block:'start'}); }, 80); };

  var natTag = function(nat){ return '<span class="tag ' + (NAT[nat.k] || 'mute') + '">' + esc(nat.t) + '</span>'; };
  var lnk = function(c){ return '<a href="#" onclick="bilanClient(' + js(c.key) + ');return false">' + esc(c.nom) + '</a>'; };

  function kpi(lab, val, sub, cls){ return '<div class="kpi ' + (cls || 'info') + '"><div class="lab">' + lab + '</div><div class="val">' + val + '</div><div class="sub">' + (sub || '') + '</div></div>'; }

  function tableClients(R){
    if(!R) return '';
    var plusieurs = R.coms.length > 1;
    var l = R.clients.filter(function(c){ return !S.filtre || c.statut === S.filtre; })
      .filter(function(c){ return !S.q || normKey(c.nom).indexOf(normKey(S.q)) >= 0; })
      .sort(function(a, b){ return S.tri === 'n' ? b.N - a.N : S.tri === 'p' ? b.P - a.P : a.E - b.E; });
    var rows = l.slice(0, 500).map(function(c){
      var dont = c.dontTot ? '<div class="hint">dont ' + esc(Object.keys(c.autres).map(function(a){ return whoName(a) + ' ' + eur(c.autres[a]); }).join(', ')) + '</div>' : '';
      var chez = c.autre ? ' <span class="tag mute">client ' + esc(whoName(c.proprio)) + '</span>' : '';
      return '<tr><td>' + lnk(c) + chez + '</td>' + (plusieurs ? '<td>' + esc(whoName(c.com)) + '</td>' : '') +
        '<td class="num mono" style="color:var(--ink3)">' + (c.autre ? '—' : eur(c.P)) + '</td><td class="num mono">' + eur(c.N) + dont + '</td>' +
        '<td class="num mono" style="' + col(c.E) + '">' + eurS(c.E) + '</td><td>' + (c.var === null ? '<span class="tag mute">—</span>' : evoTag(c.var)) + '</td>' +
        '<td class="hint">' + (c.autre ? '—' : c.der >= 0 ? court(R.mois[c.der].m) : 'aucun') + '</td>' +
        '<td><span class="tag ' + CLS[c.statut] + '">' + LBLC[c.statut] + '</span></td></tr>';
    }).join('');
    return '<div class="tw" style="max-height:60vh;overflow:auto"><table><thead><tr><th>Client</th>' + (plusieurs ? '<th>Commercial</th>' : '') +
      '<th class="num"><a href="#" onclick="bilanSet(\'tri\',\'p\');return false">' + R.yP + '</a></th><th class="num"><a href="#" onclick="bilanSet(\'tri\',\'n\');return false">' + R.y + '</a></th>' +
      '<th class="num"><a href="#" onclick="bilanSet(\'tri\',\'ecart\');return false">Écart</a></th><th>Var.</th><th>Dernier achat</th><th>Statut</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8" class="hint" style="text-align:center;padding:14px">Aucun client</td></tr>') + '</tbody></table></div>' +
      (l.length > 500 ? '<p class="hint">500 premiers affichés sur ' + l.length + '.</p>' : '<p class="hint">' + l.length + ' client' + (l.length > 1 ? 's' : '') + ' · clic sur un client : son détail mois par mois ' + R.yP + ' / ' + R.y + '.</p>');
  }

  function detailMoisHtml(R, M){
    var plusieurs = R.coms.length > 1;
    var nats = Object.keys(M.parNat).sort(function(a, b){ return M.parNat[a].v - M.parNat[b].v; });
    var ligne = function(l){
      return '<tr><td>' + lnk(l.c) + '</td>' + (plusieurs ? '<td>' + esc(whoName(l.c.com)) + '</td>' : '') +
        '<td class="num mono" style="color:var(--ink3)">' + (l.c.autre ? '—' : eur(l.p)) + '</td><td class="num mono">' + eur(l.n) + '</td>' +
        '<td class="num mono" style="' + col(l.v) + '">' + eurS(l.v) + '</td><td>' + natTag(l.nat) + '</td></tr>';
    };
    var neg = M.lignes.filter(function(l){ return l.v < -0.5; }), pos = M.lignes.filter(function(l){ return l.v > 0.5; });
    var th = '<thead><tr><th>Client</th>' + (plusieurs ? '<th>Commercial</th>' : '') + '<th class="num">' + R.yP + (M.frac < 1 ? ' (même stade)' : '') + '</th><th class="num">' + R.y + '</th><th class="num">Écart</th><th>Nature</th></tr></thead>';
    return '<tr id="bMois' + M.i + '"><td colspan="9" style="background:var(--bg2);padding:14px">' +
      '<p style="margin:0 0 10px">' + esc(M.texte) + '</p>' +
      '<div class="btnrow" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">' + nats.map(function(k){
        var o = M.parNat[k]; return '<span class="tag ' + (NAT[k] || 'mute') + '">' + esc(NATL[k] || k) + ' · ' + o.nb + ' · ' + eurS(o.v) + '</span>';
      }).join('') + (nz(M.reste) ? '<span class="tag mute" title="Différence entre le chiffre officiel du mois et le détail client de la compta">non rattaché · ' + eurS(M.reste) + '</span>' : '') + '</div>' +
      '<div class="grid" style="gap:14px">' +
        '<div><div class="eyebrow" style="margin-bottom:6px">Ce qui fait baisser · ' + neg.length + ' client' + (neg.length > 1 ? 's' : '') + ' · ' + eurS(M.baisses) + '</div>' +
          '<div class="tw" style="max-height:50vh;overflow:auto"><table>' + th + '<tbody>' + (neg.map(ligne).join('') || '<tr><td colspan="6" class="hint">Aucun</td></tr>') + '</tbody></table></div></div>' +
        '<div><div class="eyebrow" style="margin-bottom:6px">Ce qui fait monter · ' + pos.length + ' client' + (pos.length > 1 ? 's' : '') + ' · ' + eurS(M.hausses) + '</div>' +
          '<div class="tw" style="max-height:50vh;overflow:auto"><table>' + th + '<tbody>' + (pos.map(ligne).join('') || '<tr><td colspan="6" class="hint">Aucun</td></tr>') + '</tbody></table></div></div>' +
      '</div></td></tr>';
  }
  var NATL = {decalage:'Décalage de commande', decroche:'Décroché', perdu:'Aucun achat dans l\'année', fond:'Baisse de fond', ponctuelle:'Baisse ponctuelle',
    nouveau:'Nouveau client', rattrapage:'Rattrapage', hausseFond:'Hausse de fond', haussePonct:'Hausse ponctuelle', horsSaison:'Achat inhabituel', autre:'Hors portefeuille', cours:'Mois en cours'};

  VIEWS['pilotage:bilan'] = function(){
    var coms = comsSel();
    if(!coms.length) return '<div class="card">' + emptyState('📊', 'Aucun commercial actif.') + '</div>';
    var R; try{ R = calcul(coms); }catch(e){ console.error(e); return '<div class="card"><p class="note warn">Bilan indisponible : ' + esc(e.message) + '</p></div>'; }
    LAST = R; window.__BILAN = R;
    var T = R.T, G = {}; R.groupes.forEach(function(g){ G[g.s] = g; });
    var ps = personnes(), hist = R.mois.some(function(M){ return M.avecHist; });
    var txN = T.n ? T.mgN / T.n * 100 : 0, txP = T.p ? T.mgP / T.p * 100 : 0;

    var choix = '<div class="btnrow" style="flex-wrap:wrap;gap:6px">' + ps.map(function(c){
      return '<button class="btn ' + (S.com === c.id ? '' : 'ghost ') + 'sm" onclick="bilanSet(\'com\',' + js(c.id) + ')">' + esc(c.nom) + '</button>';
    }).join('') + '<button class="btn ' + (S.com === '__tous' ? '' : 'ghost ') + 'sm" onclick="bilanSet(\'com\',\'__tous\')">Vue d\'ensemble</button></div>';

    var pdfBtns = S.com === '__tous'
      ? R.coms.map(function(c){ return '<button class="btn sm" onclick="bilanPdf(' + js(c) + ')">PDF ' + esc(whoName(c)) + '</button>'; }).join('')
      : '<button class="btn sm" onclick="bilanPdf(' + js(coms[0]) + ')">⬇ PDF ' + (R.magasin ? 'magasin' : esc(R.nom)) + '</button>';

    /* Synthèse */
    var syn = '<div class="grid g-auto" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">' +
      kpi('CA ' + R.y + ' à date', eur(T.n), T.dont ? 'dont ' + eur(T.dont) + (R.magasin ? ' de commandes des commerciaux chez ses clients' : ' chez des clients d\'autres portefeuilles') : R.periode, T.ecart >= 0 ? 'ok' : 'bad') +
      kpi('Écart vs ' + R.yP, eurS(T.ecart), evoTag(evo(T.n, T.p)) + ' · ' + R.yP + ' : ' + eur(T.p), T.ecart >= 0 ? 'ok' : 'bad') +
      kpi('Marge', eur(T.mgN), 'taux ' + pct(txN) + ' · ' + R.yP + ' : ' + eur(T.mgP) + ' (' + pct(txP) + ')', T.mgN >= T.mgP ? 'ok' : 'bad') +
      kpi('Clients acheteurs', num(T.actifsN), R.yP + ' : ' + num(T.actifsP) + ' · CA moyen ' + eur(T.moyN) + ' (' + eur(T.moyP) + ')', T.actifsN >= T.actifsP ? 'ok' : 'bad') +
      kpi('Nouveaux clients', num(G.nouveau.nb), eur(G.nouveau.N) + ' de CA · comptes ouverts : ' + num(T.nvx) + ' (' + R.yP + ' : ' + num(T.nvxP) + ')', 'info') +
      kpi('Clients perdus', num(G.perdu.nb), eurS(G.perdu.v) + ' · à relancer : ' + R.relances.length, G.perdu.nb ? 'bad' : 'ok') +
      (R.att ? kpi(R.att.etat === 'clos' ? 'CA de l\'année' : 'Atterrissage 31 déc.', eur(R.att.N), R.yP + ' complet : ' + eur(R.att.P) + ' ' + evoTag(evo(R.att.N, R.att.P)), R.att.N >= R.att.P ? 'ok' : 'bad') : '') +
      '</div>';

    /* Escalier */
    var esc8 = R.groupes.filter(function(g){ return g.nb; }).map(function(g){
      return '<div class="kpi ' + (g.v >= 0 ? 'ok' : 'bad') + '" style="cursor:pointer;' + (S.filtre === g.s ? 'outline:2px solid var(--accent,#4d9bff)' : '') + '" onclick="bilanFiltre(\'' + g.s + '\')">' +
        '<div class="lab">' + LBL[g.s] + '</div><div class="val">' + eurS(g.v) + '</div><div class="sub">' + g.nb + ' client' + (g.nb > 1 ? 's' : '') + (g.s === 'autre' ? ' · ' + eur(g.N) + ', neutre : compté aussi en ' + R.yP + ' (base égale)' : '') + '</div></div>';
    }).join('');
    var concTxt = T.conc.sur ? '<p class="hint" style="margin-top:10px"><strong>' + T.conc.nb + ' client' + (T.conc.nb > 1 ? 's font' : ' fait') + ' 80 % des baisses de l\'année</strong> (sur ' + T.conc.sur + ' clients en recul, ' + eurS(T.conc.total) + ') : ' +
      T.conc.liste.slice(0, Math.min(T.conc.nb, 8)).map(function(x){ return lnk(x.c) + ' ' + eurS(x.v); }).join(' · ') + '</p>' : '';

    /* Mois par mois */
    var mm = R.mois.map(function(M){
      var top = M.lignes.filter(function(l){ return l.v < -0.5; }).slice(0, 3);
      var ligne = '<tr style="cursor:pointer" onclick="bilanMois(' + M.i + ')"><td><strong>' + esc(monthLabel(M.m)) + '</strong>' + (M.cours ? ' <span class="tag mute">en cours</span>' : '') + '</td>' +
        '<td class="num mono">' + eur(M.n) + '</td><td class="num mono" style="color:var(--ink3)">' + eur(M.p) + '</td>' +
        '<td class="num mono" style="' + col(M.ecart) + '">' + eurS(M.ecart) + '</td><td>' + evoTag(evo(M.n, M.p)) + '</td>' +
        '<td class="num mono" style="color:var(--bad)">' + (M.baisses ? eurS(M.baisses) : '—') + '</td><td class="num mono" style="color:var(--ok)">' + (M.hausses ? eurS(M.hausses) : '—') + '</td>' +
        '<td class="hint">' + (top.map(function(l){ return esc(l.c.nom) + ' ' + eurS(l.v); }).join(' · ') || '—') + '</td>' +
        '<td>' + (S.open === M.i ? '▲' : '▼') + '</td></tr>';
      return ligne + (S.open === M.i ? detailMoisHtml(R, M) : '');
    }).join('');

    /* Trimestres */
    var tri = '<div class="tw"><table><thead><tr><th>Trimestre</th><th class="num">' + R.y + '</th><th class="num">' + R.yP + '</th><th class="num">Écart</th><th>Var.</th></tr></thead><tbody>' +
      R.trim.map(function(t){ return '<tr><td>T' + t.q + (t.cours ? ' <span class="tag mute">en cours</span>' : '') + '</td><td class="num mono">' + eur(t.n) + '</td><td class="num mono" style="color:var(--ink3)">' + eur(t.p) + '</td><td class="num mono" style="' + col(t.n - t.p) + '">' + eurS(t.n - t.p) + '</td><td>' + evoTag(evo(t.n, t.p)) + '</td></tr>'; }).join('') +
      '</tbody></table></div>';

    /* Relances */
    var rel = R.relances.length ? '<div class="tw" style="max-height:40vh;overflow:auto"><table><thead><tr><th>Client</th>' + (R.coms.length > 1 ? '<th>Commercial</th>' : '') + '<th>Dernier achat ' + R.y + '</th><th class="num">Acheté en ' + R.yP + ' depuis</th><th class="num">CA ' + R.yP + '</th><th class="num">CA ' + R.y + '</th></tr></thead><tbody>' +
      R.relances.slice(0, 60).map(function(r){ return '<tr><td>' + lnk(r.c) + '</td>' + (R.coms.length > 1 ? '<td>' + esc(whoName(r.c.com)) + '</td>' : '') + '<td>' + (r.depuis >= 0 ? esc(monthLabel(R.mois[r.depuis].m)) : '<span class="tag bad">aucun</span>') + '</td><td class="num mono" style="color:var(--bad);font-weight:600">' + eur(r.manque) + '</td><td class="num mono" style="color:var(--ink3)">' + eur(r.c.P) + '</td><td class="num mono">' + eur(r.c.N) + '</td></tr>'; }).join('') +
      '</tbody></table></div>' : '<p class="hint">Aucun client décroché.</p>';

    /* Activité / magasin */
    var A = R.act, bloc2 = '';
    if(!R.magasin){
      bloc2 += '<div class="card" style="margin-top:16px"><div class="card-h"><div><div class="eyebrow">Terrain · ' + R.y + '</div><h3>Activité commerciale</h3></div></div>' +
        '<div class="grid g-auto" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr))">' +
        kpi('Visites', num(A.visites), A.clientsVus + ' clients vus') + kpi('Prospection', num(A.prosp), A.visites ? pct(A.prosp / A.visites * 100) + ' des visites' : '') +
        kpi('Devis', num(A.devis), A.montantDevis ? eur(A.montantDevis) + ' (info)' : '') + kpi('Commandes', num(A.cdes), A.montantCdes ? eur(A.montantCdes) + ' (info)' : '') +
        kpi('Transformation', A.transfo === null ? '—' : pct(A.transfo), 'commandes / visites') + '</div>' +
        '<p class="hint" style="margin-top:10px">Visites par mois : ' + R.mois.map(function(M, i){ return court(M.m) + ' ' + A.parMois[i]; }).join(' · ') + '. Pas de visites saisies en ' + R.yP + ' : cette partie ne se compare pas.</p></div>';
    }
    var magComs = Object.keys(R.mag.parCom);
    if(R.magasin || R.mag.compN || magComs.length){
      var avecComptoir = R.magasin || nz(R.mag.compN) || nz(R.mag.compP);
      bloc2 += '<div class="card" style="margin-top:16px"><div class="card-h"><div><div class="eyebrow">' + (R.magasin ? 'Magasin' : 'Base égale') + '</div><h3>' + (avecComptoir ? 'Comptoir et commandes des commerciaux' : 'Commandes prises par d\'autres chez ses clients') + '</h3></div></div>' +
        '<div class="grid g-auto" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">' + (!avecComptoir ? '' :
        kpi('Ventes comptoir', eur(R.mag.compN), R.yP + ' : ' + eur(R.mag.compP) + ' ' + evoTag(evo(R.mag.compN, R.mag.compP)) + (T.n ? ' · ' + pct(R.mag.compN / T.n * 100) + ' du CA' : '')) +
        kpi('Comptes clients', eur(T.n - R.mag.compN), R.yP + ' : ' + eur(T.p - R.mag.compP) + ' ' + evoTag(evo(T.n - R.mag.compN, T.p - R.mag.compP)))) +
        magComs.map(function(c){ return kpi('Commandes ' + esc(whoName(c)), eur(R.mag.parCom[c]), 'chez les clients du portefeuille'); }).join('') + '</div>' +
        (R.mag.clientsDont.length ? '<p class="hint" style="margin-top:10px">Clients où les commerciaux ont pris des commandes : ' + R.mag.clientsDont.slice(0, 15).map(function(c){ return lnk(c) + ' ' + eur(c.dontTot); }).join(' · ') + '</p>' : '') + '</div>';
    }

    var C = R.conclusion;
    var concl = '<div class="grid g2" style="gap:14px"><div><div class="eyebrow" style="color:var(--ok)">Points forts</div><ul style="margin:6px 0 0 18px">' + (C.forts.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') || '<li class="hint">—</li>') + '</ul></div>' +
      '<div><div class="eyebrow" style="color:var(--bad)">Points faibles</div><ul style="margin:6px 0 0 18px">' + (C.faibles.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') || '<li class="hint">—</li>') + '</ul></div></div>' +
      (C.prio.length ? '<div class="eyebrow" style="margin-top:12px">Priorités</div><ul style="margin:6px 0 0 18px">' + C.prio.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' : '');

    return '<div class="card" style="background:linear-gradient(135deg,var(--panel),var(--panel2))">' +
        '<div class="card-h" style="flex-wrap:wrap;gap:10px"><div><div class="eyebrow">Bilan annuel · ' + R.y + ' face à ' + R.yP + '</div>' +
        '<h2 style="font-size:24px;margin:2px 0">' + esc(R.nom) + '</h2><p class="hint" style="margin:0">' + esc(R.periode) + '</p></div>' +
        '<div class="btnrow" style="flex-wrap:wrap;gap:6px">' + pdfBtns + '</div></div>' + choix +
        (!hist ? '<p class="note warn" style="margin-top:10px">Historique compta ' + R.yP + ' non importé : comparaison avec les chiffres de l\'époque, fiche par fiche.</p>' : '') +
        '<div style="margin-top:14px">' + syn + '</div></div>' +

      '<div class="card" style="margin-top:16px"><div class="card-h"><div><div class="eyebrow">CA mensuel et cumulé</div><h3>' + R.y + ' face à ' + R.yP + '</h3></div></div>' +
        '<div style="height:280px"><canvas id="bilanG1"></canvas></div></div>' +

      '<div class="card" style="margin-top:16px"><div class="card-h"><div><div class="eyebrow">Sur l\'année</div><h3>D\'où vient l\'écart de ' + eurS(T.ecart) + '</h3></div></div>' +
        '<div style="height:260px"><canvas id="bilanG2"></canvas></div>' +
        '<div class="grid g-auto" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:12px">' + esc8 +
          (nz(T.sansDetail) ? '<div class="kpi info"><div class="lab">Mois sans détail client</div><div class="val">' + eurS(T.sansDetail) + '</div><div class="sub">' + esc(T.moisSansDetail.map(court).join(', ')) + ' : en attente de l\'import compta</div></div>' : '') +
          (nz(T.reste) ? '<div class="kpi info"><div class="lab">Non rattaché à un client</div><div class="val">' + eurS(T.reste) + '</div><div class="sub">écart officiel / détail compta</div></div>' : '') + '</div>' +
        concTxt + '<p class="hint">Clic sur une catégorie : la liste des clients concernés plus bas.</p></div>' +

      '<div class="card" style="margin-top:16px"><div class="card-h"><div><div class="eyebrow">Justification</div><h3>Mois par mois : quels clients font l\'écart</h3></div></div>' +
        '<div class="tw"><table><thead><tr><th>Mois</th><th class="num">' + R.y + '</th><th class="num">' + R.yP + '</th><th class="num">Écart</th><th>Var.</th><th class="num">Baisses</th><th class="num">Hausses</th><th>Principales baisses</th><th></th></tr></thead><tbody>' + mm +
        '<tr style="font-weight:700"><td>Cumul</td><td class="num mono">' + eur(T.n) + '</td><td class="num mono">' + eur(T.p) + '</td><td class="num mono" style="' + col(T.ecart) + '">' + eurS(T.ecart) + '</td><td>' + evoTag(evo(T.n, T.p)) + '</td><td colspan="4"></td></tr>' +
        '</tbody></table></div><p class="hint">Clic sur un mois : explication, liste complète des clients en baisse et en hausse, et nature de chaque écart. <strong>Décalage</strong> = pas d\'achat ce mois mais revenu ensuite ; <strong>décroché</strong> = plus d\'achat depuis ; <strong>baisse de fond</strong> = aussi en baisse sur l\'année.</p></div>' +

      '<div class="grid g2" style="gap:16px;margin-top:16px;align-items:start">' +
        '<div class="card"><div class="card-h"><div><div class="eyebrow">Saisonnalité</div><h3>Par trimestre</h3></div></div>' + tri + '</div>' +
        '<div class="card"><div class="card-h"><div><div class="eyebrow">À relancer</div><h3>Clients décrochés ou perdus</h3></div></div>' + rel +
          '<p class="hint">Clients qui achetaient en ' + R.yP + ' et n\'ont plus rien acheté depuis au moins 2 mois clos (montant = ce qu\'ils avaient acheté sur la même période en ' + R.yP + ').</p></div>' +
      '</div>' +

      '<div class="card" style="margin-top:16px" id="bilanClientsCard"><div class="card-h" style="flex-wrap:wrap;gap:8px"><div><div class="eyebrow">Classement</div><h3>Clients ' + R.y + ' / ' + R.yP + (S.filtre ? ' · ' + LBL[S.filtre] + ' <a href="#" style="font-size:13px" onclick="bilanFiltre(\'\');return false">(tout afficher)</a>' : '') + '</h3></div>' +
        '<input placeholder="Rechercher un client…" value="' + esc(S.q) + '" style="width:200px" oninput="bilanSet(\'q\',this.value)"></div><div id="bilanClients">' + tableClients(R) + '</div></div>' +

      bloc2 +

      '<div class="card" style="margin-top:16px"><div class="card-h"><div><div class="eyebrow">Conclusion</div><h3>Ce qu\'il faut retenir</h3></div></div>' + concl + '</div>' +

      '<p class="hint" style="margin-top:12px">Mêmes règles que le tableau de bord : ' + R.yP + ' à périmètre constant (clients du portefeuille ' + R.y + '), base égale pour les commandes prises chez les clients d\'un autre portefeuille (mention « dont »), mois en cours comparé au même stade, imports non comptés exclus.</p>';
  };

  AFTER['pilotage:bilan'] = function(){
    var R = LAST; if(!R || typeof Chart === 'undefined') return;
    var cs = getComputedStyle(document.documentElement);
    var ok = (cs.getPropertyValue('--ok') || '').trim() || '#1e9455', bad = (cs.getPropertyValue('--bad') || '').trim() || '#c7364a';
    var labs = R.mois.map(function(M){ return court(M.m); });
    var g1 = document.getElementById('bilanG1');
    if(g1){
      var cn = 0, cp = 0;
      CHARTS.bilan1 = new Chart(g1, {type:'bar', data:{labels: labs, datasets:[
        {label: R.y, data: R.mois.map(function(M){ return Math.round(M.n); }), backgroundColor:'#4d9bff', borderRadius:4, yAxisID:'y'},
        {label: R.yP + (R.mois.some(function(M){ return M.cours; }) ? ' (même stade)' : ''), data: R.mois.map(function(M){ return Math.round(M.p); }), backgroundColor:'rgba(138,148,166,.55)', borderRadius:4, yAxisID:'y'},
        {label:'Cumul ' + R.y, type:'line', data: R.mois.map(function(M){ cn += M.n; return Math.round(cn); }), borderColor:'#8cc2ff', backgroundColor:'#8cc2ff', tension:.25, yAxisID:'y2'},
        {label:'Cumul ' + R.yP, type:'line', data: R.mois.map(function(M){ cp += M.p; return Math.round(cp); }), borderColor:'#8a94a6', borderDash:[5,4], backgroundColor:'#8a94a6', tension:.25, yAxisID:'y2'}
      ]}, options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
        plugins:{tooltip:{callbacks:{label:function(c){ return c.dataset.label + ' : ' + eur(c.raw); }}}},
        scales:{y:{position:'left', ticks:{callback:function(v){ return num(v / 1000) + ' k'; }}}, y2:{position:'right', grid:{display:false}, ticks:{callback:function(v){ return num(v / 1000) + ' k'; }}}}}});
    }
    var g2 = document.getElementById('bilanG2');
    if(g2){
      var etapes = [{l: R.yP + ' (même stade)', v: R.T.p, tot: true}];
      R.groupes.filter(function(g){ return g.nb && nz(g.v); }).forEach(function(g){ etapes.push({l: LBLC[g.s] + ' (' + g.nb + ')', v: g.v}); });
      if(nz(R.T.reste)) etapes.push({l:'Non rattaché', v: R.T.reste});
      if(nz(R.T.sansDetail)) etapes.push({l:'Mois sans détail', v: R.T.sansDetail});
      etapes.push({l: R.y, v: R.T.n, tot: true});
      var cum = 0, data = etapes.map(function(e){
        if(e.tot){ cum = e.v; return [0, Math.round(e.v)]; }
        var a = cum; cum += e.v; return [Math.round(a), Math.round(cum)];
      });
      var lo = Math.min.apply(null, data.filter(function(d, i){ return !etapes[i].tot; }).map(function(d){ return Math.min(d[0], d[1]); }).concat([R.T.n, R.T.p]));
      CHARTS.bilan2 = new Chart(g2, {type:'bar', data:{labels: etapes.map(function(e){ return e.l; }), datasets:[{data: data,
        backgroundColor: etapes.map(function(e){ return e.tot ? '#4d9bff' : e.v >= 0 ? ok : bad; }), borderRadius:3}]},
        options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{callbacks:{label:function(c){ var e = etapes[c.dataIndex]; return e.tot ? eur(e.v) : eurS(e.v); }}}},
          scales:{y:{min: Math.max(0, Math.floor(lo * 0.9 / 10000) * 10000), ticks:{callback:function(v){ return num(v / 1000) + ' k'; }}}}}});
    }
  };

  /* Détail d'un client mois par mois */
  window.bilanClient = function(key){
    var R = LAST; if(!R) return;
    var c = R.clients.find(function(x){ return x.key === key; }); if(!c) return;
    var rows = R.mois.map(function(M, i){
      var nat = (nz(c.n[i]) || nz(c.p[i])) && nz(c.e[i]) ? (function(){ var l = M.lignes.find(function(z){ return z.c === c; }); return l ? natTag(l.nat) : ''; })() : '';
      return '<tr><td>' + esc(monthLabel(M.m)) + (M.cours ? ' <span class="tag mute">en cours</span>' : '') + '</td><td class="num mono" style="color:var(--ink3)">' + (c.autre ? '—' : eur(c.p[i])) + '</td><td class="num mono">' + eur(c.n[i]) + '</td>' +
        '<td class="num mono" style="' + (nz(c.e[i]) ? col(c.e[i]) : '') + '">' + (nz(c.e[i]) ? eurS(c.e[i]) : '—') + '</td><td>' + nat + '</td></tr>';
    }).join('');
    openModal('<div class="card-h" style="padding:0;margin-bottom:10px"><div><div class="eyebrow">' + esc(whoName(c.com)) + ' · ' + R.y + ' face à ' + R.yP + '</div><h3 style="margin:0">' + esc(c.nom) + '</h3></div>' +
      '<button class="btn ghost sm" onclick="closeModal()">✕</button></div>' +
      '<div class="grid g-auto" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:12px">' +
        kpi(R.yP, c.autre ? '—' : eur(c.P), 'même période') + kpi(R.y, eur(c.N), c.dontTot ? 'dont ' + eur(c.dontTot) + ' commerciaux' : '') +
        kpi('Écart', eurS(c.E), c.var === null ? '' : evoTag(c.var), c.E >= 0 ? 'ok' : 'bad') + kpi('Statut', LBLC[c.statut], c.der >= 0 ? 'dernier achat : ' + court(R.mois[c.der].m) : 'aucun achat ' + R.y, CLS[c.statut] === 'bad' ? 'bad' : CLS[c.statut] === 'ok' ? 'ok' : 'info') +
      '</div><div class="tw"><table><thead><tr><th>Mois</th><th class="num">' + R.yP + '</th><th class="num">' + R.y + '</th><th class="num">Écart</th><th>Nature</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="btnrow" style="margin-top:12px"><button class="btn ghost sm" onclick="clientModal(' + js(c.id) + ')">Ouvrir la fiche client</button></div>');
    var m = document.getElementById('modalIn'); if(m) m.classList.add('fc-wide');
  };

  /* ======================================================================
     PDF : un par commercial, un pour le magasin
     ====================================================================== */
  var T_ = function(s){ return clean(String(s == null ? '' : s).replace(/€/g, 'EUR').replace(/[’]/g, "'").replace(/→/g, '->').replace(/−/g, '-').replace(/[  ]/g, ' ').replace(/«|»/g, '"')); };
  var pE = function(n){ var v = Math.round(Number(n) || 0); return (v < 0 ? '-' : '') + Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' EUR'; };
  var pS = function(n){ return (n >= 0 ? '+' : '') + pE(n); };
  var pP = function(n){ return (Math.round((Number(n) || 0) * 10) / 10).toString().replace('.', ',') + ' %'; };
  var pV = function(n){ return n === null || !isFinite(n) ? '-' : (n > 0 ? '+' : '') + (Math.round(n * 10) / 10).toString().replace('.', ',') + ' %'; };
  var VERT = [30,148,85], ROUGE = [199,54,74];

  function bloc(doc, y, titre, besoin){
    if(y > 270 - (besoin || 0)){ doc.addPage(); y = 18; }
    doc.setFontSize(11.5); doc.setFont(undefined, 'bold'); doc.setTextColor(31,51,82);
    doc.text(T_(titre), 14, y); doc.setFont(undefined, 'normal'); doc.setTextColor(40,40,40);
    return y + 3;
  }
  function texte(doc, y, lignes, puce){
    doc.setFontSize(9); doc.setTextColor(40,40,40);
    lignes.forEach(function(l){
      var w = doc.splitTextToSize(T_((puce ? '- ' : '') + l), 182);
      if(y + w.length * 4.3 > 285){ doc.addPage(); y = 18; }
      doc.text(w, 14, y); y += w.length * 4.3 + 1;
    });
    return y;
  }
  function kpis(doc, y, items){
    var w = (182 - (items.length - 1) * 3) / items.length;
    items.forEach(function(it, i){
      var x = 14 + i * (w + 3);
      doc.setFillColor(244,248,255); doc.roundedRect(x, y, w, 21, 2, 2, 'F');
      doc.setFillColor.apply(doc, it.c === 'ok' ? VERT : it.c === 'bad' ? ROUGE : [77,155,255]); doc.rect(x, y, 1.5, 21, 'F');
      doc.setFontSize(6.8); doc.setTextColor(110,120,140); doc.text(T_(it.l).toUpperCase(), x + 3.5, y + 5);
      doc.setFontSize(11.5); doc.setFont(undefined, 'bold'); doc.setTextColor(20,30,50); doc.text(T_(it.v), x + 3.5, y + 12);
      doc.setFont(undefined, 'normal'); doc.setFontSize(6.8); doc.setTextColor(110,120,140);
      doc.text(doc.splitTextToSize(T_(it.s || ''), w - 5).slice(0, 2), x + 3.5, y + 16.3);
    });
    return y + 26;
  }
  var colorer = function(idx){ return function(d){
    if(d.section !== 'body' || idx.indexOf(d.column.index) < 0) return;
    var s = String(d.cell.raw || ''); if(/^\+/.test(s)) d.cell.styles.textColor = VERT; else if(/^-\d/.test(s)) d.cell.styles.textColor = ROUGE;
  }; };

  window.bilanPdf = function(com){
    if(!window.jspdf || !window.jspdf.jsPDF){ alert('Bibliothèque PDF non chargée.'); return; }
    var R; try{ R = calcul([com]); }catch(e){ console.error(e); alert('Bilan impossible : ' + e.message); return; }
    var doc = new window.jspdf.jsPDF(), T = R.T, G = {};
    R.groupes.forEach(function(g){ G[g.s] = g; });
    var titre = 'Bilan annuel ' + R.y + ' vs ' + R.yP + ' - ' + (R.magasin ? 'Magasin' : R.nom);
    pdfHead(doc, titre, (R.magasin && R.nom !== 'Magasin' ? R.nom + ' - ' : '') + 'edite le ' + fdate(todayISO()));
    var y = 39;
    doc.setFontSize(8.5); doc.setTextColor(90,100,120); doc.text(T_('Periode : ' + R.periode + '.'), 14, y); y += 5;
    var txN = T.n ? T.mgN / T.n * 100 : 0, txP = T.p ? T.mgP / T.p * 100 : 0;
    y = kpis(doc, y, [
      {l:'CA ' + R.y + ' a date', v: pE(T.n), s: R.yP + ' : ' + pE(T.p), c: T.ecart >= 0 ? 'ok' : 'bad'},
      {l:'Ecart', v: pS(T.ecart), s: pV(evo(T.n, T.p)), c: T.ecart >= 0 ? 'ok' : 'bad'},
      {l:'Marge', v: pE(T.mgN), s: 'taux ' + pP(txN) + ' (' + R.yP + ' ' + pP(txP) + ')', c: T.mgN >= T.mgP ? 'ok' : 'bad'},
      R.att ? {l: R.att.etat === 'clos' ? 'CA annee' : 'Atterrissage 31/12', v: pE(R.att.N), s: R.yP + ' : ' + pE(R.att.P) + ' (' + pV(evo(R.att.N, R.att.P)) + ')', c: R.att.N >= R.att.P ? 'ok' : 'bad'}
             : {l:'Clients acheteurs', v: String(T.actifsN), s: R.yP + ' : ' + T.actifsP}
    ]);
    y = kpis(doc, y - 2, [
      {l:'Clients acheteurs', v: String(T.actifsN), s: R.yP + ' : ' + T.actifsP + ' - CA moyen ' + pE(T.moyN)},
      {l:'Nouveaux clients', v: String(G.nouveau.nb), s: pE(G.nouveau.N) + ' de CA', c:'ok'},
      {l:'Clients perdus', v: String(G.perdu.nb), s: pS(G.perdu.v), c: G.perdu.nb ? 'bad' : 'ok'},
      R.magasin ? {l:'Ventes comptoir', v: pE(R.mag.compN), s: R.yP + ' : ' + pE(R.mag.compP)}
                : {l:'Visites', v: String(R.act.visites), s: R.act.prosp + ' prospection - ' + R.act.cdes + ' commandes'}
    ]);
    if(T.dont) y = texte(doc, y - 2, [(R.magasin ? 'Dont ' : 'Dont ') + pE(T.dont) + (R.magasin ? ' de commandes prises par les commerciaux chez les clients du magasin (base egale).' : ' de commandes prises chez des clients d\'autres portefeuilles.')]) + 2;

    /* Escalier annuel */
    y = bloc(doc, y + 2, 'D\'ou vient l\'ecart sur l\'annee (' + pS(T.ecart) + ')', 40);
    var escalier = [[R.yP + ' (meme stade)', '', pE(T.p)]];
    R.groupes.forEach(function(g){ if(g.nb) escalier.push([T_(LBL[g.s]), String(g.nb), pS(g.v)]); });
    if(nz(T.reste)) escalier.push(['Non rattache a un client (ecart officiel / detail compta)', '', pS(T.reste)]);
    if(nz(T.sansDetail)) escalier.push([T_('Mois sans detail client (' + T.moisSansDetail.map(court).join(', ') + ', import compta en attente)'), '', pS(T.sansDetail)]);
    escalier.push([R.y, '', pE(T.n)]);
    doc.autoTable(Object.assign({startY: y, head:[['Etape','Clients','Montant']], body: escalier, didParseCell: function(d){
      colorer([2])(d); if(d.section === 'body' && (d.row.index === 0 || d.row.index === escalier.length - 1)) d.cell.styles.fontStyle = 'bold'; }},
      TBL, {columnStyles:{1:{halign:'right', cellWidth:22}, 2:{halign:'right', cellWidth:38}}}));
    y = doc.lastAutoTable.finalY + 4;
    if(T.conc.sur) y = texte(doc, y + 2, [T.conc.nb + ' client' + (T.conc.nb > 1 ? 's font' : ' fait') + ' 80 % des baisses de l\'annee : ' +
      T.conc.liste.slice(0, Math.min(T.conc.nb, 8)).map(function(x){ return x.c.nom + ' ' + pS(x.v); }).join(' ; ') + '.']) + 2;

    /* Mois par mois */
    y = bloc(doc, y + 3, 'Mois par mois', 40);
    doc.autoTable(Object.assign({startY: y, head:[['Mois', R.y, R.yP, 'Ecart', 'Var.', 'Baisses', 'Hausses']],
      body: R.mois.map(function(M){ return [T_(monthLabel(M.m) + (M.cours ? ' (en cours)' : '')), pE(M.n), pE(M.p), pS(M.ecart), pV(evo(M.n, M.p)), M.baisses ? pS(M.baisses) : '-', M.hausses ? pS(M.hausses) : '-']; })
        .concat([['Cumul', pE(T.n), pE(T.p), pS(T.ecart), pV(evo(T.n, T.p)), '', '']]),
      didParseCell: function(d){ colorer([3,4,5,6])(d); if(d.section === 'body' && d.row.index === R.mois.length) d.cell.styles.fontStyle = 'bold'; }},
      TBL, {columnStyles:{1:{halign:'right'},2:{halign:'right'},3:{halign:'right'},4:{halign:'right'},5:{halign:'right'},6:{halign:'right'}}}));
    y = doc.lastAutoTable.finalY + 6;

    /* Trimestres */
    y = bloc(doc, y, 'Par trimestre', 30);
    doc.autoTable(Object.assign({startY: y, head:[['Trimestre', R.y, R.yP, 'Ecart', 'Var.']],
      body: R.trim.map(function(t){ return ['T' + t.q + (t.cours ? ' (en cours)' : ''), pE(t.n), pE(t.p), pS(t.n - t.p), pV(evo(t.n, t.p))]; }),
      didParseCell: colorer([3,4])}, TBL, {columnStyles:{1:{halign:'right'},2:{halign:'right'},3:{halign:'right'},4:{halign:'right'}}}));

    /* Justification mois par mois : nouvelle page */
    doc.addPage(); y = 18;
    y = bloc(doc, y, 'Justification mois par mois : les clients qui font l\'ecart');
    y = texte(doc, y + 2, ['Pour chaque mois : les clients en baisse (tous ceux qui pesent au moins 200 EUR, sinon les 8 premiers) et les 5 plus fortes hausses. Decalage = pas d\'achat ce mois mais revenu ensuite ; decroche = plus d\'achat depuis ; baisse de fond = aussi en baisse sur l\'annee.']) + 1;
    R.mois.forEach(function(M){
      if(!nz(M.n) && !nz(M.p)) return;
      y = bloc(doc, y + 3, monthLabel(M.m) + ' : ' + pS(M.ecart) + ' (' + pV(evo(M.n, M.p)) + ')', 30);
      y = texte(doc, y + 2, [M.texte]);
      var neg = M.lignes.filter(function(l){ return l.v < -0.5; }), pos = M.lignes.filter(function(l){ return l.v > 0.5; });
      var negL = neg.filter(function(l, i){ return l.v <= -200 || i < 8; }).slice(0, 25), autresNeg = neg.length - negL.length;
      var body = negL.map(function(l){ return [T_(l.c.nom), l.c.autre ? '-' : pE(l.p), pE(l.n), pS(l.v), T_(l.nat.t)]; });
      if(autresNeg > 0) body.push([autresNeg + ' autre(s) client(s) en baisse', '', '', pS(sum(neg.slice(negL.length).map(function(l){ return l.v; }))), '']);
      pos.slice(0, 5).forEach(function(l){ body.push([T_(l.c.nom), l.c.autre ? '-' : pE(l.p), pE(l.n), pS(l.v), T_(l.nat.t)]); });
      if(pos.length > 5) body.push([(pos.length - 5) + ' autre(s) client(s) en hausse', '', '', pS(sum(pos.slice(5).map(function(l){ return l.v; }))), '']);
      if(nz(M.reste)) body.push(['Non rattache a un client', '', '', pS(M.reste), 'ecart officiel / detail compta']);
      if(!body.length) return;
      doc.autoTable(Object.assign({startY: y, head:[['Client', R.yP, R.y, 'Ecart', 'Nature']], body: body, didParseCell: colorer([3])},
        TBL, {styles:{fontSize:7.8, cellPadding:1.8}, headStyles:{fillColor:[31,51,82], textColor:[140,194,255], fontSize:7.8},
          columnStyles:{0:{cellWidth:58}, 1:{halign:'right', cellWidth:24}, 2:{halign:'right', cellWidth:24}, 3:{halign:'right', cellWidth:24}}}));
      y = doc.lastAutoTable.finalY + 2;
    });

    /* Classement annuel */
    doc.addPage(); y = 18;
    var tabClients = function(titre, l, max){
      if(!l.length) return;
      y = bloc(doc, y + 3, titre + ' (' + l.length + ')', 30);
      doc.autoTable(Object.assign({startY: y, head:[['Client', R.yP, R.y, 'Ecart', 'Var.', 'Dernier achat']],
        body: l.slice(0, max).map(function(c){ return [T_(c.nom) + (c.dontTot ? T_(' (dont ' + pE(c.dontTot) + ' commerciaux)') : ''), c.autre ? '-' : pE(c.P), pE(c.N), pS(c.E), pV(c.var), c.der >= 0 ? T_(court(R.mois[c.der].m)) : 'aucun']; }),
        didParseCell: colorer([3,4])}, TBL, {styles:{fontSize:7.8, cellPadding:1.8}, headStyles:{fillColor:[31,51,82], textColor:[140,194,255], fontSize:7.8},
          columnStyles:{0:{cellWidth:70}, 1:{halign:'right'}, 2:{halign:'right'}, 3:{halign:'right'}, 4:{halign:'right'}}}));
      y = doc.lastAutoTable.finalY + 2;
      if(l.length > max) y = texte(doc, y + 3, [(l.length - max) + ' autre(s) : ' + pS(sum(l.slice(max).map(function(c){ return c.E; })))]);
    };
    var parE = function(a, b){ return a.E - b.E; };
    y = bloc(doc, y, 'Classement des clients sur l\'annee');
    tabClients('Clients perdus (aucun achat en ' + R.y + ')', R.clients.filter(function(c){ return c.statut === 'perdu'; }).sort(parE), 25);
    tabClients('Clients en baisse', R.clients.filter(function(c){ return c.statut === 'baisse'; }).sort(parE), 25);
    tabClients('Clients en hausse', R.clients.filter(function(c){ return c.statut === 'hausse'; }).sort(function(a, b){ return b.E - a.E; }), 20);
    tabClients('Nouveaux clients', R.clients.filter(function(c){ return c.statut === 'nouveau'; }).sort(function(a, b){ return b.E - a.E; }), 20);
    tabClients('Commandes chez des clients d\'autres portefeuilles', R.clients.filter(function(c){ return c.statut === 'autre'; }).sort(function(a, b){ return b.N - a.N; }), 15);

    /* Relances */
    if(R.relances.length){
      y = bloc(doc, y + 5, 'Clients a relancer', 30);
      doc.autoTable(Object.assign({startY: y + 1, head:[['Client', 'Dernier achat ' + R.y, 'Achete en ' + R.yP + ' depuis', 'CA ' + R.yP, 'CA ' + R.y]],
        body: R.relances.slice(0, 25).map(function(r){ return [T_(r.c.nom), r.depuis >= 0 ? T_(monthLabel(R.mois[r.depuis].m)) : 'aucun', pE(r.manque), pE(r.c.P), pE(r.c.N)]; })},
        TBL, {styles:{fontSize:7.8, cellPadding:1.8}, headStyles:{fillColor:[31,51,82], textColor:[140,194,255], fontSize:7.8},
          columnStyles:{2:{halign:'right'}, 3:{halign:'right'}, 4:{halign:'right'}}}));
      y = doc.lastAutoTable.finalY + 2;
    }

    /* Activité (commerciaux) / magasin */
    if(!R.magasin){
      var A = R.act;
      y = bloc(doc, y + 6, 'Activite commerciale ' + R.y, 30);
      doc.autoTable(Object.assign({startY: y + 1, head:[['Indicateur', 'Valeur']], body:[
        ['Visites', A.visites + ' (' + A.clientsVus + ' clients vus)'],
        ['dont prospection', String(A.prosp)],
        ['Devis', A.devis + (A.montantDevis ? ' - ' + pE(A.montantDevis) + ' (info)' : '')],
        ['Commandes', A.cdes + (A.montantCdes ? ' - ' + pE(A.montantCdes) + ' (info)' : '')],
        ['Taux de transformation', A.transfo === null ? '-' : pP(A.transfo)],
        ['Visites par mois', T_(R.mois.map(function(M, i){ return court(M.m) + ' ' + A.parMois[i]; }).join(', '))]
      ]}, TBL, {columnStyles:{0:{fontStyle:'bold', cellWidth:50}}}));
      y = doc.lastAutoTable.finalY + 2;
    } else {
      y = bloc(doc, y + 6, 'Comptoir et commandes des commerciaux', 30);
      var mb = [['Ventes comptant comptoir', pE(R.mag.compN), pE(R.mag.compP), pV(evo(R.mag.compN, R.mag.compP))],
                ['Comptes clients', pE(T.n - R.mag.compN), pE(T.p - R.mag.compP), pV(evo(T.n - R.mag.compN, T.p - R.mag.compP))]];
      Object.keys(R.mag.parCom).forEach(function(c){ mb.push([T_('Commandes de ' + whoName(c) + ' chez les clients du magasin'), pE(R.mag.parCom[c]), '', '']); });
      doc.autoTable(Object.assign({startY: y + 1, head:[['', R.y, R.yP, 'Var.']], body: mb, didParseCell: colorer([3])},
        TBL, {columnStyles:{0:{cellWidth:90}, 1:{halign:'right'}, 2:{halign:'right'}, 3:{halign:'right'}}}));
      y = doc.lastAutoTable.finalY + 2;
      if(R.mag.clientsDont.length) y = texte(doc, y + 3, ['Clients concernes : ' + R.mag.clientsDont.slice(0, 20).map(function(c){ return c.nom + ' ' + pE(c.dontTot); }).join(' ; ') + '.']);
    }

    /* Conclusion */
    var C = R.conclusion;
    y = bloc(doc, y + 6, 'Conclusion', 30); y += 3;
    var sous = function(t, l){ if(!l.length) return; if(y > 275){ doc.addPage(); y = 18; } doc.setFont(undefined, 'bold'); doc.setFontSize(9); doc.text(T_(t), 14, y); doc.setFont(undefined, 'normal'); y = texte(doc, y + 4.5, l, true) + 2; };
    sous('Points forts', C.forts); sous('Points faibles', C.faibles); sous('Priorites', C.prio);

    /* Pied de page */
    var n = doc.internal.getNumberOfPages();
    for(var p = 1; p <= n; p++){
      doc.setPage(p); doc.setFontSize(7); doc.setTextColor(140,150,170);
      doc.text(T_(R.yP + ' a perimetre constant (clients du portefeuille ' + R.y + '), base egale, mois en cours au meme stade.'), 14, 292);
      doc.text(p + ' / ' + n, 196, 292, {align:'right'});
    }
    doc.save('Bilan-annuel-' + R.y + '-' + T_(R.magasin ? 'Magasin' : R.nom).replace(/[^A-Za-z0-9]+/g, '-') + '.pdf');
  };

  /* L'onglet est ajouté après le premier affichage : on remet la navigation à jour. */
  try{
    if(SPACE === 'pilotage' && localStorage.getItem('gos_tab') === 'bilan'){ TAB = 'bilan'; render(); }
    else renderShell();
  }catch(e){}
})();
