CREATE TABLE lore_ideas (
  id TEXT PRIMARY KEY NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('world','characters','scenarios','other')),
  title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
  details TEXT NOT NULL CHECK(length(details) <= 4000),
  author TEXT NOT NULL CHECK(author IN ('Nico','Ben')),
  created_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','archived','deleted'))
);
--> statement-breakpoint
CREATE TABLE lore_votes (
  idea_id TEXT NOT NULL REFERENCES lore_ideas(id) ON DELETE CASCADE,
  voter_id TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(typeof(rating)='integer' AND rating BETWEEN 1 AND 5),
  PRIMARY KEY (idea_id,voter_id)
);
