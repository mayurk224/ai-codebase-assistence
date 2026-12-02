CREATE TABLE users (
    id uuid PRIMARY KEY, github_id bigint NOT NULL UNIQUE,
    github_username varchar(50) NOT NULL, display_name varchar(50) NOT NULL,
    avatar_url varchar(500), access_token text NOT NULL, token_scope varchar(500),
    created_at timestamptz NOT NULL
);
CREATE TABLE repositories (
    id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
    github_repo_id bigint NOT NULL, owner varchar(255) NOT NULL,
    name varchar(255) NOT NULL, full_name varchar(255) NOT NULL,
    is_private boolean NOT NULL, default_branch varchar(255), language varchar(255),
    html_url varchar(255), description varchar(2000), index_status varchar(255) NOT NULL,
    indexed_at timestamptz, chunk_count integer NOT NULL, files_total integer NOT NULL,
    files_processed integer NOT NULL, current_file varchar(4096), indexing_stage varchar(255),
    error_message varchar(2000), created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
    UNIQUE (user_id, github_repo_id)
);
CREATE INDEX repositories_user_name_idx ON repositories(user_id, full_name);
CREATE TABLE chat_sessions (
    id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
    repository_id uuid NOT NULL REFERENCES repositories(id), title varchar(200) NOT NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX chat_sessions_owner_repo_idx ON chat_sessions(user_id, repository_id, created_at DESC);
CREATE TABLE chat_messages (
    id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES chat_sessions(id),
    role varchar(20) NOT NULL, content text NOT NULL, citations text, created_at timestamptz NOT NULL
);
CREATE INDEX chat_messages_session_time_idx ON chat_messages(session_id, created_at);
-- Extensions are provisioned by the administrator, not the runtime role.
CREATE TABLE vector_store (
    id uuid DEFAULT uuid_generate_v4() PRIMARY KEY,
    content text, metadata json, embedding vector(${embeddingDimensions})
);
CREATE INDEX spring_ai_vector_index ON vector_store USING hnsw (embedding vector_cosine_ops);
CREATE INDEX vector_store_repo_idx ON vector_store ((metadata->>'repoId'));
