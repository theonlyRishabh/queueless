-- ============================================================================
-- QueueLess — Row-Level Security, least-privilege grants, and integrity guards
-- Applied as part of the init migration. Runtime role: queueless_app (non-owner,
-- NOBYPASSRLS). Migration/owner role: queueless (bypasses RLS as table owner).
--
-- Every tenant-scoped transaction executed by the API sets:
--   SELECT set_config('app.current_org_id', '<uuid>', true)  -- tenant scope
--   SELECT set_config('app.bypass_rls', 'on', true)          -- system scope
-- Policies fail closed: without a context, tenant rows are invisible and writes
-- are rejected by WITH CHECK.
-- ============================================================================

-- 1. Organizations: a tenant can only see its own organization row -----------
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "organizations";
CREATE POLICY "tenant_isolation" ON "organizations"
  USING (
    "id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'on'
  )
  WITH CHECK (
    "id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'on'
  );

-- 2. All tenant-owned tables keyed by organization_id ------------------------
DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'subscriptions',
    'payments',
    'organization_memberships',
    'branches',
    'operating_hours',
    'services',
    'counters',
    'counter_services',
    'counter_assignments',
    'staff_assignments',
    'queues',
    'queue_tokens',
    'queue_events',
    'queue_sessions',
    'daily_token_counters',
    'idempotency_keys',
    'customer_profiles',
    'customer_consents',
    'notification_templates',
    'notification_deliveries',
    'notifications',
    'appointments',
    'support_tickets',
    'support_messages',
    'audit_logs',
    'display_devices',
    'outbox_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation" ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation" ON %I
         USING (
           "organization_id" = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid
           OR current_setting(''app.bypass_rls'', true) = ''on''
         )
         WITH CHECK (
           "organization_id" = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid
           OR current_setting(''app.bypass_rls'', true) = ''on''
         )',
      tbl
    );
  END LOOP;
END $$;

-- 3. Least-privilege grants for the runtime role -----------------------------
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'queueless_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO queueless_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO queueless_app';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO queueless_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO queueless_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO queueless_app';
  END IF;
END $$;

-- 4. Integrity: one active token per phone per queue --------------------------
-- Prevents duplicate active queue entries even under concurrent duplicate submits.
DROP INDEX IF EXISTS "queue_tokens_active_phone_unique";
CREATE UNIQUE INDEX "queue_tokens_active_phone_unique"
  ON "queue_tokens" ("queue_id", "customer_phone")
  WHERE "status" IN ('WAITING', 'CALLED', 'SERVING') AND "customer_phone" IS NOT NULL;

-- 5. Append-only queue event history ------------------------------------------
CREATE OR REPLACE FUNCTION prevent_queue_event_mutation() RETURNS trigger AS $$
BEGIN
  IF current_user = 'queueless_app' THEN
    RAISE EXCEPTION 'queue_events is append-only';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS queue_events_append_only ON "queue_events";
CREATE TRIGGER queue_events_append_only
  BEFORE UPDATE OR DELETE ON "queue_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_queue_event_mutation();
