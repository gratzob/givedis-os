/* =====================================================================
   GIVEDIS OS — Onglet « Prime marge » (Performance)
   Prime de fin d'année liée à la progression du taux de marge général de
   chaque portefeuille, face au taux de l'année précédente (référence).
   Tout est paramétrable par exercice et rien n'est fixé d'avance :
   • calcul par paliers (X € tous les N points gagnés) ou grille libre ;
   • plafond facultatif ;
   • mêmes règles pour tous ou règles propres à chaque commercial ;
   • référence N-1 calculée automatiquement, modifiable à la main.
   Taux = marge totale ÷ CA total (pondéré), mêmes règles que le tableau
   de bord (base égale, commandes chez un client d'un autre portefeuille
   comptées comme le CA).
   Stockage : DB.settings.primeMarge[exercice] (sauvegardé avec le reste).
   ===================================================================== */
(function(){
  'use strict';
  if(typeof NAV === 'undefined' || typeof VIEWS === 'undefined' || typeof DB === 'undefined'){
    console.warn('primemarge.js : GIVEDIS OS introuvable'); return;
  }
  var RO = !!window.GOS_RO;

  /* ---------- Onglet ---------- */
  var tabs = NAV.performance.tabs;
  if(!tabs.some(function(t){ return t.id === 'primemarge'; })){
    var iP = tabs.findIndex(function(t){ return t.id === 'primes'; });
    tabs.splice(iP >= 0 ? iP + 1 : tabs.length, 0, {id:'primemarge', label:'Prime marge'});
  }

  /* ---------- Données ---------- */
  function regleVide(){ return {mode:'palier', pas:1, montant:'', grille:[{pts:'',montant:''},{pts:'',montant:''},{pts:'',montant:''}], plafond:''}; }
  function conf(y){
    DB.settings = DB.settings || {};
    DB.settings.primeMarge = DB.settings.primeMarge || {};
    var c = DB.settings.primeMarge[y];
    if(!c) c = {memePourTous:true, regle:regleVide(), coms:{}};
    c.regle = c.regle || regleVide();
    c.coms = c.coms || {};
    return c;
  }
  function confCom(c, id){
    var x = c.coms[id] || {};
    if(!x.regle) x.regle = regleVide();
    return x;
  }
  function enregistrer(y, c){
    c.updatedAt = new Date().toISOString();
    DB.settings.primeMarge = DB.settings.primeMarge || {};
    DB.settings.primeMarge[y] = c;
    save();
  }
  var nb = function(v){ return (v === '' || v === null || v === undefined || isNaN(+v)) ? null : +v; };
  var fmtPt = function(d){ return (d > 0 ? '+' : '') + d.toLocaleString('fr-FR', {maximumFractionDigits:2}) + ' pt'; };

  /* Taux de référence auto : année précédente, sur les 12 mois, à périmètre du portefeuille de l'exercice. */
  function refAuto(id, y){
    var yP = String(+y - 1), ca = 0, mg = 0;
    for(var i = 1; i <= 12; i++){ var s = statsN1(id, yP + '-' + String(i).padStart(2,'0')); ca += s.ca || 0; mg += s.marge || 0; }
    return ca ? {taux: mg / ca * 100, ca: ca, marge: mg} : null;
  }
  /* Taux de l'exercice : cumul janvier → décembre (les mois à venir sont à zéro). */
  function tauxAnnee(id, y){
    var r = ytdC(id, y, 12);
    return r.ca ? {taux: r.marge / r.ca * 100, ca: r.ca, marge: r.marge} : null;
  }

  /* Calcule la prime pour un gain en points. Renvoie {prime|null, detail, suivant}. */
  function calcul(regle, gain){
    var plafond = nb(regle.plafond);
    var cap = function(v){ return plafond !== null ? Math.min(v, plafond) : v; };
    if(regle.mode === 'grille'){
      var g = (regle.grille || []).map(function(l){ return {pts: nb(l.pts), montant: nb(l.montant)}; })
        .filter(function(l){ return l.pts !== null && l.pts > 0; }).sort(function(a,b){ return a.pts - b.pts; });
      if(!g.length || g.some(function(l){ return l.montant === null; })) return {prime:null, detail:'grille à remplir'};
      var atteint = null, suivant = null;
      g.forEach(function(l){ if(gain >= l.pts - 1e-9) atteint = l; else if(!suivant) suivant = l; });
      var p = atteint ? cap(atteint.montant) : 0;
      return {prime: p, detail: atteint ? 'palier ' + fmtPt(atteint.pts) : 'aucun palier atteint',
        suivant: suivant ? {pts: suivant.pts - gain, montant: cap(suivant.montant)} : null};
    }
    var pas = nb(regle.pas), m = nb(regle.montant);
    if(!pas || pas <= 0 || m === null) return {prime:null, detail:'montant à définir'};
    var n = gain > 0 ? Math.floor(gain / pas + 1e-9) : 0;
    var brut = n * m, p2 = cap(brut);
    var sv = (plafond !== null && brut >= plafond) ? null : {pts: (n + 1) * pas - gain, montant: cap((n + 1) * m)};
    return {prime: p2, detail: n + ' palier' + (n > 1 ? 's' : '') + ' de ' + fmtPt(pas).replace('+','') + (plafond !== null && brut > plafond ? ' · plafonné' : ''), suivant: sv};
  }

  function lignes(y){
    var c = conf(y);
    return AVEC_OBJ().map(function(com){
      var cc = confCom(c, com.id);
      var auto = refAuto(com.id, y);
      var refMan = nb(cc.ref);
      var ref = refMan !== null ? refMan : (auto ? auto.taux : null);
      var t = tauxAnnee(com.id, y);
      var regle = c.memePourTous ? c.regle : cc.regle;
      var gain = (ref !== null && t) ? Math.round((t.taux - ref) * 100) / 100 : null;
      var res = gain !== null ? calcul(regle, gain) : {prime:null, detail: ref === null ? 'référence manquante' : 'pas encore de chiffre'};
      var porte = typeof porteAnnuelle === 'function' ? porteAnnuelle(com.id, y) : {ok:true, actif:false};
      if(res.prime !== null && !porte.ok){ res = Object.assign({}, res, {primeBrute: res.prime, prime: 0, detail: 'objectif CA annuel non atteint'}); }
      return {com: com, ref: ref, refAuto: auto, refMan: refMan, t: t, gain: gain, res: res, porte: porte};
    });
  }

  /* ---------- Saisie des règles ---------- */
  function regleHtml(r, pre){
    var dis = RO ? ' disabled' : '';
    return '<div class="grid g3" style="align-items:end">'
      + '<div><label class="f">Mode de calcul</label><select id="' + pre + '_mode" onchange="pmMode(\'' + pre + '\')"' + dis + '>'
      +   '<option value="palier"' + (r.mode !== 'grille' ? ' selected' : '') + '>Montant fixe par palier</option>'
      +   '<option value="grille"' + (r.mode === 'grille' ? ' selected' : '') + '>Grille libre</option></select></div>'
      + '<div><label class="f">Plafond de la prime (€, facultatif)</label><input type="number" min="0" id="' + pre + '_plafond" value="' + esc(r.plafond) + '" placeholder="aucun"' + dis + '></div>'
      + '<div></div></div>'
      + '<div id="' + pre + '_palier" style="margin-top:12px;' + (r.mode === 'grille' ? 'display:none' : '') + '"><div class="grid g3" style="align-items:end">'
      +   '<div><label class="f">Taille d\'un palier (points)</label><input type="number" min="0.1" step="0.1" id="' + pre + '_pas" value="' + esc(r.pas) + '" placeholder="1"' + dis + '></div>'
      +   '<div><label class="f">Montant par palier (€)</label><input type="number" min="0" id="' + pre + '_montant" value="' + esc(r.montant) + '" placeholder="à définir"' + dis + '></div>'
      +   '<div class="hint">Ex. : 1 point et 500 € → +1 pt = 500 €, +2 pts = 1 000 €…</div></div></div>'
      + '<div id="' + pre + '_grille" style="margin-top:12px;' + (r.mode === 'grille' ? '' : 'display:none') + '">'
      +   '<div class="tw"><table><thead><tr><th>Gain de marge atteint (points)</th><th>Prime (€)</th></tr></thead><tbody>'
      +   (r.grille || []).map(function(l, i){
            return '<tr><td><input type="number" step="0.1" min="0" id="' + pre + '_gp' + i + '" value="' + esc(l.pts) + '" placeholder="ex. 1"' + dis + '></td>'
              + '<td><input type="number" min="0" id="' + pre + '_gm' + i + '" value="' + esc(l.montant) + '" placeholder="à définir"' + dis + '></td></tr>';
          }).join('')
      +   '</tbody></table></div>'
      +   (RO ? '' : '<button class="btn ghost sm" style="margin-top:8px" onclick="pmAjoutLigne(\'' + pre + '\')">+ Ajouter un palier</button>')
      +   '<div class="hint" style="margin-top:6px">Le palier le plus haut atteint donne la prime (pas de cumul).</div></div>';
  }
  function lireRegle(pre, ancienne){
    var v = function(s){ var el = document.getElementById(pre + '_' + s); return el ? el.value.trim() : ''; };
    var g = [];
    for(var i = 0; i < 50; i++){
      var p = document.getElementById(pre + '_gp' + i); if(!p) break;
      g.push({pts: p.value.trim(), montant: document.getElementById(pre + '_gm' + i).value.trim()});
    }
    return {mode: v('mode') || 'palier', pas: v('pas') || 1, montant: v('montant'), plafond: v('plafond'),
      grille: g.length ? g : (ancienne && ancienne.grille) || regleVide().grille};
  }
  window.pmMode = function(pre){
    var m = document.getElementById(pre + '_mode').value;
    document.getElementById(pre + '_palier').style.display = m === 'grille' ? 'none' : '';
    document.getElementById(pre + '_grille').style.display = m === 'grille' ? '' : 'none';
  };
  window.pmAjoutLigne = function(pre){
    var y = YEAR, c = conf(y);
    pmLireTout(c);
    var r = pre === 'pm_all' ? c.regle : confCom(c, pre.slice(3)).regle;
    r.grille.push({pts:'', montant:''});
    DB.settings.primeMarge = DB.settings.primeMarge || {}; DB.settings.primeMarge[y] = c;
    render();
  };
  function pmLireTout(c){
    var tous = document.getElementById('pm_tous');
    if(tous) c.memePourTous = tous.checked;
    if(document.getElementById('pm_all_mode')) c.regle = lireRegle('pm_all', c.regle);
    AVEC_OBJ().forEach(function(com){
      var cc = confCom(c, com.id);
      var r = document.getElementById('pm_ref_' + com.id);
      if(r) cc.ref = r.value.trim();
      if(document.getElementById('pm_' + com.id + '_mode')) cc.regle = lireRegle('pm_' + com.id, cc.regle);
      c.coms[com.id] = cc;
    });
  }
  window.pmEnregistrer = function(){
    var y = YEAR, c = conf(y);
    pmLireTout(c);
    enregistrer(y, c);
    toast('Prime marge ' + y + ' enregistrée', 'ok'); render();
  };
  window.pmBasculer = function(){
    var y = YEAR, c = conf(y);
    pmLireTout(c);
    DB.settings.primeMarge = DB.settings.primeMarge || {}; DB.settings.primeMarge[y] = c;
    render();
  };

  /* ---------- Vue ---------- */
  VIEWS['performance:primemarge'] = function(){
    if(!AVEC_OBJ().length) return noteSuiviSeul();
    var y = YEAR, yP = String(+y - 1), c = conf(y), L = lignes(y);
    var defini = L.every(function(l){ return l.res.prime !== null; });
    var total = L.reduce(function(s, l){ return s + (l.res.prime || 0); }, 0);
    var enCours = y === todayISO().slice(0,4);

    var tableau = '<div class="tw"><table><thead><tr><th>Commercial</th><th class="num">Référence ' + yP + '</th><th class="num">Taux ' + y + '</th>'
      + '<th class="num">Gain</th><th>Objectif CA ' + y + '</th><th>Calcul</th><th class="num">Prime ' + (enCours ? 'si l\'année finissait ici' : y) + '</th><th>Prochain palier</th></tr></thead><tbody>'
      + L.map(function(l){
          var g = l.gain;
          var col = g === null ? 'var(--ink3)' : g > 0 ? 'var(--ok)' : g < 0 ? 'var(--bad)' : 'var(--ink3)';
          var sv = l.res.suivant;
          return '<tr><td><strong>' + esc(l.com.nom) + '</strong></td>'
            + '<td class="num mono">' + (l.ref !== null ? pct(l.ref) : '—') + (l.refMan !== null ? '<div class="hint">saisie à la main</div>' : '') + '</td>'
            + '<td class="num mono" style="font-weight:600">' + (l.t ? pct(l.t.taux) : '—') + (l.t ? '<div class="hint">' + eur(l.t.marge) + ' / ' + eur(l.t.ca) + '</div>' : '') + '</td>'
            + '<td class="num mono" style="color:' + col + ';font-weight:600">' + (g !== null ? fmtPt(g) : '—') + '</td>'
            + '<td>' + (!l.porte.actif ? '<span class="tag mute">porte désactivée</span>' : l.porte.objCA ? '<span class="tag ' + (l.porte.ok ? 'ok' : 'bad') + '">' + pct(l.porte.val) + '</span><div class="hint">seuil ' + l.porte.seuil + ' %</div>' : '<span class="tag bad">objectif non saisi</span>') + '</td>'
            + '<td class="hint">' + esc(l.res.detail || '') + (l.res.primeBrute ? '<div>sinon ' + eur(l.res.primeBrute) + '</div>' : '') + '</td>'
            + '<td class="num mono" style="color:var(--acc2);font-weight:700">' + (l.res.prime !== null ? eur(l.res.prime) : '<span class="tag mute">à définir</span>') + '</td>'
            + '<td class="hint">' + (sv && l.res.prime !== null ? 'encore ' + fmtPt(Math.round(sv.pts * 100) / 100).replace('+','') + ' → ' + eur(sv.montant) : '—') + '</td></tr>';
        }).join('')
      + '</tbody><tfoot><tr style="border-top:2px solid var(--line2)"><td style="font-weight:600" colspan="6">Total équipe</td>'
      + '<td class="num mono" style="color:var(--acc2);font-weight:700">' + (defini ? eur(total) : '—') + '</td><td></td></tr></tfoot></table></div>';

    var refs = '<div class="grid g2">' + AVEC_OBJ().map(function(com){
      var cc = confCom(c, com.id), a = refAuto(com.id, y);
      return '<div><label class="f">' + esc(com.nom) + ' — taux de référence ' + yP + ' (%)</label>'
        + '<input type="number" step="0.01" id="pm_ref_' + com.id + '" value="' + esc(cc.ref || '') + '" placeholder="' + (a ? a.taux.toFixed(2).replace('.', ',') + ' (calculé)' : 'à saisir') + '"' + (RO ? ' disabled' : '') + '>'
        + '<div class="hint">' + (a ? 'Calculé : ' + pct(a.taux) + ' (' + eur(a.marge) + ' de marge sur ' + eur(a.ca) + ', clients de son portefeuille ' + y + '). Laisser vide pour le garder.' : 'Pas de chiffres ' + yP + ' pour ce portefeuille : saisissez le taux à la main.') + '</div></div>';
    }).join('') + '</div>';

    var regles = c.memePourTous
      ? '<div class="card" style="background:var(--bg2)"><div class="eyebrow">Règles communes à tous les portefeuilles</div>' + regleHtml(c.regle, 'pm_all') + '</div>'
      : AVEC_OBJ().map(function(com){
          return '<div class="card" style="background:var(--bg2)"><div class="eyebrow">Règles — ' + esc(com.nom) + '</div>' + regleHtml(confCom(c, com.id).regle, 'pm_' + com.id) + '</div>';
        }).join('');

    return '<div class="card">'
      + '<div class="card-h"><div><div class="eyebrow">Prime de fin d\'année · exercice ' + y + '</div><h3>Prime sur la progression de la marge</h3></div>'
      +   '<span class="tag ' + (defini ? 'ok' : 'mute') + '">' + (defini ? 'règles définies' : 'montants à définir') + '</span></div>'
      + '<p class="hint" style="margin-bottom:14px">La prime récompense les points de marge gagnés par chaque portefeuille sur l\'année ' + y + ' par rapport à son taux ' + yP + '. Taux = marge totale ÷ CA total de l\'année (moyenne pondérée), avec les mêmes règles que le tableau de bord. Aucune prime si la marge baisse. Comme toutes les primes, elle n\'est due que si l\'objectif CA annuel est atteint (même seuil que la porte des primes mensuelles).'
      +   (enCours ? ' L\'année n\'étant pas finie, la prime affichée est celle qui serait due si l\'année s\'arrêtait aujourd\'hui.' : '') + '</p>'
      + tableau
      + '</div>'
      + '<div class="card">'
      + '<div class="card-h"><h3>Réglages ' + y + '</h3>' + (RO ? '' : '<button class="btn sm" onclick="pmEnregistrer()">Enregistrer</button>') + '</div>'
      + '<h4 style="margin:4px 0 8px">Taux de référence</h4>' + refs
      + '<h4 style="margin:18px 0 8px">Montants</h4>'
      + '<label style="display:flex;gap:8px;align-items:center;margin-bottom:12px;cursor:pointer"><input type="checkbox" id="pm_tous" style="width:auto" ' + (c.memePourTous ? 'checked' : '') + (RO ? ' disabled' : ' onchange="pmBasculer()"') + '> Mêmes règles pour tous les portefeuilles</label>'
      + regles
      + '<p class="hint" style="margin-top:10px">Les réglages sont propres à l\'exercice choisi en haut (' + y + '). Choisissez 2027 pour préparer la prime de l\'an prochain.</p>'
      + '</div>';
  };

  window.primeMarge = function(id, y){ var l = lignes(y || YEAR).find(function(x){ return x.com.id === id; }); return l ? l.res.prime : null; };
})();
