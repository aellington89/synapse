-- Trigram matching, for nodes_title_trgm_idx and similarity(). drizzle-kit doesn't model
-- extensions, so this migration is written by hand. It names `public`, where the app's tables and
-- synapse_app's search_path are, rather than the first schema on the superuser's search_path.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
