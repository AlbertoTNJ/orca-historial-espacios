// Interface strings in Spanish and English. The panel follows Orca's UI language
// (`env.locale`): Spanish for any `es-*` locale, English otherwise.
import { env } from 'orca'

const es = {
  searchLabel: 'Buscar conversaciones',
  searchPlaceholder: 'Buscar…',
  reload: 'Recargar',
  reloadTooltip: 'Recargar el histórico',
  loadErrorTitle: 'No he podido leer el histórico',
  loading: 'Leyendo el histórico de Orca…',
  conversations1: '1 conversación',
  conversationsN: '{n} conversaciones',
  summary: '{total} conversaciones en {spaces} espacios',
  summaryFiltered: '{shown} de {total} conversaciones',
  truncated: ' · faltan algunas antiguas abiertas fuera de Orca',
  parentsErrorTitle: 'No he podido leer qué espacio cuelga de cuál',
  parentsErrorBody: 'Los espacios salen todos al mismo nivel ({error})',
  dbErrorTitle: 'No he podido leer la base interna de Orca',
  dbErrorBody: 'Agrupo solo por carpeta; las conversaciones abiertas desde Orca no saldrán en su espacio de trabajo ({error})',
  nothingTitle: 'Nada coincide',
  nothingBody: 'Prueba con otra palabra.',
  treeLabel: 'Conversaciones por espacio de trabajo',
  noProject: 'Sin proyecto',
  noWorkspace: 'Sin espacio de trabajo',
  untitled: '(sin título)',
  open: '● abierta',
  messages: '{n} mens.',
  resume: 'Reanudar',
  goToIt: 'Ir a ella',
  goToWorkspace: 'Ir al espacio',
  resuming: 'Reanudando…',
  resumed: 'Conversación reanudada.',
  alreadyOpen: 'Ya estaba abierta: te llevo a ella.',
  resumeFailed: 'No he podido reanudarla: {error}',
  openFailed: 'No he podido abrir el espacio: {error}',
  noWorkspaceToResume: 'Esta conversación no está atada a ningún espacio de trabajo. Ábrela desde el panel «Agentes» de Orca.'
}

type Clave = keyof typeof es

const en: Record<Clave, string> = {
  searchLabel: 'Search conversations',
  searchPlaceholder: 'Search…',
  reload: 'Reload',
  reloadTooltip: 'Reload the history',
  loadErrorTitle: "Couldn't read the history",
  loading: "Reading Orca's session history…",
  conversations1: '1 conversation',
  conversationsN: '{n} conversations',
  summary: '{total} conversations in {spaces} workspaces',
  summaryFiltered: '{shown} of {total} conversations',
  truncated: ' · some older ones started outside Orca are missing',
  parentsErrorTitle: "Couldn't read which workspace belongs to which",
  parentsErrorBody: 'All workspaces are shown at the same level ({error})',
  dbErrorTitle: "Couldn't read Orca's internal database",
  dbErrorBody: 'Grouping by folder only; conversations started from Orca won’t appear under their workspace ({error})',
  nothingTitle: 'No matches',
  nothingBody: 'Try another word.',
  treeLabel: 'Conversations by workspace',
  noProject: 'No project',
  noWorkspace: 'No workspace',
  untitled: '(untitled)',
  open: '● open',
  messages: '{n} msgs',
  resume: 'Resume',
  goToIt: 'Go to it',
  goToWorkspace: 'Go to workspace',
  resuming: 'Resuming…',
  resumed: 'Conversation resumed.',
  alreadyOpen: 'It was already open: taking you there.',
  resumeFailed: "Couldn't resume it: {error}",
  openFailed: "Couldn't open the workspace: {error}",
  noWorkspaceToResume: "This conversation isn't tied to any workspace. Open it from Orca's «Agents» panel."
}

export function esEspanol(): boolean {
  return /^es\b/i.test(env.locale || '')
}

export function t(clave: Clave, vars: Record<string, string | number> = {}): string {
  const texto = (esEspanol() ? es : en)[clave]
  return texto.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''))
}

export function idioma(): string {
  return esEspanol() ? 'es-ES' : 'en'
}
