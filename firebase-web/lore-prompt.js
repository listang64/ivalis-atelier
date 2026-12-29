export const ivalisVisualStyle=`Univers : Antiquité fantastique (Mythic Ancient Fantasy) : Antiquité gréco-romaine et magie. Bronze, cuir et lin, casques à cimier, chitons et capes. Jamais d'armure de plates médiévale, jamais d'arbalète ni d'arme à feu.

Style artistique : Bande dessinée européenne moderne et esthétique d'animation 2D haut de gamme (type Fortiche ou Studio Mir), concept art stylisé dans un univers antique fantastique.

Trait (Linework) : Lignes nettes, tranchantes et assurées avec des épaisseurs variées. Contours encrés sombres et marqués pour les sujets au premier plan.

Rendu et ombrage : Cel-shading sophistiqué combiné à de douces transitions en dégradé. Ombres nettes, géométriques et stylisées. Aplats de couleurs denses et lisses sans bruit visuel.

Éclairage : Éclairage cinématographique très contrasté, fort "rim lighting" (lumière accrochant les contours à contre-jour), lumière ambiante diffuse. Séparation très distincte et lisible des différents plans de profondeur grâce aux valeurs lumineuses.

Formes et design (personnages) : Réalisme stylisé, traits du visage très expressifs. Géométrie anguleuse et tranchante (sharp angles) dans la découpe des vêtements, des armures et des plis de tissu.

Qualité : Illustration de concept art professionnelle, finition soignée, silhouettes lisibles, détails maîtrisés. Pas de rendu photoréaliste ni de photographie. Aucun texte, titre, logo ou inscription.`;
export function loreImagePrompt(idea){
 return ['Crée une illustration pour le jeu Ivalis, à partir de cette idée de lore :',idea.title,idea.details,'STYLE VISUEL À APPLIQUER :',ivalisVisualStyle].filter(Boolean).join('\n\n');
}
