const { Client } = require('pg')
const { createClient } = require('@supabase/supabase-js')
const fs = require('fs')
const path = require('path')
const readline = require('readline')

// Helper to prompt user via terminal
const askQuestion = (query) => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  return new Promise((resolve) =>
    rl.question(query, (ans) => {
      rl.close()
      resolve(ans.trim())
    })
  )
}

const sqlSchema = `
-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- 1. PROFILES TABLE
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  nickname text not null unique,
  email text not null unique,
  avatar_url text,
  status_message text default '¡Hola! Estoy usando SoulChat 💖',
  online_status boolean default false,
  last_seen timestamp with time zone default now(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

-- Enable RLS on profiles
alter table public.profiles enable row level security;

-- 2. FRIEND REQUESTS TABLE
create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references public.profiles(id) on delete cascade not null,
  receiver_id uuid references public.profiles(id) on delete cascade not null,
  status text not null check (status in ('pending', 'accepted', 'rejected')) default 'pending',
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  constraint unique_sender_receiver unique (sender_id, receiver_id),
  constraint self_request_check check (sender_id <> receiver_id)
);

alter table public.friend_requests enable row level security;

-- 3. FRIENDSHIPS TABLE
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  user_id_1 uuid references public.profiles(id) on delete cascade not null,
  user_id_2 uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default now(),
  constraint user_order_check check (user_id_1 < user_id_2),
  constraint unique_friendship unique (user_id_1, user_id_2)
);

alter table public.friendships enable row level security;

-- 4. CONVERSATIONS TABLE
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

alter table public.conversations enable row level security;

-- 5. CONVERSATION MEMBERS TABLE
create table if not exists public.conversation_members (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default now(),
  constraint unique_conversation_member unique (conversation_id, user_id)
);

alter table public.conversation_members enable row level security;

-- 6. MESSAGES TABLE
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade not null,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  content text,
  message_type text not null check (message_type in ('text', 'image')) default 'text',
  media_url text,
  is_read boolean default false,
  delivered_at timestamp with time zone,
  read_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

alter table public.messages enable row level security;

-- 7. MESSAGE REACTIONS TABLE
create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  reaction text not null,
  created_at timestamp with time zone default now(),
  constraint unique_message_user_reaction unique (message_id, user_id)
);

alter table public.message_reactions enable row level security;

-- 8. BLOCKS TABLE
create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid references public.profiles(id) on delete cascade not null,
  blocked_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default now(),
  constraint unique_blocker_blocked unique (blocker_id, blocked_id),
  constraint self_block_check check (blocker_id <> blocked_id)
);

alter table public.blocks enable row level security;

-- 9. NOTIFICATIONS TABLE
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  type text not null check (type in ('friend_request', 'request_accepted', 'new_message')),
  sender_id uuid references public.profiles(id) on delete cascade not null,
  source_id uuid not null,
  is_read boolean default false,
  created_at timestamp with time zone default now()
);

alter table public.notifications enable row level security;

-- =========================================================================
-- DATABASE TRIGGERS & PL/PGSQL FUNCTIONS
-- =========================================================================

-- Trigger to handle updating updated_at columns
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create or replace trigger handle_profiles_updated_at before update on public.profiles for each row execute procedure public.set_updated_at();
create or replace trigger handle_friend_requests_updated_at before update on public.friend_requests for each row execute procedure public.set_updated_at();
create or replace trigger handle_conversations_updated_at before update on public.conversations for each row execute procedure public.set_updated_at();
create or replace trigger handle_messages_updated_at before update on public.messages for each row execute procedure public.set_updated_at();

-- Trigger to copy new auth user to public profiles
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, nickname, avatar_url, status_message)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'nickname', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url',
    '¡Hola! Estoy usando SoulChat 💖'
  )
  on conflict (id) do update set
    email = excluded.email,
    nickname = coalesce(excluded.nickname, public.profiles.nickname);
  return new;
end;
$$ language plpgsql security definer;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Trigger for friendship automatic channel creation when accepted
create or replace function public.handle_friend_request_accepted()
returns trigger as $$
declare
  new_conv_id uuid;
begin
  if new.status = 'accepted' and old.status = 'pending' then
    insert into public.friendships (user_id_1, user_id_2)
    values (
      least(new.sender_id, new.receiver_id),
      greatest(new.sender_id, new.receiver_id)
    ) on conflict do nothing;

    insert into public.conversations (id)
    values (gen_random_uuid())
    returning id into new_conv_id;

    insert into public.conversation_members (conversation_id, user_id)
    values 
      (new_conv_id, new.sender_id),
      (new_conv_id, new.receiver_id);

    insert into public.notifications (user_id, type, sender_id, source_id)
    values (new.sender_id, 'request_accepted', new.receiver_id, new.id);
  end if;
  return new;
end;
$$ language plpgsql security definer;

create or replace trigger on_friend_request_updated
  after update on public.friend_requests
  for each row execute procedure public.handle_friend_request_accepted();

-- Trigger for request notifications
create or replace function public.handle_friend_request_sent()
returns trigger as $$
begin
  insert into public.notifications (user_id, type, sender_id, source_id)
  values (new.receiver_id, 'friend_request', new.sender_id, new.id);
  return new;
end;
$$ language plpgsql security definer;

create or replace trigger on_friend_request_inserted
  after insert on public.friend_requests
  for each row execute procedure public.handle_friend_request_sent();

-- Trigger for messages notification
create or replace function public.handle_message_sent()
returns trigger as $$
declare
  recipient_id uuid;
begin
  select user_id into recipient_id
  from public.conversation_members
  where conversation_id = new.conversation_id and user_id <> new.sender_id
  limit 1;

  if recipient_id is not null then
    insert into public.notifications (user_id, type, sender_id, source_id)
    values (recipient_id, 'new_message', new.sender_id, new.id);
  end if;
  return new;
end;
$$ language plpgsql security definer;

create or replace trigger on_message_inserted
  after insert on public.messages
  for each row execute procedure public.handle_message_sent();

-- =========================================================================
-- INDEX DEFINITIONS
-- =========================================================================
create index if not exists idx_profiles_nickname on public.profiles (nickname);
create index if not exists idx_friend_requests_users on public.friend_requests (sender_id, receiver_id);
create index if not exists idx_friendships_users on public.friendships (user_id_1, user_id_2);
create index if not exists idx_conversation_members_user on public.conversation_members (user_id);
create index if not exists idx_conversation_members_conv_user on public.conversation_members (conversation_id, user_id);
create index if not exists idx_messages_conversation on public.messages (conversation_id, created_at desc);
create index if not exists idx_message_reactions_message on public.message_reactions (message_id);
create index if not exists idx_notifications_user on public.notifications (user_id, is_read);

-- =========================================================================
-- RLS POLICIES (DROP TO AVOID CONFLICTS, THEN CREATE)
-- =========================================================================
drop policy if exists "Allow read access to profiles for authenticated users" on public.profiles;
drop policy if exists "Allow update access to own profile" on public.profiles;
drop policy if exists "Allow select for related friend requests" on public.friend_requests;
drop policy if exists "Allow insert for sender" on public.friend_requests;
drop policy if exists "Allow update for receiver" on public.friend_requests;
drop policy if exists "Allow delete for participants" on public.friend_requests;
drop policy if exists "Allow select for related friendships" on public.friendships;
drop policy if exists "Allow delete for related friendships" on public.friendships;
drop policy if exists "Allow select for conversation members" on public.conversations;
drop policy if exists "Allow select for conversation members relation" on public.conversation_members;
drop policy if exists "Allow select for messages in my conversations" on public.messages;
drop policy if exists "Allow insert for messages in my conversations" on public.messages;
drop policy if exists "Allow update (read-status, delivery) for conversation members" on public.messages;
drop policy if exists "Allow delete for sender" on public.messages;
drop policy if exists "Allow select for message reactions" on public.message_reactions;
drop policy if exists "Allow insert for message reactions" on public.message_reactions;
drop policy if exists "Allow delete own message reactions" on public.message_reactions;
drop policy if exists "Allow select own blocks" on public.blocks;
drop policy if exists "Allow insert own blocks" on public.blocks;
drop policy if exists "Allow delete own blocks" on public.blocks;
drop policy if exists "Allow access to own notifications" on public.notifications;

create policy "Allow read access to profiles for authenticated users" on public.profiles for select to authenticated using (true);
create policy "Allow update access to own profile" on public.profiles for update to authenticated using (auth.uid() = id);

create policy "Allow select for related friend requests" on public.friend_requests for select to authenticated using (auth.uid() = sender_id or auth.uid() = receiver_id);
create policy "Allow insert for sender" on public.friend_requests for insert to authenticated with check (auth.uid() = sender_id);
create policy "Allow update for receiver" on public.friend_requests for update to authenticated using (auth.uid() = receiver_id);
create policy "Allow delete for participants" on public.friend_requests for delete to authenticated using (auth.uid() = sender_id or auth.uid() = receiver_id);

create policy "Allow select for related friendships" on public.friendships for select to authenticated using (auth.uid() = user_id_1 or auth.uid() = user_id_2);
create policy "Allow delete for related friendships" on public.friendships for delete to authenticated using (auth.uid() = user_id_1 or auth.uid() = user_id_2);

create policy "Allow select for conversation members" on public.conversations for select to authenticated using (
  exists (select 1 from public.conversation_members where conversation_id = conversations.id and user_id = auth.uid())
);

create policy "Allow select for conversation members relation" on public.conversation_members for select to authenticated using (
  exists (select 1 from public.conversation_members as internal where internal.conversation_id = conversation_members.conversation_id and internal.user_id = auth.uid())
);

create policy "Allow select for messages in my conversations" on public.messages for select to authenticated using (
  exists (select 1 from public.conversation_members where conversation_id = messages.conversation_id and user_id = auth.uid())
);
create policy "Allow insert for messages in my conversations" on public.messages for insert to authenticated with check (
  auth.uid() = sender_id and exists (select 1 from public.conversation_members where conversation_id = messages.conversation_id and user_id = auth.uid())
);
create policy "Allow update (read-status, delivery) for conversation members" on public.messages for update to authenticated using (
  exists (select 1 from public.conversation_members where conversation_id = messages.conversation_id and user_id = auth.uid())
);
create policy "Allow delete for sender" on public.messages for delete to authenticated using (auth.uid() = sender_id);

create policy "Allow select for message reactions" on public.message_reactions for select to authenticated using (
  exists (select 1 from public.conversation_members as m join public.messages as msg on msg.conversation_id = m.conversation_id where msg.id = message_reactions.message_id and m.user_id = auth.uid())
);
create policy "Allow insert for message reactions" on public.message_reactions for insert to authenticated with check (
  auth.uid() = user_id and exists (select 1 from public.conversation_members as m join public.messages as msg on msg.conversation_id = m.conversation_id where msg.id = message_reactions.message_id and m.user_id = auth.uid())
);
create policy "Allow delete own message reactions" on public.message_reactions for delete to authenticated using (auth.uid() = user_id);

create policy "Allow select own blocks" on public.blocks for select to authenticated using (auth.uid() = blocker_id);
create policy "Allow insert own blocks" on public.blocks for insert to authenticated with check (auth.uid() = blocker_id);
create policy "Allow delete own blocks" on public.blocks for delete to authenticated using (auth.uid() = blocker_id);

create policy "Allow access to own notifications" on public.notifications for all to authenticated using (auth.uid() = user_id);
`

async function main() {
  console.log('⚡ Iniciando configuración automatizada de Supabase para SoulChat...\n')

  let envUrl = ''
  let envAnonKey = ''
  let envServiceKey = ''
  let envDbUrl = ''

  const envPath = path.join(__dirname, '..', '.env.local')
  let hasSavedEnv = false

  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf8')
    const parseEnv = (key) => {
      const match = envContent.match(new RegExp(`^${key}=(.*)$`, 'm'))
      return match ? match[1].trim() : null
    }
    
    envUrl = parseEnv('NEXT_PUBLIC_SUPABASE_URL') || ''
    envAnonKey = parseEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY') || ''
    envServiceKey = parseEnv('SUPABASE_SERVICE_ROLE_KEY') || ''
    envDbUrl = parseEnv('DATABASE_URL') || ''

    if (envUrl && envAnonKey && !envUrl.includes('your-project-id')) {
      hasSavedEnv = true
    }
  }

  let useSaved = 'n'
  if (hasSavedEnv) {
    console.log('📖 Se detectaron credenciales guardadas en .env.local:')
    console.log(`- URL: ${envUrl}`)
    console.log(`- Anon Key: ${envAnonKey.slice(0, 10)}...`)
    if (envServiceKey) console.log(`- Service Key: ${envServiceKey.slice(0, 10)}...`)
    if (envDbUrl) console.log(`- DB URL: postgresql://postgres:*****@${envDbUrl.split('@')[1] || '...'}`)
    console.log('')
    
    useSaved = await askQuestion('❓ ¿Deseas usar estas credenciales guardadas? (s/n): ')
  }

  if (useSaved.toLowerCase() !== 's' && useSaved.toLowerCase() !== 'si') {
    console.log('\n✏️ Por favor ingresa tus nuevas credenciales:')
    envUrl = await askQuestion('🔗 URL de Supabase (NEXT_PUBLIC_SUPABASE_URL):\n> ')
    envAnonKey = await askQuestion('🔑 Clave Anon (NEXT_PUBLIC_SUPABASE_ANON_KEY):\n> ')
    envServiceKey = await askQuestion('🔐 Clave Service Role (SUPABASE_SERVICE_ROLE_KEY):\n> ')
    
    const password = await askQuestion('🐘 Contraseña de tu Base de Datos PostgreSQL:\n> ')
    const projectIdMatch = envUrl.match(/https:\/\/(.*)\.supabase\.co/)
    const projectId = projectIdMatch ? projectIdMatch[1] : ''
    
    if (!projectId) {
      console.error('❌ No se pudo extraer el ID del proyecto desde la URL de Supabase.')
      process.exit(1)
    }
    envDbUrl = `postgresql://postgres:${encodeURIComponent(password)}@db.${projectId}.supabase.co:5432/postgres`
  } else {
    // If they said yes but some are missing
    if (!envServiceKey) {
      envServiceKey = await askQuestion('🔐 Clave Service Role (SUPABASE_SERVICE_ROLE_KEY) faltante:\n> ')
    }
    if (!envDbUrl) {
      const password = await askQuestion('🐘 Contraseña de tu Base de Datos PostgreSQL faltante:\n> ')
      const projectIdMatch = envUrl.match(/https:\/\/(.*)\.supabase\.co/)
      const projectId = projectIdMatch ? projectIdMatch[1] : ''
      envDbUrl = `postgresql://postgres:${encodeURIComponent(password)}@db.${projectId}.supabase.co:5432/postgres`
    }
  }

  // 1. Execute SQL Database schema first to check connection!
  console.log('\n🐘 Conectando a la base de datos PostgreSQL de Supabase...')
  const pgClient = new Client({
    connectionString: envDbUrl,
    ssl: { rejectUnauthorized: false }
  })

  try {
    await pgClient.connect()
    console.log('✅ Conexión establecida. Instalando tablas, triggers y políticas RLS...')
    
    await pgClient.query(sqlSchema)
    console.log('✅ Base de datos configurada correctamente.')
  } catch (dbError) {
    console.error('❌ Error al configurar la base de datos:', dbError.message)
    console.log('\n💡 Sugerencia: Asegúrate de que la contraseña sea la correcta y que tu base de datos esté activa.')
    process.exit(1)
  } finally {
    await pgClient.end()
  }

  // 2. Create Storage Buckets
  console.log('\n📦 Conectando a Supabase Storage con Service Role Key...')
  const supabase = createClient(envUrl, envServiceKey, {
    auth: { persistSession: false }
  })

  try {
    const bucketsToCreate = ['avatars', 'chat-media']
    
    for (const bucketName of bucketsToCreate) {
      console.log(`- Comprobando/creando bucket: "${bucketName}"...`)
      
      const { data: bucket, error: getError } = await supabase.storage.getBucket(bucketName)
      
      if (getError && getError.message.includes('not found')) {
        const { error: createError } = await supabase.storage.createBucket(bucketName, {
          public: true,
          fileSizeLimit: 2 * 1024 * 1024
        })
        if (createError) throw createError
        console.log(`  ✅ Bucket "${bucketName}" creado con éxito.`)
      } else {
        console.log(`  ℹ️ El bucket "${bucketName}" ya existe.`)
      }
    }
  } catch (storageError) {
    console.error('❌ Error al configurar Supabase Storage:', storageError.message)
    console.log('\n💡 Sugerencia: Asegúrate de que la SUPABASE_SERVICE_ROLE_KEY sea la correcta.')
    process.exit(1)
  }

  // 3. Write variables back to .env.local only AFTER SUCCESS
  console.log('\n📝 Guardando credenciales verificadas en el archivo .env.local...')
  const newEnvContent = `NEXT_PUBLIC_SUPABASE_URL=${envUrl}
NEXT_PUBLIC_SUPABASE_ANON_KEY=${envAnonKey}
SUPABASE_SERVICE_ROLE_KEY=${envServiceKey}
DATABASE_URL=${envDbUrl}
`
  fs.writeFileSync(envPath, newEnvContent)
  
  console.log('\n🎉 ¡Configuración de Supabase para SoulChat completada con éxito!')
  console.log('Ahora puedes reiniciar la aplicación y empezar a chatear.')
}

main()
