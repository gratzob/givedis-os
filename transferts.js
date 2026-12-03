/* =====================================================================
   GIVEDIS OS — Transferts de clients (Données › Transferts de clients)
   • Transférer un client vers un autre commercial à partir d'un mois :
     le client appartient au nouveau commercial dès ce mois (listes, Top 10,
     nouveaux clients, clients actifs), le chiffre déjà fait reste à
     l'ancien, et la comparaison N-1 est coupée au même mois
     (commercialDeMois, périmètre constant de historique.js).
   • État avant / après pour chaque client transféré : CA moyen et taux de
     marge avant et depuis, même période l'année d'avant, activité du
     nouveau commercial, verdict (ou « recul insuffisant »).
   Stockage : DB.settings.transferts[id] = {client, nom, de, vers, mois,
   note, le, app, updatedAt, annule?} (synchro Drive, la plus récente gagne).
   ===================================================================== */
(function(){
  'use strict';
  if(typeof NAV === 'undefined' || typeof VIEWS === 'undefined' || typeof DB === 'undefined'){ console.warn('transferts.js : GIVEDIS OS introuvable'); return; }
  var RO = !!window.GOS_RO;

  if(!RO){
    var i = NAV.data.tabs.findIndex(function(t){ return t.id === 'portefeuilles'; });
    NAV.data.tabs.splice(i >= 0 ? i + 1 : NAV.data.tabs.length, 0, {id:'transferts', label:'Transferts de clients'});
  }

  function store(){ DB.settings = DB.settings || {}; DB.settings.transferts = DB.settings.transferts || {}; return DB.settings.transferts; }
  function liste(){ var T = store(); return Object.keys(T).map(function(k){ return Object.assign({id: k}, T[k]); }).filter(function(t){ return !t.annule; }).sort(function(a, b){ return b.mois.localeCompare(a.mois) || String(b.le).localeCompare(String(a.le)); }); }
  function moisSuiv(m, n){ var d = new Date(+m.slice(0,4), +m.slice(5,7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function serie(a, b){ var l = []; for(var m = a; m <= b; m = moisSuiv(m, 1)) l.push(m); return l; }
  function appareil(){ try{ return localStorage.getItem('gos_appareil') || ''; }catch(e){ return ''; } }
  function personnes(){ return DB.commerciaux.filter(function(c){ return c.actif !== false && c.id !== (window.HIST && HIST.COM); }); }
  /* Fiches « propriétaires » (un client = un groupe) */
  function clientsProprio(){
    var y = todayISO().slice(0,4), histOk = !!(window.HIST && HIST.actif && HIST.actif());
    return DB.clients.filter(function(c){ if(c.__hist) return false; if(histOk && HIST.estProprio){ try{ return HIST.estProprio(c, y); }catch(e){} } return true; });
  }

  /* ---------- Mesures avant / après ---------- */
  function achats(c, m){ var t = typeof achatsClient === 'function' ? achatsClient(c, m.slice(0,4)) : (c.caByMonth || {}); return +(t[m] || 0); }
  function clos(m){ return m < curMonth(); }
  function bloc(c, ms, com){
    var ca = 0, mg = 0;
    ms.forEach(function(m){ var v = achats(c, m); if(!v) return; ca += v; mg += v * (tauxClient(c, m, com, m.slice(0,4)) || 0) / 100; });
    return {n: ms.length, ca: ca, moy: ms.length ? ca / ms.length : 0, tx: ca ? mg / ca * 100 : null};
  }
  function mesure(t){
    var c = clientById(t.client); if(!c) return null;
    var dernier = moisSuiv(curMonth(), -1);
    var apresM = t.mois <= dernier ? serie(t.mois, dernier).filter(clos) : [];
    var avantM = serie(moisSuiv(t.mois, -12), moisSuiv(t.mois, -1));
    var n1M = apresM.map(function(m){ return moisSuiv(m, -12); });
    var av = bloc(c, avantM, t.de), ap = bloc(c, apresM, t.vers), n1 = bloc(c, n1M, t.de);
    var vis = DB.visites.filter(function(v){ return v.clientId === c.id && v.commercial === t.vers && (v.date || '') >= t.mois + '-01'; });
    var act = {visites: vis.length,
      devis: vis.filter(function(v){ return v.resultat === 'Devis émis' || v.resultat === 'Devis établi'; }).length,
      cdes: vis.filter(function(v){ return ['Commande','Vente','Prise de commande'].indexOf(v.resultat) >= 0; }).length};
    var ref = n1.ca > 0 ? n1.moy : av.moy, refLib = n1.ca > 0 ? 'même période N-1' : '12 mois avant';
    var ev = ref ? (ap.moy - ref) / ref * 100 : (ap.moy > 0 ? 100 : 0);
    var verdict = apresM.length < 3 ? {k:'mute', t:'recul insuffisant (' + apresM.length + ' mois)'}
      : ev >= 5 ? {k:'ok', t:'en progression'} : ev <= -5 ? {k:'bad', t:'en baisse'} : {k:'info', t:'stable'};
    return {c: c, av: av, ap: ap, n1: n1, act: act, ev: ev, refLib: refLib, verdict: verdict, nbApres: apresM.length};
  }
  window.transfertMesure = mesure;

  /* ---------- Actions ---------- */
  var F = {q: '', client: '', vers: '', mois: curMonth(), note: '', voir: ''};
  window.trSet = function(k, v){ F[k] = v; if(k === 'q') F.client = ''; render(); };
  window.trChoisir = function(id){ F.client = id; var c = clientById(id); F.q = c ? c.nom : ''; render(); };
  window.trValider = function(){
    var c = clientById(F.client); if(!c){ toast('Choisissez un client', 'bad'); return; }
    var vers = document.getElementById('tr_vers').value, mois = document.getElementById('tr_mois').value, note = (document.getElementById('tr_note').value || '').trim();
    if(!vers || !/^\d{4}-\d{2}$/.test(mois)){ toast('Nouveau commercial et mois d\'effet obligatoires', 'bad'); return; }
    var de = commercialDeMois(c, moisSuiv(mois, -1));
    if(de === vers){ toast('Ce client est déjà chez ' + whoName(vers) + ' avant ' + monthLabel(mois), 'bad'); return; }
    if(!confirm('Transférer ' + c.nom + ' de ' + whoName(de) + ' vers ' + whoName(vers) + ' à partir de ' + monthLabel(mois) + ' ?\n\nLe chiffre déjà fait reste à ' + whoName(de) + ' ; la comparaison avec l\'année d\'avant sera coupée en ' + monthLabel(mois) + '.')) return;
    var id = 'tr' + Date.now().toString(36);
    store()[id] = {client: c.id, nom: c.nom, de: de, vers: vers, mois: mois, note: note, le: new Date().toISOString(), app: appareil(), updatedAt: new Date().toISOString()};
    F = {q: '', client: '', vers: '', mois: curMonth(), note: '', voir: ''};
    save(); toast(c.nom + ' transféré à ' + whoName(vers) + ' à partir de ' + monthLabel(mois), 'ok'); render();
  };
  window.trAnnuler = function(id){
    var t = store()[id]; if(!t) return;
    if(!confirm('Annuler le transfert de ' + t.nom + ' (' + monthLabel(t.mois) + ') ? Le client revient à ' + whoName(t.de) + ' pour ces mois.')) return;
    t.annule = true; t.updatedAt = new Date().toISOString();
    save(); toast('Transfert annulé', 'ok'); render();
  };

  /* ---------- Vue ---------- */
  VIEWS['data:transferts'] = function(){
    var L = liste();
    var form = '';
    if(!RO){
      var res = [];
      if(F.q && !F.client){
        var q = normKey(F.q);
        res = clientsProprio().filter(function(c){ return (c.nomKey || normKey(c.nom)).indexOf(q) >= 0; }).slice(0, 12);
      }
      var cSel = F.client ? clientById(F.client) : null;
      form = '<div class="card"><div class="card-h"><div><div class="eyebrow">Nouveau transfert</div><h3>Changer un client de portefeuille</h3></div></div>'
        + '<p class="hint" style="margin-bottom:12px">À partir du mois d\'effet, le client appartient au nouveau commercial. Le chiffre déjà réalisé reste à l\'ancien, et la comparaison avec l\'année d\'avant est coupée au même mois pour les deux.</p>'
        + '<div class="grid g4" style="align-items:end">'
        +   '<div style="grid-column:span 2"><label class="f">Client</label><input id="tr_q" value="' + esc(F.q) + '" placeholder="Tapez le nom du client…" onchange="trSet(\'q\',this.value)"></div>'
        +   '<div><label class="f">Nouveau commercial</label><select id="tr_vers"><option value="">—</option>' + personnes().map(function(p){ return '<option value="' + p.id + '">' + esc(p.nom) + '</option>'; }).join('') + '</select></div>'
        +   '<div><label class="f">À partir de</label><input type="month" id="tr_mois" value="' + F.mois + '"></div>'
        + '</div>'
        + (res.length ? '<div class="tw" style="margin-top:8px"><table><tbody>' + res.map(function(c){ return '<tr style="cursor:pointer" onclick="trChoisir(\'' + c.id + '\')"><td><strong>' + esc(c.nom) + '</strong></td><td class="hint">' + esc(whoName(commercialDe(c, todayISO().slice(0,4)))) + '</td><td class="hint">' + esc(c.reseau || '') + '</td></tr>'; }).join('') + '</tbody></table></div>'
           : (F.q && !F.client ? '<p class="hint" style="margin-top:6px">Aucun client trouvé — validez la recherche avec Entrée.</p>' : ''))
        + (cSel ? '<div class="note" style="margin-top:10px">Client choisi : <strong>' + esc(cSel.nom) + '</strong> — actuellement chez <strong>' + esc(whoName(commercialDe(cSel, todayISO().slice(0,4)))) + '</strong></div>' : '')
        + '<div class="grid g2" style="margin-top:10px;align-items:end"><div><label class="f">Motif (facultatif)</label><input id="tr_note" placeholder="ex. secteur, demande du client…"></div>'
        + '<div><button class="btn" onclick="trValider()"' + (cSel ? '' : ' disabled') + '>Transférer</button></div></div></div>';
    }

    var M = L.map(function(t){ return {t: t, m: mesure(t)}; }).filter(function(x){ return x.m; });
    var parCom = personnes().map(function(p){
      var recus = M.filter(function(x){ return x.t.vers === p.id; }), cedes = M.filter(function(x){ return x.t.de === p.id; });
      var ok = recus.filter(function(x){ return x.m.verdict.k === 'ok'; }).length, ko = recus.filter(function(x){ return x.m.verdict.k === 'bad'; }).length;
      return {p: p, recus: recus.length, cedes: cedes.length, ok: ok, ko: ko};
    }).filter(function(x){ return x.recus || x.cedes; });
    var synth = parCom.length ? '<div class="grid g4" style="margin-bottom:12px">' + parCom.map(function(x){
      return '<div class="kpi"><div class="lab">' + esc(x.p.nom) + '</div><div class="val">' + x.recus + ' <span style="font-size:14px;color:var(--ink3)">reçu' + (x.recus > 1 ? 's' : '') + ' · ' + x.cedes + ' cédé' + (x.cedes > 1 ? 's' : '') + '</span></div><div class="sub">' + x.ok + ' en progression · ' + x.ko + ' en baisse</div></div>';
    }).join('') + '</div>' : '';
    var tx = function(v){ return v === null ? '—' : pct(v); };
    var etat = '<div class="card"><div class="card-h"><div><div class="eyebrow">Suivi</div><h3>Clients transférés : avant / après</h3></div><span class="hint">' + M.length + ' transfert' + (M.length > 1 ? 's' : '') + '</span></div>'
      + '<p class="hint" style="margin-bottom:10px">CA moyen par mois avant le transfert (12 mois) et depuis (mois clos), comparé à la même période de l\'année d\'avant pour neutraliser la saison. Verdict à partir de 3 mois de recul : ±5 %.</p>'
      + synth
      + (M.length ? '<div class="tw"><table><thead><tr><th>Client</th><th>Transfert</th><th class="num">Avant · CA/mois</th><th class="num">Depuis · CA/mois</th><th class="num">Même période N-1</th><th class="num">Évolution</th><th class="num">Marge avant → depuis</th><th class="num">Activité ' + '</th><th>Verdict</th><th></th></tr></thead><tbody>'
        + M.map(function(x){
            var t = x.t, m = x.m;
            return '<tr><td><a href="#" onclick="clientModal(\'' + m.c.id + '\');return false"><strong>' + esc(m.c.nom) + '</strong></a>' + (t.note ? '<div class="hint">' + esc(t.note) + '</div>' : '') + '</td>'
              + '<td>' + esc(whoName(t.de)) + ' → <strong>' + esc(whoName(t.vers)) + '</strong><div class="hint">depuis ' + monthLabel(t.mois) + '</div></td>'
              + '<td class="num mono">' + eur(m.av.moy) + '</td><td class="num mono" style="font-weight:600">' + (m.nbApres ? eur(m.ap.moy) : '—') + '<div class="hint">' + m.nbApres + ' mois</div></td>'
              + '<td class="num mono" style="color:var(--ink3)">' + (m.nbApres ? eur(m.n1.moy) : '—') + '</td>'
              + '<td class="num">' + (m.nbApres ? evoTag(m.ev) + '<div class="hint">vs ' + m.refLib + '</div>' : '—') + '</td>'
              + '<td class="num mono">' + tx(m.av.tx) + ' → ' + (m.nbApres ? tx(m.ap.tx) : '—') + '</td>'
              + '<td class="num mono" title="visites · devis · commandes du nouveau commercial depuis le transfert">' + m.act.visites + ' vis. · ' + m.act.devis + ' dev. · ' + m.act.cdes + ' cdes</td>'
              + '<td><span class="tag ' + m.verdict.k + '">' + m.verdict.t + '</span></td>'
              + '<td>' + (RO ? '' : '<button class="btn ghost sm" onclick="trAnnuler(\'' + t.id + '\')">Annuler</button>') + '</td></tr>';
          }).join('') + '</tbody></table></div>'
        : '<div class="empty"><p>Aucun client transféré pour l\'instant.</p></div>')
      + '</div>';
    return form + etat;
  };
})();
