CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  name text,
  avatar_url text,
  google_sub text UNIQUE,
  last_viewed_plan_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);
CREATE TABLE magic_links (
  token_hash text PRIMARY KEY,
  email text NOT NULL CHECK (email = lower(trim(email))),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX magic_links_expires_at_idx ON magic_links(expires_at);
CREATE INDEX magic_links_email_idx ON magic_links(email);
CREATE TABLE annual_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, year)
);
ALTER TABLE users ADD CONSTRAINT users_last_viewed_plan_fk
  FOREIGN KEY (last_viewed_plan_id) REFERENCES annual_plans(id) ON DELETE SET NULL;
CREATE TABLE entries (
  plan_id uuid NOT NULL REFERENCES annual_plans(id) ON DELETE CASCADE,
  date date NOT NULL,
  label varchar(16) NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  category text CHECK (category IN ('Personal', 'Work', 'Travel', 'Family', 'Celebrations')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (plan_id, date)
);
