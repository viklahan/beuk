-- How many suggestions (Suggest mode, "track changes") the stored books hold, and in which form.
-- Run it on production BEFORE switching Suggest mode on (docs/ENGINEERING.md, "Suggest mode").
-- It only reads. It prints counts: no title, no name, no word of any book.
--
--   docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < tools/ops/suggestion-count.sql
--
-- A circle's book is counted from its shelf copy, which the server writes from the live book.
--
-- Rows: "in the books" is what a writer meets on opening a book; "in History" is what a restored snapshot would bring.
--   books / holding    the books, and how many of them hold a suggestion
--   suggestions        all of them
--   old_offset         Gemini's first form (offsets, no `place`, `anchor` or `proposed`): shown as detached, never accepted
--   old_no_place       made before anchors (no `place`, not the offset form): looked for once, then placed or detached
--   not_sealed         `place` is "anchors" in a stored copy: listed, not drawn, not accepted there
--   stray              an older build's copy of a suggestion (an "r:<id>" field), folded back when the book is read
with src as (
  select 'in the books' as "where", m.id, s.sec
    from manuscripts m
    cross join lateral jsonb_array_elements(case when jsonb_typeof(m.doc->'sections') = 'array' then m.doc->'sections' else '[]'::jsonb end) as s(sec)
  union all
  select 'in History', m.id, s.sec
    from manuscripts m
    cross join lateral jsonb_array_elements(case when jsonb_typeof(m.doc->'history') = 'array' then m.doc->'history' else '[]'::jsonb end) as h(e)
    cross join lateral (values (h.e->'doc'), (h.e->'chopDoc')) as d(doc)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.doc->'sections') = 'array' then d.doc->'sections' else '[]'::jsonb end) as s(sec)
), rec as (
  select "where", id, r.v, false as stray
    from src
    cross join lateral jsonb_array_elements(case when jsonb_typeof(sec->'revisions') = 'array' then sec->'revisions' else '[]'::jsonb end) as r(v)
  union all
  select "where", id, f.value, true
    from src
    cross join lateral jsonb_each(case when jsonb_typeof(sec) = 'object' then sec else '{}'::jsonb end) as f(key, value)
   where f.key like 'r:_%' and jsonb_typeof(f.value) = 'object'
)
select w."where",
       (select count(*) from manuscripts)::int as books,
       count(distinct rec.id)::int as holding,
       count(rec.id)::int as suggestions,
       (count(*) filter (where rec.v->'place' is null and (rec.v ? 'anchor' or rec.v ? 'proposed')))::int as old_offset,
       (count(*) filter (where rec.id is not null and rec.v->'place' is null and not (rec.v ? 'anchor' or rec.v ? 'proposed')))::int as old_no_place,
       (count(*) filter (where rec.v->>'place' = 'anchors'))::int as not_sealed,
       (count(*) filter (where rec.stray))::int as stray
  from (values (1, 'in the books'), (2, 'in History')) as w(n, "where")
  left join rec on rec."where" = w."where"
 group by w.n, w."where"
 order by w.n;
