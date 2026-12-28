// Offres commerciales, aides sociales, audiences : trois modules, un seul écran (2026-12-28).
// Ce fichier dit ce qui change d'un module à l'autre ; l'écran ne connaît que la forme commune « Demande ».
import type { StatAccent } from '../stat-card/stat-card';

export type ModuleDemande = 'OFFRE' | 'AIDE' | 'AUDIENCE';
export type Decision = 'EN_TRAITEMENT' | 'VALIDER' | 'REJETER' | 'EN_ATTENTE';

export interface DirectionInfo { iddirection: number; nom: string; accronyme: string }
export interface Piece { chemin: string; libelle: string; nom: string }
export interface Ligne { libelle: string; valeur: string }

export interface Demande {
  id: number;
  statut: string;
  /** Déposée par un candidat (sinon créée par un agent : elle ne se décide pas). */
  deCandidat: boolean;
  type: string;
  typeLibelle: string;
  objet: string;
  description: string;
  nom: string;
  initiales: string;
  email: string;
  telephone: string;
  ifu: string;
  direction: DirectionInfo | null;
  transferePar: string;
  transfereLe: string | null;
  creeLe: string;
  majLe: string;
  pieces: Piece[];
  /** Réponse faite au demandeur : motif de refus ou commentaire. */
  reponse: string;
  /** Rendez-vous fixé par la SONABHY. */
  rdvDate: string;
  rdvHeure: string;
  /** Audience : date demandée par le candidat. */
  souhaitDate: string;
  souhaitHeure: string;
  urgent: boolean;
  precisions: Ligne[];
  /** Ligne reçue du serveur, pour le formulaire de modification. */
  brut: any;
}

export interface VueDemande {
  cle: string;
  libelle: string;
  garde: (d: Demande) => boolean;
  carte?: { sous: string; accent: StatAccent; icone: string };
}

export interface ConfigModule {
  titre: string;
  /** « offre », pour les phrases : « 3 demandes d'offre ». */
  demande: string;
  permission: string;
  api: string;
  /** Statuts envoyés au serveur pour valider et refuser. */
  statutValide: string;
  statutRejete: string;
  verbeValider: string;
  statuts: string[];
  vues: VueDemande[];
}

/** Au-delà, une demande sans réponse est signalée. */
export const DELAI_ALERTE_JOURS = 30;

const ICONES = {
  horloge: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  alerte: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  valide: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
  refus: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
  agenda: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z',
};

const LIBELLES_STATUT: Record<string, string> = {
  EN_ATTENTE: 'En attente', EN_TRAITEMENT: 'En traitement', VALIDEE: 'Validée', REJETEE: 'Rejetée',
  ACCEPTE: 'Acceptée', REJETE: 'Rejetée', ANNULE: 'Annulée',
  BROUILLON: 'Brouillon', ACTIVE: 'Active', CLOTUREE: 'Clôturée',
};
export const libelleStatut = (s: string) => LIBELLES_STATUT[s] ?? s;

const LIBELLES_TYPE: Record<string, string> = {
  MEDICAL: 'Médicale', SCOLAIRE: 'Scolaire', FUNERAILLES: 'Funérailles', SANTE: 'Santé', EDUCATION: 'Éducation',
  DECES: 'Décès', MATERNITE: 'Maternité', FICHIER: 'Lettre jointe', FORMULAIRE: 'Formulaire',
};
export const libelleType = (t: string) =>
  LIBELLES_TYPE[t] ?? (t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase().replace(/_/g, ' ') : '');

const ACTIONS_AUDIENCE: Record<string, string> = {
  A_TELEPHONER: 'À téléphoner', EST_PASSE: 'Est passé(e)', RAPPELLERA: 'Rappellera',
  DEMANDE_RAPPEL: 'Demande un rappel', VEUT_VOIR: 'Veut vous voir', URGENT: 'Urgent',
};

export const TYPES: Record<'OFFRE' | 'AIDE', string[]> = {
  OFFRE: ['PARTENARIAT', 'DISTRIBUTION', 'VENTE', 'SERVICE', 'AUTRE'],
  AIDE: ['SCOLAIRE', 'MEDICAL', 'FUNERAILLES', 'MARIAGE', 'NAISSANCE', 'LOGEMENT', 'AUTRE'],
};

/** Date du jour au format AAAA-MM-JJ, à l'heure de l'utilisateur. */
export const aujourdhui = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Jours écoulés depuis le dépôt. */
export const anciennete = (d: Demande): number =>
  Math.max(0, Math.floor((Date.now() - new Date(d.creeLe).getTime()) / 86400000));

export const estOuverte = (d: Demande) => d.statut === 'EN_ATTENTE' || d.statut === 'EN_TRAITEMENT';
export const dateRetenue = (d: Demande) => d.rdvDate || d.souhaitDate;

/** Demande qui attend depuis trop longtemps, ou audience dont la date demandée est passée sans réponse. */
export const estEnRetard = (d: Demande, module: ModuleDemande): boolean =>
  estOuverte(d) && (module === 'AUDIENCE' ? !!d.souhaitDate && d.souhaitDate < aujourdhui() : anciennete(d) > DELAI_ALERTE_JOURS);

const vuesCourrier = (module: ModuleDemande): VueDemande[] => [
  { cle: 'A_TRAITER', libelle: 'À traiter', garde: estOuverte, carte: { sous: 'Décision attendue', accent: 'amber', icone: ICONES.horloge } },
  { cle: 'RETARD', libelle: `Plus de ${DELAI_ALERTE_JOURS} jours`, garde: (d) => estEnRetard(d, module), carte: { sous: 'Toujours sans décision', accent: 'orange', icone: ICONES.alerte } },
  { cle: 'VALIDEE', libelle: 'Validées', garde: (d) => d.statut === 'VALIDEE', carte: { sous: 'Réponse favorable', accent: 'emerald', icone: ICONES.valide } },
  { cle: 'REJETEE', libelle: 'Rejetées', garde: (d) => d.statut === 'REJETEE', carte: { sous: 'Réponse défavorable', accent: 'red', icone: ICONES.refus } },
  { cle: 'TOUTES', libelle: 'Toutes', garde: () => true },
];

const estAVenir = (d: Demande) => d.statut === 'ACCEPTE' && dateRetenue(d) >= aujourdhui();

export const CONFIGS: Record<ModuleDemande, ConfigModule> = {
  OFFRE: {
    titre: 'Offres commerciales', demande: "d'offre", permission: 'OFFRE', api: 'offres',
    statutValide: 'VALIDEE', statutRejete: 'REJETEE', verbeValider: 'Valider',
    statuts: ['EN_ATTENTE', 'EN_TRAITEMENT', 'VALIDEE', 'REJETEE', 'BROUILLON', 'ACTIVE', 'CLOTUREE'],
    vues: vuesCourrier('OFFRE'),
  },
  AIDE: {
    titre: 'Aides sociales', demande: "d'aide", permission: 'AIDE', api: 'aides',
    statutValide: 'VALIDEE', statutRejete: 'REJETEE', verbeValider: 'Valider',
    statuts: ['EN_ATTENTE', 'EN_TRAITEMENT', 'VALIDEE', 'REJETEE', 'BROUILLON', 'ACTIVE', 'CLOTUREE'],
    vues: vuesCourrier('AIDE'),
  },
  AUDIENCE: {
    titre: 'Audiences', demande: "d'audience", permission: 'DEMANDE_AUDIENCE', api: 'demandes-audience',
    statutValide: 'ACCEPTE', statutRejete: 'REJETE', verbeValider: 'Accepter',
    statuts: ['EN_ATTENTE', 'ACCEPTE', 'REJETE', 'ANNULE'],
    vues: [
      { cle: 'A_TRAITER', libelle: 'À traiter', garde: estOuverte, carte: { sous: 'Réponse attendue', accent: 'amber', icone: ICONES.horloge } },
      { cle: 'RETARD', libelle: 'Date dépassée', garde: (d) => estEnRetard(d, 'AUDIENCE'), carte: { sous: 'Date demandée passée, sans réponse', accent: 'orange', icone: ICONES.alerte } },
      { cle: 'A_VENIR', libelle: 'À venir', garde: estAVenir, carte: { sous: 'Audiences acceptées', accent: 'emerald', icone: ICONES.agenda } },
      { cle: 'ARCHIVES', libelle: 'Archives', garde: (d) => !estOuverte(d) && !estAVenir(d), carte: { sous: 'Passées, rejetées ou annulées', accent: 'slate', icone: ICONES.valide } },
      { cle: 'TOUTES', libelle: 'Toutes', garde: () => true },
    ],
  },
};

const jour = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const heure = (v: unknown) => (v ? String(v).slice(0, 5) : '');
const initialesDe = (nom: string) =>
  nom.split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase() || '?';

/** Traduit une ligne du serveur dans la forme commune. */
export function versDemande(module: ModuleDemande, b: any): Demande {
  const personne = b.candidatCreateur || b.candidat || b.agentCreateur;
  const nom = personne ? `${personne.prenom || ''} ${personne.nom || ''}`.trim() : 'Administration';
  const commun = {
    nom, initiales: initialesDe(nom),
    email: personne?.email || '', telephone: personne?.telephone || '', ifu: personne?.ifu || '',
    direction: b.direction || null, transferePar: b.transferePar || '', transfereLe: b.transfereDate || null,
    creeLe: b.createdDate, majLe: b.lastModifiedDate, brut: b,
  };
  if (module === 'AUDIENCE') {
    const formulaire = b.modeSoumission === 'FORMULAIRE';
    return {
      ...commun, id: b.iddemande, statut: b.status, deCandidat: true,
      type: b.modeSoumission, typeLibelle: libelleType(b.modeSoumission),
      objet: b.pourM ? `Audience avec ${b.pourM}` : "Demande d'audience",
      description: b.motif || '',
      pieces: b.fichier_filename ? [{ chemin: 'fichier', libelle: "Lettre de demande d'audience", nom: b.fichier_filename }] : [],
      reponse: b.commentaireAdmin || '',
      rdvDate: jour(b.dateAudienceConfirmee), rdvHeure: heure(b.heureAudienceConfirmee),
      souhaitDate: jour(b.dateAudience), souhaitHeure: heure(b.heureAudience),
      urgent: b.actionCochee === 'URGENT',
      precisions: formulaire ? [
        { libelle: 'Pour M. / Mme', valeur: b.pourM || '' },
        { libelle: 'Pendant', valeur: b.pendant === 'ABSENCE' ? 'Son absence' : b.pendant === 'PRESENCE' ? 'Sa présence' : '' },
        { libelle: 'Action', valeur: b.actionCochee ? ACTIONS_AUDIENCE[b.actionCochee] ?? b.actionCochee : '' },
        { libelle: 'Contact', valeur: b.contact || '' },
      ].filter((l) => l.valeur) : [],
    };
  }
  const offre = module === 'OFFRE';
  const type = offre ? b.typeOffre : b.typeAide;
  const dossier = offre ? 'demandeOffre' : 'demandeAide';
  const pieces: Piece[] = [];
  if (b[`${dossier}_filename`]) pieces.push({ chemin: `fichier/${dossier}`, libelle: 'Dossier de demande', nom: b[`${dossier}_filename`] });
  if (b.cnib_filename) pieces.push({ chemin: 'fichier/cnib', libelle: 'CNIB', nom: b.cnib_filename });
  return {
    ...commun, id: offre ? b.idoffres : b.idaide, statut: offre ? b.statusOffre : b.statusAide,
    deCandidat: b.creePar === 'CANDIDAT', type, typeLibelle: libelleType(type),
    objet: b.titre || 'Sans objet', description: b.description || '', pieces, reponse: b.motifRefus || '',
    rdvDate: jour(offre ? b.dateEntretien : b.dateTraitement), rdvHeure: heure(offre ? b.heureEntretien : b.heureTraitement),
    souhaitDate: '', souhaitHeure: '', urgent: false, precisions: [],
  };
}
