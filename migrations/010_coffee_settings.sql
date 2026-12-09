-- Configuração do café editada no /admin (link do Stripe, IDs de link aceitos,
-- preço e promoção), para trocar o preço sem novo deploy. Uma linha só (id 1).
-- Sem linha, o servidor usa o stack.env (STRIPE_PAYMENT_LINK, COFFEE_PRICE…).
CREATE TABLE coffee_settings (
  id               smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  payment_link     text NOT NULL CHECK (payment_link ~ '^https://buy\.stripe\.com/[A-Za-z0-9_]{4,100}$'),
  -- O primeiro é o link atual; os outros, links antigos ainda aceitos
  payment_link_ids text[] NOT NULL CHECK (cardinality(payment_link_ids) BETWEEN 1 AND 10),
  price            text NOT NULL CHECK (char_length(price) BETWEEN 1 AND 20),
  auto_price       boolean NOT NULL DEFAULT false,
  promo_label      text CHECK (char_length(promo_label) <= 40),
  promo_regular    text CHECK (char_length(promo_regular) <= 20),
  promo_until      date,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- A aplicação usa outro papel (iconlibrary_api). Com PG_MIGRATE=false, rode
-- este arquivo com o dono do banco e registre-o em schema_migrations
-- (INSERT INTO schema_migrations (name) VALUES ('010_coffee_settings.sql')).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'iconlibrary_api') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON coffee_settings TO iconlibrary_api;
  END IF;
END $$;
