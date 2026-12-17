# Session History by Workspace · Historial por espacio

[English](#english) · [Español](#español)

## English

An [Orca](https://onorca.dev) sidebar panel that shows your past agent conversations **grouped by
Orca workspace and nested like Orca's own workspace tree** (a child workspace hangs under its
parent), with search and one-click resume.

Orca's built-in *Agents* history panel groups by project, folder or agent. When several Orca
workspaces share the same folder, all their conversations end up in one big group. This panel
puts each conversation back under the workspace it was started from.

### Features

- Tree: Project › Workspace › child workspaces › conversations (newest first), with a count that
  includes everything below each workspace.
- Search by conversation title or workspace name, accent-insensitive. A workspace match brings
  everything under it; a title match keeps the path down to it.
- Select a conversation to see its card: **Resume** (or *Go to it* if it is already open) and
  **Go to workspace**. Enter on a conversation resumes it.
- Interface in Spanish or English, following Orca's language.

### Requirements and limits

- **macOS only** for the workspace grouping. On other systems the panel says so and groups by folder.
- Needs Orca **1.4.312** or newer, and `/usr/bin/sqlite3` (ships with macOS).
- **It reads Orca's internal database, read-only.** The plugin API only knows the *folder* of
  each session, not the Orca workspace. The workspace is only stored in
  `~/Library/Application Support/orca/agent-session-domain.db`, which the worker reads with
  `sqlite3 -readonly`. That table is not a public API. If an Orca update changes it, the panel shows
  a warning and falls back to grouping by folder. It never writes to it.
- Parent workspaces come from `orca worktree list --json`, because the plugin API doesn't expose
  them. If that fails, workspaces are shown at a single level.
- Conversations that Orca did not start come from the official `agent.listSessions`, which returns
  at most 200 per call. Some very old ones may be missing, and the panel tells you when that happens.
- **Resume** opens the conversation in a **new terminal** of its workspace (`agent.resume`), not
  as a chat.

### Permissions it asks for

| Capability | Why |
| --- | --- |
| `history:read` | List past sessions (title, agent, dates, message count — never the content) |
| `workspace:read` | Workspace names and projects |
| `workspace:write` | Show a workspace and focus the resumed terminal (it never renames or hides anything) |
| `agent:launch` | Resume a conversation |

It also runs a worker process (`trusted-worker`) that reads the database and calls the `orca` CLI.

### Install

From Orca's plugin browser (community catalog), or:

```sh
orca plugin install AlbertoTNJ/orca-historial-espacios
```

### Develop

```sh
orca plugin test .
orca plugin check .
npx -p typescript tsc -p . --noEmit
orca plugin dev load .
```

## Español

Panel lateral para [Orca](https://onorca.dev) que muestra tus conversaciones con agentes
**agrupadas por espacio de trabajo y anidadas como el árbol de espacios de Orca** (cada espacio hijo
cuelga de su padre), con buscador y opción de reanudar con un clic.

El panel *Agentes* de Orca agrupa por proyecto, carpeta o agente. Cuando varios espacios de
trabajo comparten la misma carpeta, todas sus conversaciones acaban en un único grupo. Este panel
coloca cada conversación en el espacio desde el que se abrió.

### Qué hace

- Árbol: Proyecto › Espacio › espacios hijos › conversaciones (las más recientes primero). El
  número de cada espacio incluye todo lo que cuelga de él.
- Búsqueda por título o por nombre de espacio, sin tener en cuenta los acentos. Si coincide un
  espacio, trae todo lo que cuelga de él; si coincide un título, conserva la ruta hasta la conversación.
- Al seleccionar una conversación sale su ficha: **Reanudar** (o *Ir a ella* si ya está abierta) e
  **Ir al espacio**. Intro sobre una conversación la reanuda.
- Interfaz en español o inglés, según el idioma de Orca.

### Requisitos y límites

- **El agrupado por espacio solo funciona en macOS.** En otros sistemas el panel avisa y agrupa por carpeta.
- Requiere Orca **1.4.312** o posterior y `/usr/bin/sqlite3` (viene con macOS).
- **Lee la base de datos interna de Orca, solo en lectura.** La API de plugins solo conoce la
  *carpeta* de cada sesión, no el espacio de trabajo. El espacio solo está guardado en
  `~/Library/Application Support/orca/agent-session-domain.db`, que el worker lee con
  `sqlite3 -readonly`. Esa tabla no es API pública: si una actualización de Orca la cambia, el
  panel avisa y pasa a agrupar por carpeta. Nunca escribe en ella.
- El padre de cada espacio sale de `orca worktree list --json`, porque la API de plugins no lo da.
  Si falla, los espacios se muestran todos al mismo nivel.
- Las conversaciones que Orca no abrió salen de la función oficial `agent.listSessions`, que da
  como máximo 200 por consulta. Pueden faltar algunas muy antiguas, y el panel lo indica.
- **Reanudar** abre la conversación en una **terminal nueva** de su espacio (`agent.resume`), no
  como chat.

### Permisos que pide

| Permiso | Para qué |
| --- | --- |
| `history:read` | Listar las sesiones pasadas (título, agente, fechas, nº de mensajes; nunca el contenido) |
| `workspace:read` | Nombres de los espacios y proyectos |
| `workspace:write` | Mostrar un espacio y poner el foco en la terminal reanudada (no renombra ni oculta nada) |
| `agent:launch` | Reanudar una conversación |

Además ejecuta un proceso propio (`trusted-worker`) que lee la base de datos y llama a la CLI `orca`.

### Instalación

Desde el buscador de plugins de Orca (catálogo de la comunidad), o con:

```sh
orca plugin install AlbertoTNJ/orca-historial-espacios
```

## License · Licencia

MIT
