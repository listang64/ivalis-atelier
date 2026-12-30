import {lorePlainText} from './lore-editor.js';
// Game v693: illustrations_recit.js, STYLE_SECOURS. The shared universe and
// no-text/non-photo constraints are the ones used by consigneIllustration.
export const ivalisVisualStyle=`Univers : Antiquité fantastique (Mythic Ancient Fantasy) : Antiquité gréco-romaine et magie. Bronze, cuir et lin, casques à cimier, chitons et capes. Jamais d'armure de plates médiévale, jamais d'arbalète ni d'arme à feu.

Bande dessinée européenne moderne et esthétique d'animation 2D haut de gamme (type Fortiche ou Studio Mir), concept art stylisé dans un univers d'Antiquité fantastique. TRAIT : lignes nettes, tranchantes et assurées avec des épaisseurs variées ; contours encrés sombres et marqués pour les sujets au premier plan. RENDU ET OMBRAGE : cel-shading sophistiqué combiné à de douces transitions en dégradé ; ombres nettes, géométriques et stylisées ; aplats de couleurs denses et lisses sans bruit visuel. ÉCLAIRAGE : éclairage cinématographique très contrasté, fort rim lighting, lumière ambiante diffuse ; séparation très distincte et lisible des plans de profondeur grâce aux valeurs lumineuses. FORMES ET DESIGN : réalisme stylisé, proportions anatomiques crédibles et traits du visage très expressifs ; géométrie anguleuse et tranchante dans la découpe des vêtements, des armures, des accessoires et des plis de tissu.

QUALITÉ : Illustration de concept art professionnelle, finition soignée, silhouettes lisibles, détails maîtrisés et cohérence visuelle. Pas de rendu photoréaliste ni de photographie. Aucun texte, titre, logo ou inscription.`;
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

// The game uses one shared artistic direction, then type-specific staging.
// Keep the exact Ivalis visual brief as the common fallback, and allow the
// current game directive to replace it explicitly, without accessing the game's private DB.
export function loreImagePrompt(idea,{ideaText=loreIdeaPromptText(idea),race=null,raceText=null,style=ivalisVisualStyle,reference=false}={}){
 const place=idea.is_place===true,character=idea.category==='characters'&&!place,creature=idea.category==='monsters'&&!place;
 const art=String(style||'').trim()||ivalisVisualStyle;
 const styleBlock=[
  'DIRECTIVE DE STYLE VISUEL OBLIGATOIRE — elle prime sur la description du sujet et s’applique à TOUTE l’image, décor compris :',
  art,
  'CE N’EST PAS UNE PHOTOGRAPHIE : aucun rendu 3D, photoréaliste, photographique ou de capture de jeu vidéo. Conserver une esthétique d’animation 2D haut de gamme. Aucun texte, titre, logo ou inscription.'
 ];
 const raceBlock=character&&race?[
  'RACE DU PERSONNAGE : '+race.name,
  'ANATOMIE OBLIGATOIRE — '+race.name+' : '+(raceText??race.description+' '+race.appearance),
  'Respecte exactement la morphologie, les proportions, le visage, la peau et les attributs de cette race. Aucun métissage ni attribut d’une autre espèce. Adapte les vêtements à cette anatomie.'
 ]:[];
 const staging=place?[
  'CONTRAINTE IMPÉRATIVE — ILLUSTRATION DE LIEU :',
  'Créer un décor d’Antiquité fantastique gréco-romaine, avec une lumière ivoire dans les zones claires, sans voile jaune ni sépia. Image horizontale panoramique, composition naturelle et équilibrée, sans zone réservée au texte. Conserver une marge périphérique, aucun élément important coupé.',
  'Aucun personnage ni personne dans la scène. ABSOLUMENT AUCUN humain, héros, PNJ, animal, monstre ou créature, aucune foule, silhouette, ombre portée de personne ni reflet, même minuscule ou en arrière-plan. Uniquement le décor, les objets, l’architecture et la lumière. Ignore toute mention d’habitants ou d’actions.'
 ]:character?[
  'PORTRAIT IVALIS — un seul personnage. Vue de trois quarts, regard vers la gauche, cadrage en plan américain coupé aux genoux avec visage bien visible.',
  'Lumière naturelle d’un soleil, chaude et franche ; couleurs naturelles, aucun halo ou dominante magenta. Tenue de l’Antiquité méditerranéenne adaptée à son anatomie : bronze martelé, lin, cuir, laine et écailles cousues ; jamais de plates ou de cotte de mailles médiévales. Fond sobre et discret, non technique, qui ne concurrence ni le visage ni la silhouette.'
 ]:creature?[
  'CRÉATURE IVALIS — montrer la créature en entier, de la tête à la queue si elle en a une, vue de trois quarts, dans une posture vivante et alerte ; respecter sa morphologie et son échelle décrites. Silhouette lisible, aucun membre coupé. Format paysage ; lumière naturelle chaude et franche, décor sobre et compatible avec la scène ; aucune dominante magenta.'
 ]:[
  'COMPOSITION IVALIS — illustration de concept art cohérente, sujet principal immédiatement lisible, détail et éclairage maîtrisés, composition libre et équilibrée, marge périphérique, sans zone réservée au texte.'
 ];
 const ref=reference?['IMAGE DE RÉFÉRENCE JOINTE : utiliser ses couleurs, son trait, ses aplats, ses ombres et sa finition comme référence de direction artistique uniquement. Ne pas recopier le sujet, le visage, la pose, le cadrage ou le décor de la référence ; représenter exclusivement le sujet décrit.']: [];
 return [...styleBlock,'Contexte de l’univers : Antique Fantastique (Mythic Ancient Fantasy, Antiquité Magique). Antiquité gréco-romaine et magie : bronze, cuir, lin, casques à cimier, chitons et capes. Jamais d’armure de plates médiévale, jamais d’arbalète ni d’arme à feu.',...raceBlock,'SUJET À ILLUSTRER :',ideaText.trim(),...ref,...staging].filter(Boolean).join('\n\n');
}
