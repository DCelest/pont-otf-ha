// Lot 20, HB : le package HA du plan de la semaine. Lecture du YAML seulement : aucun appel à Home Assistant.
// La version privée de la ferme, si elle est là, doit être le modèle au nom du téléphone près ; rien d'elle n'est affiché.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const RACINE = path.join(import.meta.dirname, '..');
type Objet = Record<string, unknown>;
type Paquet = Record<'input_boolean' | 'input_datetime' | 'input_text' | 'script', Record<string, Objet>> & { automation: Objet[] };
const lire = (...f: string[]) => parse(readFileSync(path.join(RACINE, ...f), 'utf8')) as Paquet;
const modele = lire('docs', 'ha', 'plan_semaine.exemple.yaml');

/** Tous les objets du YAML, à toute profondeur. */
function objets(v: unknown): Objet[] {
  if (Array.isArray(v)) return v.flatMap(objets);
  if (v === null || typeof v !== 'object') return [];
  return [v as Objet, ...Object.values(v).flatMap(objets)];
}
/** Les services appelés (ni les boutons de la notification, ni le filtre d'événement des deux réponses). */
const REPONSES = ['{{ action_valider }}', '{{ action_refuser }}', '{{ action_recalculer }}'];
const actions = (v: unknown) => objets(v).filter((o) => typeof o.action === 'string' && !REPONSES.includes(o.action));
const noms = (v: unknown) => [...new Set(actions(v).map((o) => o.action as string))].sort();

describe('package HA du plan de la semaine', () => {
  it('tous les identifiants créés commencent par ferme_ ; l\'alias donne le même nom d\'entité', () => {
    expect(Object.keys(modele).sort()).toEqual(['automation', 'input_boolean', 'input_datetime', 'input_text', 'script']);
    const cles = [modele.input_boolean, modele.input_datetime, modele.input_text, modele.script].flatMap((o) => Object.keys(o));
    const automatisations = modele.automation.map((a) => a.id as string);
    expect([...cles, ...automatisations].filter((c) => !c.startsWith('ferme_'))).toEqual([]);
    expect(automatisations).toEqual(['ferme_plan_initialiser', 'ferme_plan_vannes', 'ferme_plan_heures', 'ferme_plan_dimanche', 'ferme_plan_mercredi', 'ferme_plan_recalcul', 'ferme_plan_trop_tard', 'ferme_plan_rappel']);
    for (const a of modele.automation) expect((a.alias as string).toLowerCase().replaceAll(' ', '_')).toBe(a.id);
  });

  it('seulement des services connus : rien n\'ouvre une vanne, ne réactive un programmateur ni ne pousse un programme', () => {
    expect(noms(modele)).toEqual([
      'button.press', 'input_boolean.turn_on', 'input_datetime.set_datetime', 'input_text.set_value', 'logbook.log', 'notify.mobile_app_exemple',
      'persistent_notification.create', 'persistent_notification.dismiss', 'script.turn_on',
      'solem_irrigation.create_backup', 'solem_irrigation.set_program_schedule',
    ]);
  });

  it('les deux appels à Solem sont dans un seul script, derrière le verrou « à blanc » ; durations, et start_times seulement s\'il y en a (lot 26)', () => {
    const { ferme_plan_appeler_solem: appel, ...autres } = modele.script;
    expect(noms([autres, modele.automation]).filter((n) => n.startsWith('solem'))).toEqual([]);
    const verrou = (appel!.sequence as Objet[])[0]!;
    expect(verrou.condition).toBe('template');
    expect(verrou.value_template).toContain("is_state('input_boolean.ferme_plan_a_blanc', 'off')");
    const envoi = actions(appel).filter((o) => o.action === 'solem_irrigation.set_program_schedule');
    // Lot 27d : programme complet en un appel ; puis les deux formes d'avant (« declare », ou tout à 0 min).
    expect(envoi.map((o) => Object.keys(o.data as Objet).sort())).toEqual([
      ['durations', 'program', 'schedule_type', 'start_times', 'water_budget', 'weekdays'], ['durations', 'program', 'start_times'], ['durations', 'program'],
    ]);
    expect(envoi[0]!.data).toMatchObject({ schedule_type: 'weekly', water_budget: 100 });
    // Aucune erreur masquée : l'accusé n'est écrit qu'après un appel réussi.
    expect(objets(modele).some((o) => 'continue_on_error' in o)).toBe(false);
  });

  it('9h : les heures de proposition suivent celles du pont, gardées dans HA ; rien n\'est proposé ni envoyé par cette copie', () => {
    const a = (id: string) => modele.automation.find((x) => x.id === id)!;
    expect(['dimanche', 'mercredi'].map((j) => (a(`ferme_plan_${j}`).triggers as Objet[]).map((t) => [t.trigger, t.at]))).toEqual([[['time', 'input_datetime.ferme_plan_heure_dimanche']], [['time', 'input_datetime.ferme_plan_heure_mercredi']]]);
    const h = a('ferme_plan_heures');
    expect(noms(h)).toEqual(['input_datetime.set_datetime']);
    expect((objets(h).find((o) => 'for_each' in o)!.for_each as Objet[]).map((x) => [x.entite, x.attribut, x.defaut])).toEqual([
      ['input_datetime.ferme_plan_heure_dimanche', 'heure_dimanche', '20:00'], ['input_datetime.ferme_plan_heure_mercredi', 'heure_mercredi', '07:00'],
    ]);
    const messages = readFileSync(path.join(RACINE, 'src', 'reglages', 'messages.ts'), 'utf8');
    for (const x of ['heure_dimanche', 'heure_mercredi']) expect(messages).toContain(`${x}: string | null`);
  });

  it('le bilan lu à la fin du script est défini à son premier niveau (portée des variables de HA)', () => {
    const premier = (modele.script.ferme_plan_envoyer!.sequence as Objet[]).flatMap((o) => Object.keys((o.variables ?? {}) as Objet));
    for (const v of ['titre_fin', 'bilan', 'faits', 'echecs', 'sautes', 'a_envoyer', 'refus', 'reel', 'filtre', 'entrees', 'fin_filtre', 'heures_prevues', 'motif_heures', 'fin_heures']) expect(premier).toContain(v);
  });

  it('texte du téléphone (lot 21) : le court part au téléphone, le complet dans Home Assistant, sans ligne vide', () => {
    const proposer = modele.script.ferme_plan_proposer;
    const v = Object.assign({}, ...objets(proposer).map((o) => o.variables ?? {})) as Record<string, string>;
    expect(JSON.stringify(proposer)).toContain('"texte":"{{ texte_court | truncate(1800');
    expect(v.texte_court).toContain("select('ne', '') | join('\\n')");
    expect(v.texte_court).toContain('ligne_meteo');
    expect(actions(proposer).some((o) => o.action === 'persistent_notification.create' && String((o.data as Objet).message).includes('{{ detail }}'))).toBe(true);
  });

  it('lot 24 (pont 0.4.0) : méthode du besoin dans la ligne météo, « sol X % » par station ; absents d\'un pont plus ancien : rien ajouté', () => {
    const v = Object.assign({}, ...objets(modele.script.ferme_plan_proposer).map((o) => o.variables ?? {})) as Record<string, string>;
    expect(v.ligne_meteo).toContain("{'bilan': ' (avec le bilan du sol)', 'brut': ' (sans bilan)'}.get(plan.methode | default('', true), '')");
    expect(v.lignes).toContain("{% set sols = e.remplissages_pct | default({}, true) %}");
    expect(v.lignes).toContain("((', sol ' ~ r ~ ' %') if r is number else '')");
    // Toujours court : une parenthèse par station, le détail (manque, vérification) reste dans les capteurs.
    expect(v.texte_court).toContain('p.stations');
  });

  it('filtre des stations (lot 21, ID) : figé à la proposition, transmis à l\'envoi ; jamais réglé ou changé = refusé ; seules les stations gardées partent', () => {
    expect(modele.input_text.ferme_plan_stations_autorisees).toMatchObject({ max: 255 });
    const proposer = JSON.stringify(modele.script.ferme_plan_proposer);
    expect(proposer).toContain('"filtre":"{{ states(\'input_text.ferme_plan_stations_autorisees\') }}"');
    expect(proposer).toContain('"filtre":"{{ filtre }}"');
    const v = Object.assign({}, ...(modele.script.ferme_plan_envoyer!.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
    expect(v.filtre).toBe("{{ filtre | default('unknown') }}");
    for (const t of ["filtre in ['unknown', 'unavailable']", 'jamais été réglé', 'a changé depuis la proposition', 'illisible']) expect(v.refus).toContain(t);
    expect(v.bruts).toContain("selectattr(0, 'in', tri.oui)");
    const verrou = (modele.script.ferme_plan_appeler_solem!.sequence as Objet[])[0]!;
    expect(verrou.value_template).toContain("states('input_text.ferme_plan_stations_autorisees') not in ['unknown', 'unavailable']");
  });

  it('interrupteur à blanc sans « initial », allumé au premier démarrage', () => {
    expect(objets(modele).some((o) => 'initial' in o)).toBe(false);
    const init = modele.automation[0]!;
    expect(actions(init).map((o) => (o.target as Objet).entity_id)).toEqual([
      'input_boolean.ferme_plan_a_blanc', 'input_datetime.ferme_plan_derniere_validation', 'input_boolean.ferme_plan_initialise_jours',
    ]);
    // Lot 27d : l'ancien nom n'est plus lu nulle part, donc la mise à jour rallume le mode à blanc.
    expect(JSON.stringify(modele)).not.toMatch(/ferme_plan_initialise(?!_jours|r)/);
  });

  it('attentes toujours bornées ; toute entité ferme_ citée existe dans le package', () => {
    for (const o of objets(modele)) if ('wait_template' in o || 'wait_for_trigger' in o) expect(o.timeout).toBeDefined();
    const texte = JSON.stringify(modele);
    for (const [, domaine, nom] of texte.matchAll(/\b(input_boolean|input_datetime|input_text|script)\.(ferme_[a-z_]+)/g)) {
      expect(Object.keys(modele[domaine as 'script'])).toContain(nom);
    }
  });

  it('bouton « Recalculer » (lot 22, IF) : un seul button.press, sur le bouton du pont, dans un seul script ; jamais un bouton Solem', () => {
    const appuis = actions(modele).filter((o) => o.action === 'button.press');
    expect(appuis.map((o) => (o.target as Objet).entity_id)).toEqual(['button.pont_otf_recalculer_plan']);
    const { ferme_plan_recalculer: recalculer, ...autres } = modele.script;
    expect(noms([autres, modele.automation])).not.toContain('button.press');
    // Ce que fait le script, dans l'ordre : contrôle, appui, attente bornée à 5 min, nouvelle proposition (pas d'envoi).
    expect(recalculer!.mode).toBe('single');
    const texte = JSON.stringify(recalculer);
    expect(texte).toContain('"timeout":"00:05:00"');
    expect(texte).toContain('"entity_id":"script.ferme_plan_proposer"');
    expect(texte).toContain('"relance":true');
    expect(texte).toContain('"recalcul_vu":"{{ wait.completed }}"');
    expect(texte).not.toContain('ferme_plan_envoyer');
    expect(texte).toContain("now().weekday() == 2 if type_plan == 'mercredi' else now().weekday() == 6 if type_plan == 'dimanche' else now().weekday() not in [2, 6]");
  });

  it('« Recalculer » seulement si le plan manque, est en erreur, d\'un autre type ou trop vieux ; même heure limite ; action unique', () => {
    const proposer = modele.script.ferme_plan_proposer!;
    const v = Object.assign({}, ...objets(proposer).map((o) => o.variables ?? {})) as Record<string, string>;
    for (const t of ["raison != 'ok'", "is_state('sensor.pont_otf_etat', 'ok')", 'plan.calcule_le is none or plan.erreur', 'age_h >= 6', 'secondes >= 600']) {
      expect(v.bouton_recalculer).toContain(t);
    }
    // « rien à proposer » et « plan maintenu » viennent après ces cas dans « raison » : le bouton ne s'y montre pas.
    expect(v.bouton_recalculer).not.toContain('maintenu');
    expect(v.action_recalculer).toMatch(/^FERME_PLAN_RECALCULER_.*now\(\)\.timestamp\(\)/);
    expect(v.limite_ts).toContain("limite | default(0) | float(0) > 0");
    expect(JSON.stringify(proposer)).toContain('"limite":"{{ limite_ts | int }}"');
    expect(JSON.stringify(proposer)).toContain("{{ [{'action': action_recalculer, 'title': 'Recalculer'}] if bouton_recalculer else [] }}");
    // Après « Recalculer », le mercredi n'attend pas 50 min un plan qui ne viendra pas.
    expect(JSON.stringify(proposer)).toContain("type_plan | default('') == 'mercredi' and relance | default(false) != true");
    // Un vieux bouton touché pendant le recalcul n'est pas pris pour « trop tard ».
    expect(JSON.stringify(modele.automation.find((a) => a.id === 'ferme_plan_trop_tard'))).toContain("is_state('script.ferme_plan_recalculer', 'off')");
  });

  it('lot 25 : « Ferme plan recalcul » propose un recalcul en semaine ; jamais au rechargement ni au redémarrage de HA ; rien pendant « Recalculer »', () => {
    const a = modele.automation.find((x) => x.id === 'ferme_plan_recalcul')!;
    // Seulement des changements d'attributs du capteur du plan : ni heure, ni démarrage, ni rechargement.
    expect((a.triggers as Objet[]).map((t) => [t.trigger, t.entity_id, t.attribute])).toEqual([
      ['state', 'sensor.pont_otf_plan_semaine', 'calcule_le'], ['state', 'sensor.pont_otf_plan_semaine', 'recalcul_sans_proposition'],
    ]);
    const condition = (a.conditions as Objet[])[0]!.value_template as string;
    // Capteur vide avant (redémarrage de HA, retour du broker) : rien.
    expect(condition).toContain('trigger.from_state.attributes.calcule_le is not none');
    expect(condition).toContain("is_state('script.ferme_plan_recalculer', 'off')");
    const texte = JSON.stringify(a);
    expect(texte).toContain("trigger.to_state.attributes.type | default('') == 'recalcul'");
    expect(texte).toContain('"type_plan":"recalcul"');
    // Ce qu'elle appelle : le script « proposer » (contrôles, puis Valider / Refuser) et une notification. Aucun envoi.
    expect(noms(a)).toEqual(['logbook.log', 'script.turn_on']);
    expect(texte).not.toContain('ferme_plan_envoyer');
    expect(texte).not.toContain('button.');
  });

  it('lot 25 : la période dans le titre et la ligne météo ; la méthode copiée (elle manquait à la copie figée) ; clé unique par recalcul', () => {
    const proposer = modele.script.ferme_plan_proposer!;
    // Les variables du premier niveau du script (celles des notifications ont parfois le même nom).
    const v = Object.assign({}, ...(proposer.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
    expect(JSON.stringify(proposer)).toContain("'methode': state_attr('sensor.pont_otf_plan_semaine', 'methode')");
    expect(v.periode).toContain("'du ' ~ jour(plan.debut) ~ ' au ' ~ jour(plan.fin)");
    expect(v.titre).toContain("'recalcul': 'plan recalculé'");
    expect(v.titre).toContain('periode');
    expect(v.ligne_meteo).toContain('periode');
    expect(v.cle).toContain("if plan.type == 'recalcul'");
    expect(v.bouton_recalculer).toContain('bon_jour');
    expect(v.bon_jour).toContain('not in [2, 6]');
    // Après « Recalculer », un recalcul sans proposition est dit ; l'attente du script finit sur un nouveau motif.
    expect(v.motif).toContain("le recalcul n'a rien proposé");
    expect(JSON.stringify(modele.script.ferme_plan_recalculer)).toContain('!= avant_refus');
    // Toutes les listes de types acceptent le recalcul.
    for (const s of [modele.script.ferme_plan_proposer, modele.script.ferme_plan_recalculer]) {
      expect(JSON.stringify(s)).toContain('"options":["dimanche","mercredi","recalcul"]');
    }
  });

  it('lot 25 (ND) : filtre relu avant chaque appel à Solem ; stations filtrées marquées ; mercredi « maintenu » seulement si le dimanche a été validé', () => {
    const envoyer = JSON.stringify(modele.script.ferme_plan_envoyer);
    expect(envoyer).toContain('"filtre_inchange":"{{ states(\'input_text.ferme_plan_stations_autorisees\') | string | trim == filtre | string | trim }}"');
    expect(envoyer).toContain('"value_template":"{{ actif and filtre_inchange and interdictions_inchangees and not arretee }}"');
    const proposer = modele.script.ferme_plan_proposer!;
    const v = Object.assign({}, ...(proposer.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
    expect(v.lignes).toContain("('' if garde else ' [non envoyée : filtre]')");
    expect(v.maintenu).toContain('and ref_validee');
    expect(v.ref_validee).toContain("states('input_text.ferme_plan_dernier_valide')");
    // Un plan du dimanche sans calcule_le ne compte jamais comme validé (input_text encore vide).
    expect(v.ref_validee).toContain("not in ['', 'None']");
    expect(v.a_proposer_ha).toContain('not ref_validee');
    expect(v.raison).toContain('not a_proposer_ha');
    expect(v.texte_court).toContain('ligne_validation');
    // Écrit à « Valider » (à blanc compris), avant l'envoi.
    expect(JSON.stringify(proposer)).toContain('"entity_id":"input_text.ferme_plan_dernier_valide"},"data":{"value":"{{ plan.calcule_le }}"}');
    expect(modele.input_text.ferme_plan_dernier_valide).toMatchObject({ max: 100 });
  });

  it('lot 26 (GE) : heures de départ envoyées avec les durées seulement si la chaîne est complète, hors de la plage d\'arrosage ; dites sinon', () => {
    const envoyer = modele.script.ferme_plan_envoyer!;
    const v = Object.assign({}, ...(envoyer.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
    // Aucune heure calculée (pont d'avant la 0.5.0, ou enchaînement non réglé) : rien à dire, rien d'envoyé.
    expect(v.heures_prevues).toContain("map(attribute='start_times') | map('default', [], true) | select");
    expect(v.motif_heures).toContain('{% if not heures_prevues %}aucune heure calculée');
    expect(v.motif_heures).toContain("des stations sont écartées par le filtre");
    expect(v.motif_heures).toContain("rejectattr('motif', 'in', ['', 'programmateur inactif'])");
    expect(v.motif_heures).toContain('{% elif fen.debut <= maintenant and maintenant < fen.fin %}');
    expect(v.motif_heures).toContain("plage d'arrosage inconnue");
    expect(v.motif_heures).toContain('heures illisibles');
    expect(v.motif_heures!.trim()).toMatch(/\{% else %\}\s*\{% endif %\}$/);
    // Les heures ne partent qu'avec un motif vide ; sinon, liste vide (Solem garde ses heures).
    expect(v.a_envoyer).toContain("{% set avec = heures_prevues and motif_heures == '' %}");
    expect(v.a_envoyer).toContain("start_times=(e.start_times | default([], true) | list if avec or complet else [])");
    expect(v.fin_heures).toContain("if heures_prevues and motif_heures != '' else []");
    expect(JSON.stringify(envoyer)).toContain('"start_times":"{{ repeat.item.start_times }}"');
    expect((v.bilan ?? '') + JSON.stringify(envoyer)).toContain('+ fin_filtre + fin_heures');
    // « appeler Solem » : les heures contrôlées une seconde fois, l'appel avec start_times seulement si la liste n'est pas vide.
    const appel = JSON.stringify(modele.script.ferme_plan_appeler_solem);
    expect(appel).toContain("select('match', '^([01][0-9]|2[0-3]):[0-5][0-9]$') | list | length == start_times | length");
    expect(appel).toContain('start_times | length > 0');
    // Proposition : la ligne des heures, courte, sur le téléphone et dans Home Assistant ; copiée dans la copie figée.
    const proposer = modele.script.ferme_plan_proposer!;
    const pv = Object.assign({}, ...(proposer.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
    expect(pv.plan).toContain("'enchainement': state_attr('sensor.pont_otf_plan_semaine', 'enchainement')");
    expect(pv.ligne_heures).toContain('{{ en.ligne }}');
    expect(pv.ligne_heures).toContain('(pas envoyées : filtre des stations)');
    expect(pv.texte_court).toContain('ligne_heures');
    expect(pv.detail).toContain('ligne_heures');
  });

  it('lot 28 : programmateur en attente (Bluetooth) dit en tête de la proposition, comme à l\'envoi ; les conditions d\'envoi ne changent pas', () => {
    const v = (x: Objet) => Object.assign({}, ...(x.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
    const p = v(modele.script.ferme_plan_proposer!);
    expect(p.ligne_attente).toContain("is_state_attr(c, 'pending_push', true)");
    expect(p.ligne_attente).toContain("elif not is_state_attr(c, 'pending_push', false)");
    expect(p.texte_court).toContain('l=[ligne_attente, ligne_plage, ligne_reglages, ligne_meteo');
    expect(p.detail).toContain('ligne_attente');
    expect(v(modele.script.ferme_plan_envoyer!).controles).toContain("{% elif not is_state_attr(capteur, 'pending_push', false) %}{% set motif = 'un changement attend déjà dans Solem, pas encore reçu");
  });

  describe('lot 29 (8d) : une interdiction changée depuis le calcul bloque le plan déjà proposé', () => {
    const v = (x: Objet) => Object.assign({}, ...objets(x).map((o) => o.variables ?? {})) as Record<string, string>;
    const p = v(modele.script.ferme_plan_proposer!);
    const e = v(modele.script.ferme_plan_envoyer!);
    const CAPTEUR = "state_attr('sensor.pont_otf_reglages', 'interdictions')";
    it('le texte du calcul est dans la copie figée du plan', () => {
      expect(JSON.stringify(modele.script.ferme_plan_proposer)).toContain("'interdictions': state_attr('sensor.pont_otf_plan_semaine', 'interdictions'),");
    });
    it('refusé avant la proposition (avec « Recalculer »), à l\'envoi, et avant chaque appel à Solem ; illisible : refusé aussi', () => {
      expect(p.interdiction_changee).toBe(`{{ plan.interdictions is not none and ${CAPTEUR} != plan.interdictions }}`);
      expect(p.raison!.indexOf('elif interdiction_changee')).toBeLessThan(p.raison!.indexOf('elif maintenu'));
      expect(p.bouton_recalculer).toContain('or interdiction_changee)');
      // Pas de contrôle seulement pour un plan sans ce texte (pont d'avant la 0.10.0).
      expect(e.refus).toContain(`{% elif plan.interdictions | default(none) is not none and ${CAPTEUR} is none %}`);
      expect(e.refus).toContain(`{% elif plan.interdictions | default(none) is not none and ${CAPTEUR} != plan.interdictions %}`);
      expect(e.interdictions_inchangees).toBe(`{{ plan.interdictions | default(none) is none or ${CAPTEUR} == plan.interdictions }}`);
    });
    it('un refus de plus, jamais un envoi de plus : « refus » se lit toujours avant le premier appel réel, et « ok » reste le dernier cas', () => {
      const choix = objets(modele.script.ferme_plan_envoyer).find((o) => Array.isArray(o.choose) && JSON.stringify(o.choose).includes("refus != 'ok'") && 'default' in o)!;
      expect(JSON.stringify((choix.choose as Objet[])[1])).toContain("{{ refus != 'ok' }}");
      expect(e.refus!.trim()).toMatch(/\{% else %\}ok\s*\{% endif %\}$/);
    });
    it('un plan refusé pour cela ne compte pas comme validé ; mercredi sans aucun envoi : jamais « maintenu »', () => {
      const si = objets(modele.script.ferme_plan_proposer).filter((o) => JSON.stringify(o.then ?? '').includes('ferme_plan_dernier_valide')).at(-1)!;
      expect(JSON.stringify(si.if)).toContain(`${CAPTEUR} == plan.interdictions`);
      expect(p.maintenu).toContain('plan.envois | length > 0');
    });
    it('réglages changés dits au téléphone et dans Home Assistant', () => {
      expect(p.ligne_reglages).toContain("'Réglages changés : ' ~ plan.reglages_changes | join(' ; ')");
      for (const t of [p.texte_court, p.detail]) expect(t).toContain('ligne_reglages, ligne_meteo');
      expect(p.texte_court).toContain('ligne_attente, ligne_plage, ligne_reglages');
    });
    it('pas de proposition : les alertes de la plage et l\'heure qui irait sont dites, dans les deux notifications', () => {
      expect(p.suite).toContain("refus.alertes | default([], true) if frais");
      expect(JSON.stringify(modele.script.ferme_plan_proposer).split('~ suite').length + JSON.stringify(modele.script.ferme_plan_proposer).split('{{ suite }}').length).toBe(4);
      expect(v(modele.automation.find((a) => a.id === 'ferme_plan_recalcul')!).texte_refus).toContain('refus.alertes');
    });
  });

  it('chaque modèle Jinja du package a ses blocs fermés et ses accolades par paires (pas de moteur Jinja ici)', () => {
    const textes = (v: unknown): string[] => (typeof v === 'string' ? [v] : v !== null && typeof v === 'object' ? Object.values(v).flatMap(textes) : []);
    for (const t of textes(modele).filter((x) => /\{[{%#]/.test(x))) {
      const pile: string[] = [];
      for (const [, mot] of t.matchAll(/\{%-?\s*(\w+)/g)) {
        if (['if', 'for', 'macro'].includes(mot!)) pile.push(mot!);
        else if (mot!.startsWith('end')) expect([mot, t]).toEqual([`end${pile.pop()}`, t]);
        else expect(['set', 'elif', 'else']).toContain(mot);
      }
      expect([pile, t]).toEqual([[], t]);
      for (const [o, f] of [['{{', '}}'], ['{%', '%}'], ['{#', '#}']] as const) if (!t.includes('dict(') || o !== '{{') expect([t.split(o).length, t]).toEqual([t.split(f).length, t]);
    }
  });

  describe('session 9d : une vanne qui change de place impose le mode à blanc', () => {
    const OK = "states('input_text.ferme_plan_vannes_confirmees') == state_attr('sensor.pont_otf_reglages', 'repere_vannes') | string";
    const a = modele.automation.find((x) => x.id === 'ferme_plan_vannes')!;
    it('trois verrous, dont le dernier juste avant Solem : vannes pas confirmées, ou pont muet (« None »), rien ne part', () => {
      const v = (x: Objet) => Object.assign({}, ...(x.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
      expect(v(modele.script.ferme_plan_proposer!).a_blanc).toContain(OK);
      expect(v(modele.script.ferme_plan_envoyer!).reel).toContain(`and ${OK}`);
      expect(JSON.stringify((modele.script.ferme_plan_appeler_solem!.sequence as Objet[])[0])).toContain(`and ${OK}`);
    });
    it('rallume le mode à blanc au changement, au démarrage, et si on l\'éteint ; pont absent : ne touche à rien', () => {
      expect(a.triggers).toEqual([
        { trigger: 'state', entity_id: 'sensor.pont_otf_reglages', attribute: 'repere_vannes' }, { trigger: 'state', entity_id: 'input_boolean.ferme_plan_a_blanc', to: 'off' }, { trigger: 'homeassistant', event: 'start' },
      ]);
      expect(JSON.stringify(a.conditions)).toContain("'repere_vannes') is not none and states('input_text.ferme_plan_vannes_confirmees') != ");
      expect((a.actions as Objet[]).map((x) => x.action)).toEqual(['input_boolean.turn_on', 'persistent_notification.create']);
    });
    it('mercredi « maintenu » et « dernier validé » : seulement avec des vannes déjà confirmées', () => {
      const v = Object.assign({}, ...(modele.script.ferme_plan_proposer!.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
      expect(v.ref_validee).toContain(`and ${OK}`);
      const si = objets(modele.script.ferme_plan_proposer).filter((o) => o.if && JSON.stringify(o.then ?? '').includes('ferme_plan_dernier_valide')).at(-1)!;
      expect(JSON.stringify(si.if)).toContain(`and ${OK}`);
      // Écrit avant la confirmation : le plan qui confirme les vannes ne compte pas.
      const texte = JSON.stringify(modele.script.ferme_plan_proposer);
      expect(texte.indexOf('"entity_id":"input_text.ferme_plan_dernier_valide"')).toBeLessThan(texte.indexOf('"entity_id":"input_text.ferme_plan_vannes_confirmees"'));
    });
    it('confirmées à « Valider » seulement, si le plan porte le texte du pont d\'aujourd\'hui', () => {
      const ecrit = objets(modele).filter((o) => o.action === 'input_text.set_value' && JSON.stringify(o).includes('ferme_plan_vannes_confirmees'));
      expect(ecrit).toHaveLength(1);
      const si = objets(modele.script.ferme_plan_proposer).filter((o) => JSON.stringify(o.then ?? '').includes('ferme_plan_vannes_confirmees'));
      expect(JSON.stringify(si[0]!.if)).toContain("reponse == 'validé'");
      expect(JSON.stringify(si.at(-1)!.if)).toContain("state_attr('sensor.pont_otf_reglages', 'interdictions') == plan.interdictions");
    });
  });

  describe('lot 27d : envoi complet des jours choisis par le pont', () => {
    const variables = (x: Objet) => Object.assign({}, ...(x.sequence as Objet[]).map((o) => o.variables ?? {})) as Record<string, string>;
    const p = variables(modele.script.ferme_plan_proposer!);
    const e = variables(modele.script.ferme_plan_envoyer!);
    const appel = modele.script.ferme_plan_appeler_solem!;
    it('mêmes verrous que le reste : à blanc, filtre, Valider ; un pont d\'avant la 0.8.0 est refusé', () => {
      expect(p.plan).toContain("state_attr('sensor.pont_otf_plan_semaine', 'envois') or state_attr('sensor.pont_otf_plan_semaine', 'envois_pont') or []");
      expect(p.a_blanc).toBe("{{ not (is_state('input_boolean.ferme_plan_a_blanc', 'off') and is_state('input_boolean.ferme_plan_initialise_jours', 'on')\n   and states('input_text.ferme_plan_vannes_confirmees') == state_attr('sensor.pont_otf_reglages', 'repere_vannes') | string) }}");
      expect(e.reel).toContain('a_blanc | default(true) is false');
      expect(e.refus).toContain("{% if pont and plan.envois | selectattr('premier_jour', 'undefined') | list %}le pont est trop ancien");
      expect(e.prevus).toContain('p.jours_texte');
    });
    it('un motif par contrôle d\'avant l\'envoi (PROPOSITION-7 § 4.4)', () => {
      for (const t of [
        "{% elif p.ecartees %}{% set motif = 'filtre' %}", 'une station sans durée', 'jours ou heure pas calculés', 'programmes de Solem illisibles', 'nom introuvable dans Solem',
        'désactivé à la main dans Solem', 'autre programme actif, inconnu du pont', 'mais inconnue du pont', 'un changement attend déjà dans Solem', 'arrosage en cours, ou dans moins de 15 min',
        "heure d'arrosage passée depuis le calcul",
      ]) expect(e.controles).toContain(t);
    });
    it('un doute retient toute la chaîne ; filtre, inactif et désactivé à la main ne la retiennent pas', () => {
      expect(e.programmes).toContain("selectattr('chaine', 'eq', p.chaine) | rejectattr('motif', 'in', ['', 'filtre', 'programmateur inactif', 'désactivé à la main dans Solem'])");
      expect(e.programmes).toContain('retenue à cause de');
    });
    it('relecture : un arrosage d\'avant le début du plan ne change jamais (ni doublé, ni sauté) ; la nuit compte par soir', () => {
      expect(e.controles).toContain("{% elif t.avant != t.apres %}");
      expect(e.controles).toContain("{% set decal = 43200 if e.chaine == 'nuit' else 0 %}");
    });
    it('relecture : homonyme à une majuscule près ou nom en chiffres refusé ; changement en attente inconnu = refusé', () => {
      expect(e.controles).toContain("homonymes | length != 1 or (p.programme | string) is match('^[0-9 ]+$')");
      expect(e.controles).toContain("not is_state_attr(capteur, 'pending_push', false)");
    });
    it('relecture : après un échec, le reste de la chaîne ne part pas, et le programme en échec est relu', () => {
      const texte = JSON.stringify(modele.script.ferme_plan_envoyer);
      expect(texte).toContain('actif and filtre_inchange and interdictions_inchangees and not arretee');
      expect(texte).toContain('chaines_arretees + [repeat.item.chaine] if pont and not reussi');
      expect(texte).toContain('a_relire + [repeat.item] if pont else a_relire');
    });
    it('jours contrôlés une seconde fois dans « appeler Solem » : codes connus, une seule heure, pas tout à 0 min', () => {
      const texte = JSON.stringify(appel);
      expect(texte).toContain("weekdays | reject('in', ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) | list | length == 0");
      expect(texte).toContain('start_times | length == 1 and durations.values() | max > 0');
      expect(texte).not.toMatch(/"enabled"/);
    });
    it('relu après l\'envoi : 30 fois 20 s au plus, sans nouvel envoi dans la boucle ; sinon « À VÉRIFIER » et le nom de la sauvegarde', () => {
      const boucle = objets(modele.script.ferme_plan_envoyer).find((o) => 'until' in o)!;
      expect(JSON.stringify(boucle.until)).toContain('repeat.index >= 30');
      expect(actions(boucle)).toEqual([]);
      for (const t of ['pending_push', 'solem.days', 'solem.start_times', 'water_budget', 'solem.enabled', 'durée st. ']) expect(JSON.stringify(boucle)).toContain(t);
      expect(JSON.stringify(modele.script.ferme_plan_envoyer)).toContain('Sauvegarde : « Plan ');
    });
  });

  const prive = path.join(RACINE, 'prive', 'ha', 'ferme_plan_semaine.yaml');
  it.skipIf(!existsSync(prive))('version de la ferme : le modèle, au téléphone près', () => {
    const ferme = JSON.stringify(lire('prive', 'ha', 'ferme_plan_semaine.yaml')).replace(/notify\.mobile_app_[a-z0-9_]+/, 'notify.mobile_app_exemple');
    expect(ferme === JSON.stringify(modele)).toBe(true);
  });
});
