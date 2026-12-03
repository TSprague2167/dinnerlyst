# Database grant hardening — required review before public launch

Status: open; separate from the ingredient-engine release. No database changes authorized or performed by this release.

Read-only production evidence supplied on 2026-12-02 shows `anon` and `authenticated` have INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, and TRIGGER grants on `recipes`, `pantry_items`, `checked_shopping_items`, and `user_preferences`. The local isolation fixture matches these grants and all 13 production policies. All four tables have RLS enabled, not forced.

Owner predicates protect the inspected row-level operations; authenticated users can also read shared recipes with null ownership. RLS does not protect TRUNCATE. Matching local policies and passing ordinary-client tests do not prove that unnecessary privileges are safe through every database entry point.

Before public launch, review effective and default privileges, exposed schemas, callable functions, and role inheritance; propose least-privilege revocations separately. Validate any proposed changes in isolation before requesting production approval. Confirm ordinary clients cannot invoke whole-table operations directly or indirectly, cross-account access remains denied, and intended recipe, Pantry, preferences, and checked-item operations still work. Do not change grants as part of ingredient stabilization.

Ingredient release rollback baseline: `faee2739ce39e7950642a722f92958331265f9f2` (production before this release, including password recovery). Rolling back application assets does not undo or require database changes. Preserve any versioned local cache backup and do not reset users' browser storage during rollback.
