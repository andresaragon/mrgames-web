with dia as (
  select extract(isodow from now() at time zone 'America/Bogota')::int as d
),
franja as (
  select case when extract(hour from now() at time zone 'America/Bogota') < 15
              then 'am' else 'pm' end as slot
),
ultima_plataforma as (
  select pr.platform
  from public.{{TABLA}} f join public.products pr on pr.id = f.product_id
  where f.status = 'publicado'
  order by f.created_at desc limit 1
),
elegido as (
  select p.id, p.name, p.slug, p.price, p.platform, p.image_url,
         h.last_posted_at, (select slot from franja) as slot
  from public.products p
  left join lateral (
    select max(f.created_at) as last_posted_at
    from public.{{TABLA}} f
    where f.product_id = p.id and f.status = 'publicado'
  ) h on true
  where p.active
    and {{FILTRO_IMAGEN}}
    and p.stock > 0
    and p.price > 0
    and not exists (select 1 from public.{{TABLA}} e
                    where e.product_id = p.id and e.status = 'error'
                      and e.created_at > now() - interval '7 days')
    and not exists (select 1 from public.{{TABLA}} d
                    where d.status = 'publicado'
                      and d.post_date = (now() at time zone 'America/Bogota')::date
                      and d.slot = (select slot from franja))
  -- viernes: primero juegos de $100.000 o más (regalo + bono); sábado: de $60.000 a $99.999 (eliges regalo o bono).
  -- El tramo de menos de $60.000 casi no tiene juegos (1 el 2026-12-07): no sirve de tema fijo.
  order by (case (select d from dia) when 5 then p.price < 100000
                                     when 6 then not (p.price >= 60000 and p.price < 100000) else false end),
           h.last_posted_at nulls first,
           (p.platform is not distinct from (select platform from ultima_plataforma)),
           random()
  limit 1
)
select e.*, (select d from dia) as dia,
       coalesce((select json_agg(json_build_object('name', x.name, 'slug', x.slug, 'price', x.price, 'platform', x.platform))
                 from (select o.name, o.slug, o.price, o.platform
                       from public.products o
                       where o.active and o.stock > 0 and o.price > 0 and o.slug is not null and o.id <> e.id
                       order by random() limit 2) x), '[]'::json) as extras
from elegido e;
