# Data migration and editorial requirements

The only question records physically present in this archive are `data/riddles_28_draft.json` (28 Arabic riddles). They are intentionally **draft**, not published. The actual production bank is on the separate server; this ZIP does not contain a database snapshot.

Existing question shape (from shared type and admin editor): `id, letter, text, answer, variants[], category, difficulty ('easy'|'medium'|'hard'), status ('draft'|'published'|'disabled'), createdAt, updatedAt, verification`.

When the user obtains the original backend's admin export or database backup, check it thoroughly before importing into the new system. Deduplicate by ID and normalized question-text fingerprint. Validate that the answer and all accepted variants match the requested Arabic letter after appropriate definite-article handling. Preserve existing IDs and publication status, document rejected rows and avoid silent replacements. Do not auto-publish the included riddles: a human must review the wording, intended meaning, duplicate matches, category and ambiguity.

Normal competitive play should favor medium/hard questions for an adult audience (18+) and include genuine folk proverbs and clever riddles. The target of 2000+ verified questions is aspirational; do not fabricate quantity to reach a metric.
