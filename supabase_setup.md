# Guía de Configuración de Supabase para SoulChat

Para poner en marcha la aplicación, debes configurar la base de datos de tu proyecto de Supabase y configurar el almacenamiento de archivos. Sigue estos sencillos pasos:

## 1. Configuración de Base de Datos y RLS

Copia el script SQL completo que está en el documento [prd_architecture_wireframes.md](file:///C:/Users/Andeecarfi/.gemini/antigravity-cli/brain/b7c61aa0-fb63-4781-818e-d446b2b17698/prd_architecture_wireframes.md) en la sección **3. Database Schema & SQL Configuration**.

1. Ve a la consola de **Supabase**.
2. Entra en tu proyecto.
3. Dirígete a la sección **SQL Editor** en el panel lateral izquierdo.
4. Haz clic en **New query** (Nueva consulta).
5. Pega el script SQL y presiona el botón **Run** (Ejecutar).

Esto creará automáticamente:
* Todas las tablas (`profiles`, `friend_requests`, `friendships`, `conversations`, `conversation_members`, `messages`, `message_reactions`, `blocks`, `notifications`).
* Todos los índices optimizados para lecturas rápidas.
* Las políticas de seguridad **Row Level Security (RLS)** que protegen los chats privados.
* Los triggers de base de datos que manejan la creación automática del perfil del usuario, el inicio del canal de chat cuando se acepta una conexión, y la inserción automática de notificaciones.

---

## 2. Configuración de Almacenamiento (Supabase Storage)

SoulChat permite subir fotos de perfil y compartir imágenes dentro del chat. Debes configurar dos buckets de almacenamiento:

### Paso A: Crear el Bucket de Avatares (`avatars`)
1. Ve a **Storage** en la consola de Supabase.
2. Haz clic en **New Bucket** (Nuevo Bucket).
3. Nombre del bucket: `avatars`
4. Marca la opción **Public** (Público) (esto permite que los avatares se visualicen libremente sin requerir tokens firmados de corta duración).
5. Guarda el bucket.

### Paso B: Crear el Bucket de Multimedia de Chats (`chat-media`)
1. En la misma pantalla de **Storage**, crea otro bucket.
2. Nombre del bucket: `chat-media`
3. Marca la opción **Public** (Público) (para permitir visualización rápida en las burbujas de conversación).
4. Guarda el bucket.

### Paso C: Políticas de Acceso (RLS) para Storage (Recomendado)
Para proteger quién sube archivos, puedes crear políticas en la pestaña **Policies** dentro de cada bucket:
* **Para `avatars`**:
  * Permitir **Select** para todos (público).
  * Permitir **Insert/Update** solo para usuarios autenticados donde el folder name coincide con el ID de usuario (`auth.uid() = (storage.foldername(name))[1]`).
* **Para `chat-media`**:
  * Permitir **Select** solo para usuarios autenticados.
  * Permitir **Insert** solo para usuarios autenticados.

---

## 3. Variables de Entorno en Next.js

1. Abre el archivo `.env.local` en la raíz de tu proyecto.
2. Reemplaza los valores con las credenciales de tu proyecto de Supabase (las puedes encontrar en **Settings** -> **API**):

```env
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu-api-key-anonima
```

---

## 4. Ejecución en Local

Una vez configurado Supabase, puedes iniciar el servidor de desarrollo de Next.js ejecutando:

```bash
npm run dev
```

La aplicación abrirá por defecto en `http://localhost:3000`. Como está configurada con un contenedor móvil de alta fidelidad visual, la experiencia será ideal tanto en smartphone como en pantallas de escritorio.
