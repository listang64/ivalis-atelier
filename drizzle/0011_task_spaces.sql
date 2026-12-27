ALTER TABLE tasks ADD COLUMN space TEXT NOT NULL DEFAULT 'core' CHECK(space IN ('core','ideas'));
UPDATE tasks SET space='ideas', sector='rp', rev=rev+1 WHERE sector='idees';
