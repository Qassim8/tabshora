-- migrate:up
-- DEC-049, decided by the owner after 20261224120000: the canteen is for the
-- owner, the general manager and the accountant; the finance clerk has none.
DELETE FROM permissions p USING roles r
 WHERE r.id = p.role_id AND r.is_system AND r.key = 'finance_affairs' AND p.resource = 'canteen';
INSERT INTO permissions (role_id, resource, action)
SELECT r.id, 'canteen', a.action
  FROM roles r CROSS JOIN unnest(ARRAY['view','create','update','cancel']) AS a(action)
 WHERE r.is_system AND r.key = 'general_manager'
ON CONFLICT DO NOTHING;

-- migrate:down
DELETE FROM permissions p USING roles r
 WHERE r.id = p.role_id AND r.is_system AND r.key = 'general_manager' AND p.resource = 'canteen';
INSERT INTO permissions (role_id, resource, action)
SELECT r.id, 'canteen', a.action
  FROM roles r CROSS JOIN unnest(ARRAY['view','create','update']) AS a(action)
 WHERE r.is_system AND r.key = 'finance_affairs'
ON CONFLICT DO NOTHING;
