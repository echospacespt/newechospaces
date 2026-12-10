CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Utilizadores e autenticação própria
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL UNIQUE,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    password_hash TEXT NOT NULL,
    username VARCHAR(30) NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 3 AND 30),
    role VARCHAR(20) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'MODERATOR', 'ADMIN')),
    account_status VARCHAR(30) NOT NULL DEFAULT 'PENDING_VERIFICATION'
        CHECK (account_status IN ('PENDING_VERIFICATION', 'ACTIVE', 'BLOCKED', 'SUSPENDED', 'PENDING_DELETION', 'DELETED')),
    suspended_until TIMESTAMPTZ NULL,
    deletion_requested_at TIMESTAMPTZ NULL,
    deletion_scheduled_for TIMESTAMPTZ NULL,
    terms_accepted_at TIMESTAMPTZ NOT NULL,
    avatar_url TEXT NULL,
    city VARCHAR(50) NULL,
    bio VARCHAR(250) NULL,
    is_private_profile BOOLEAN NOT NULL DEFAULT FALSE,
    hide_email BOOLEAN NOT NULL DEFAULT TRUE,
    hide_avatar BOOLEAN NOT NULL DEFAULT FALSE,
    hide_city BOOLEAN NOT NULL DEFAULT FALSE,
    hide_echos BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tokens de confirmação de email e recuperação de password (reset expira em 60m)
CREATE TABLE IF NOT EXISTS auth_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    purpose VARCHAR(30) NOT NULL CHECK (purpose IN ('EMAIL_VERIFY', 'PASSWORD_RESET')),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bloqueios entre utilizadores
CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
);

-- Relações de seguimento e pedidos pendentes (expiram após 30 dias sem resposta)
CREATE TABLE IF NOT EXISTS user_follows (
    follower_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    following_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    expires_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (follower_id, following_id),
    CHECK (follower_id <> following_id)
);

-- Echos com suporte geoespacial (PostGIS) e energia
CREATE TABLE IF NOT EXISTS echos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content VARCHAR(500) NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
    emotion VARCHAR(20) NOT NULL
        CHECK (emotion IN ('FELIZ', 'TRISTE', 'INSPIRADO', 'NOSTALGICO', 'CURIOSO', 'ENTUSIASMADO', 'ENAMORADO', 'PREOCUPADO', 'NEUTRO')),
    visibility VARCHAR(15) NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'PRIVATE')),
    radius_meters INTEGER NOT NULL DEFAULT 250 CHECK (radius_meters BETWEEN 100 AND 500),
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    geohash VARCHAR(16) NOT NULL,
    location GEOGRAPHY(Point, 4326) NOT NULL,
    initial_energy INTEGER NOT NULL DEFAULT 100 CHECK (initial_energy BETWEEN 0 AND 100),
    current_energy INTEGER NOT NULL DEFAULT 100 CHECK (current_energy BETWEEN 0 AND 100),
    last_energy_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expired_at TIMESTAMPTZ NULL,
    status VARCHAR(15) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'ARCHIVED')),
    likes_count INTEGER NOT NULL DEFAULT 0,
    comments_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_echos_location_gist ON echos USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_echos_status_created ON echos (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_echos_author ON echos (author_id);

-- Boosts (+20 energia, máx. 1 por utilizador e Echo)
CREATE TABLE IF NOT EXISTS echo_boosts (
    echo_id UUID NOT NULL REFERENCES echos(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    boost_amount INTEGER NOT NULL DEFAULT 20,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (echo_id, user_id)
);

-- Comentários (1 a 250 caracteres)
CREATE TABLE IF NOT EXISTS echo_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    echo_id UUID NOT NULL REFERENCES echos(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content VARCHAR(250) NOT NULL CHECK (char_length(content) BETWEEN 1 AND 250),
    likes_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Likes em Echos e Comentários
CREATE TABLE IF NOT EXISTS echo_likes (
    echo_id UUID NOT NULL REFERENCES echos(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (echo_id, user_id)
);

CREATE TABLE IF NOT EXISTS comment_likes (
    comment_id UUID NOT NULL REFERENCES echo_comments(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (comment_id, user_id)
);

-- Notificações
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    type VARCHAR(30) NOT NULL CHECK (type IN ('ECHO_LIKE', 'COMMENT_LIKE', 'NEW_COMMENT', 'ECHO_BOOST', 'BADGE_UNLOCKED')),
    reference_type VARCHAR(20) NOT NULL,
    reference_id UUID NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Badges (Bronze, Silver, Gold, Platinum)
CREATE TABLE IF NOT EXISTS user_badges (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badge_code VARCHAR(40) NOT NULL CHECK (badge_code IN ('ECHO_CREATOR', 'COMMENTATOR', 'EXPLORER', 'ENERGIZER', 'RESPONSIBLE_CITIZEN')),
    tier VARCHAR(15) NOT NULL CHECK (tier IN ('BRONZE', 'SILVER', 'GOLD', 'PLATINUM')),
    unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, badge_code)
);

-- Reports e Moderação
CREATE TABLE IF NOT EXISTS reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('ECHO', 'COMMENT', 'USER')),
    target_id UUID NOT NULL,
    reported_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason VARCHAR(40) NOT NULL CHECK (reason IN ('SPAM', 'OFFENSIVE', 'HARASSMENT', 'HATE_SPEECH', 'MISINFORMATION', 'INAPPROPRIATE', 'PRIVACY_VIOLATION', 'OTHER')),
    description TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_REVIEW', 'RESOLVED', 'ARCHIVED')),
    resolved_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    resolution_action VARCHAR(40) NULL,
    resolution_note TEXT NULL,
    resolved_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_unique_active
    ON reports (reporter_id, target_type, target_id)
    WHERE status IN ('PENDING', 'IN_REVIEW');

-- Registo de auditoria de ações críticas e moderação
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(80) NOT NULL,
    target_type VARCHAR(40) NULL,
    target_id UUID NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);
