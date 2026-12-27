CREATE TABLE IF NOT EXISTS prompt_notebook (
  id INTEGER PRIMARY KEY CHECK(id=1),
  rev INTEGER NOT NULL CHECK(rev>0),
  contents TEXT NOT NULL
);
INSERT OR IGNORE INTO prompt_notebook(id,rev,contents) VALUES(1,1,'{"bubbles":[],"groups":[]}');
