-- A node's type is fixed once it's created. Edges are checked against their nodes' types only when
-- they're written (validateEdge), so a type change could leave, say, a member_of edge from a group.
-- A trigger, unlike a check, guards every writer: raw SQL, merges, and Phase 2's worker. The
-- superuser owns it, so synapse_app can't drop or disable it. drizzle-kit doesn't model triggers,
-- so this migration is written by hand.
CREATE FUNCTION nodes_refuse_type_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A node''s type can''t change'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'nodes_type_immutable', TABLE = 'nodes',
          COLUMN = 'type';
END
$$;
--> statement-breakpoint
CREATE TRIGGER nodes_type_immutable
  BEFORE UPDATE OF type ON nodes
  FOR EACH ROW
  WHEN (OLD.type IS DISTINCT FROM NEW.type)
  EXECUTE FUNCTION nodes_refuse_type_change();
