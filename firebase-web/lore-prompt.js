import {lorePlainText} from './lore-editor.js';
export const ivalisVisualStyle=`Univers : Antiquité fantastique (Mythic Ancient Fantasy) : Antiquité gréco-romaine et magie. Bronze, cuir et lin, casques à cimier, chitons et capes. Jamais d'armure de plates médiévale, jamais d'arbalète ni d'arme à feu.

Style artistique : Bande dessinée européenne moderne et esthétique d'animation 2D haut de gamme (type Fortiche ou Studio Mir), concept art stylisé dans un univers antique fantastique.

Trait (Linework) : Lignes nettes, tranchantes et assurées avec des épaisseurs variées. Contours encrés sombres et marqués pour les sujets au premier plan.

Rendu et ombrage : Cel-shading sophistiqué combiné à de douces transitions en dégradé. Ombres nettes, géométriques et stylisées. Aplats de couleurs denses et lisses sans bruit visuel.

Éclairage : Éclairage cinématographique très contrasté, fort "rim lighting" (lumière accrochant les contours à contre-jour), lumière ambiante diffuse. Séparation très distincte et lisible des différents plans de profondeur grâce aux valeurs lumineuses.

Formes et design (personnages) : Réalisme stylisé, traits du visage très expressifs. Géométrie anguleuse et tranchante (sharp angles) dans la découpe des vêtements, des armures et des plis de tissu.

Qualité : Illustration de concept art professionnelle, finition soignée, silhouettes lisibles, détails maîtrisés. Pas de rendu photoréaliste ni de photographie. Aucun texte, titre, logo ou inscription.`;
// Source : jeu Ivalis, creation_personnage.js (DONNEES_RACES) et index.html
// (champs d'apparence). Ces descriptions sont déjà publiques dans le jeu.
// On n'inclut ni les statistiques de combat ni des règles de gameplay.
export const loreRaces=[
 {name:'Humain',description:"Peuple le plus répandu d'Elyria, présent dans toutes les cultures et tous les milieux.",appearance:"Anatomie humaine, teints, cheveux et pilosité variés."},
 {name:'Ondari',description:"Peuple aquatique des mers, îles et côtes, excellent navigateur et marchand.",appearance:"Humanoïde aquatique à écailles bleues, cyan, violacées ou vert d'eau, et arêtes dorsales de taille variable. Respecter les choix individuels du personnage."},
 {name:'Vargen',description:"Peuple bestial puissant vivant en clans, réputé pour sa force, son endurance et son instinct de survie.",appearance:"Morphologie humanoïde bestiale puissante, corps couvert de pelage, dont la couleur peut être marron clair, marron foncé, blanche ou orangée."},
 {name:'Ankylar',description:"Robuste humanoïde reptilien, guerrier endurant et maître de la forge, issu du peuple dominant de Volcanisse.",appearance:"Constitution reptilienne robuste et carapace naturelle."},
 {name:'Ophior',description:"Humanoïde vivant en symbiose avec les champignons et la nature, profondément lié aux forêts.",appearance:"Champignons sur le corps, croissance d'écorce corporelle plus ou moins développée ; apparence organique, fascinante et inquiétante."},
 {name:'Gob',description:"Petit être agile et ingénieux, curieux, habile en bricolage, invention et tâches de précision.",appearance:"Petite stature, peau verte, vert foncé ou gris-vert ; taille des oreilles et cheveux variables."},
 {name:'Éthéré',description:"Peuple nomade du désert d'Etheria, privé de la vue mais doté de sens extrêmement développés.",appearance:"Personnage aveugle ; masque et os apparents de la colonne vertébrale selon les caractéristiques individuelles."}
];
export const loreIdeaPromptText=idea=>[idea.title,lorePlainText(idea.details)].filter(Boolean).join('\n\n');

export function loreImagePrompt(idea,{ideaText=loreIdeaPromptText(idea),race=null,raceText=null}={}){
 const raceBlock=idea.category==='characters'&&race?[
 'RACE DU PERSONNAGE : '+race.name,
 'Anatomie de référence : '+(raceText??race.description+' '+race.appearance),
 'Respecte cette anatomie de base et les particularités du personnage décrites ci-dessus.'
 ]: [];
 const placeBlock=idea.is_place===true?[
 'CONTRAINTE IMPÉRATIVE — ILLUSTRATION DE LIEU :',
 'Représenter uniquement le lieu, son architecture et son environnement. Aucun personnage ni personne dans la scène, aucune foule, silhouette humaine ou humanoïde, même en arrière-plan. Cette contrainte prévaut sur toute autre indication du texte ou du style.'
 ]:[];
 return ['Crée une illustration pour le jeu Ivalis, à partir de cette idée de lore :',ideaText.trim(),...raceBlock,...placeBlock,'STYLE VISUEL À APPLIQUER :',ivalisVisualStyle].filter(Boolean).join('\n\n');
}
